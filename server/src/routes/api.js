import {Router} from "express";import bcrypt from "bcryptjs";import jwt from "jsonwebtoken";import {z} from "zod";import {User,Site,Flow,Run,Activity,GitHubInstallation} from "../models/index.js";import {auth} from "../middleware/auth.js";import {randomSecret,encrypt,decrypt} from "../services/security.js";import {runQueue} from "../queues/queue.js";import {generateAgent} from "../services/agent.js";
import {getExecutionUsage,reserveExecution,releaseExecution} from "../services/quota.js";
import crypto from "node:crypto";
import {OAuth2Client} from "google-auth-library";
import Razorpay from "razorpay";
import Stripe from "stripe";
import axios from "axios";
import { publishRun } from "../services/live.js";
import { getGitHubInstallation, listGitHubInstallationRepositories } from "../services/github.js";
const r=Router();const registerSchema=z.object({name:z.string().min(2).max(80),email:z.string().email(),password:z.string().min(8)});r.post("/auth/register",async(req,res)=>{try{const b=registerSchema.parse(req.body);if(await User.findOne({email:b.email}))return res.status(409).json({message:"Email already registered"});const u=await User.create({name:b.name,email:b.email,passwordHash:await bcrypt.hash(b.password,12)});res.status(201).json({message:"Account created",user:{id:u.id,email:u.email}})}catch(e){res.status(400).json({message:e.message})}});
r.post("/auth/login",async(req,res)=>{const u=await User.findOne({email:String(req.body.email||"").toLowerCase()});if(!u||!await bcrypt.compare(req.body.password||"",u.passwordHash))return res.status(401).json({message:"Invalid email or password"});const token=issueToken(u);res.json({token,user:publicUser(u)})});r.get("/auth/me",auth,async(req,res)=>res.json(await User.findById(req.user.id).select("name email plan role subscriptionStatus billingProvider planExpiresAt")));

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const publicUser = u => ({id:u.id,name:u.name,email:u.email,plan:u.plan,subscriptionStatus:u.subscriptionStatus||"inactive"});
function issueToken(u){return jwt.sign({id:u.id,role:u.role},process.env.JWT_SECRET,{expiresIn:"7d"});}
r.post("/auth/google",async(req,res)=>{try{
 if(!process.env.GOOGLE_CLIENT_ID) return res.status(503).json({message:"Google OAuth is not configured"});
 const ticket=await googleClient.verifyIdToken({idToken:req.body.credential,audience:process.env.GOOGLE_CLIENT_ID});
 const g=ticket.getPayload(); if(!g?.email_verified) return res.status(401).json({message:"Google email is not verified"});
 let u=await User.findOne({email:g.email.toLowerCase()});
 if(!u) u=await User.create({name:g.name||g.email.split("@")[0],email:g.email,passwordHash:"",googleId:g.sub,emailVerified:true});
 else {u.googleId=g.sub;u.emailVerified=true;await u.save();}
 res.json({token:issueToken(u),user:publicUser(u)});
 }catch(e){res.status(401).json({message:"Google sign-in could not be verified"});}});
r.post("/auth/forgot-password",async(req,res)=>{const email=String(req.body.email||"").toLowerCase();const u=await User.findOne({email});if(u){const raw=crypto.randomBytes(32).toString("hex");u.resetTokenHash=crypto.createHash("sha256").update(raw).digest("hex");u.resetTokenExpires=new Date(Date.now()+30*60*1000);await u.save();const link=`${process.env.CLIENT_URL}/reset-password?token=${raw}`;if(process.env.BREVO_API_KEY&&process.env.BREVO_SENDER_EMAIL){await axios.post("https://api.brevo.com/v3/smtp/email",{sender:{email:process.env.BREVO_SENDER_EMAIL},to:[{email:u.email}],subject:"Reset your FlowCheck password",htmlContent:`<p>Reset your password using the secure link below. It expires in 30 minutes.</p><p><a href="${link}">Reset password</a></p>`},{headers:{"api-key":process.env.BREVO_API_KEY,"content-type":"application/json"}}).catch(e=>console.error("Password email failed",e.response?.data||e.message));}else console.warn("Password reset link (configure Brevo in production):",link);}
res.json({message:"If the account exists, a password reset email has been sent."});});
r.post("/auth/reset-password",async(req,res)=>{const token=String(req.body.token||""),password=String(req.body.password||"");if(password.length<8)return res.status(400).json({message:"Password must be at least 8 characters"});const hash=crypto.createHash("sha256").update(token).digest("hex");const u=await User.findOne({resetTokenHash:hash,resetTokenExpires:{$gt:new Date()}});if(!u)return res.status(400).json({message:"Reset link is invalid or expired"});u.passwordHash=await bcrypt.hash(password,12);u.resetTokenHash=undefined;u.resetTokenExpires=undefined;await u.save();res.json({message:"Password updated. You can now sign in."});});



// GitHub App setup callback. The GitHub App is installed once per account/organization;
// GitHub handles the repository selection screen and sends events to one app-level webhook.
r.get("/integrations/github/setup",async(req,res)=>{
 const redirect=`${process.env.CLIENT_URL||"http://localhost:5173"}/sites`;
 try{
  const stateToken=String(req.query.state||"");
  if(!stateToken)throw new Error("GitHub did not return the installation state. Start Connect GitHub again.");
  const state=jwt.verify(stateToken,process.env.JWT_SECRET);
  const cookieNonce=req.cookies?.github_app_install_state;
  if(state.purpose!=="github-app-install"||!state.userId||!cookieNonce||cookieNonce!==state.nonce)
   throw new Error("Installation state could not be verified. Allow cookies for this site and start Connect GitHub again.");
  res.clearCookie("github_app_install_state",{path:"/api/integrations/github/setup"});
  const installationId=Number(req.query.installation_id);
  if(!Number.isSafeInteger(installationId)||installationId<=0)throw new Error("GitHub did not return a valid installation.");
  const installation=await getGitHubInstallation(installationId);
  await GitHubInstallation.findOneAndUpdate({userId:state.userId},{
   userId:state.userId,installationId,accountId:installation.account?.id,
   accountLogin:installation.account?.login,accountType:installation.target_type,
   avatarUrl:installation.account?.avatar_url,repositorySelection:installation.repository_selection
  },{upsert:true,new:true,setDefaultsOnInsert:true});
  res.redirect(`${redirect}?github=connected`);
 }catch(e){console.error("[github app setup]",e.response?.data||e.message);res.redirect(`${redirect}?github=error&reason=${encodeURIComponent(e.message||"GitHub installation failed")}`);}
});

r.post("/webhooks/github",async(req,res)=>{
 try{
  const signature=String(req.headers["x-hub-signature-256"]||"");
  const secret=String(process.env.GITHUB_WEBHOOK_SECRET||"");
  if(!secret)return res.status(503).json({message:"GitHub App webhook is not configured"});
  const raw=req.rawBody||Buffer.from(JSON.stringify(req.body||{}));
  const expected="sha256="+crypto.createHmac("sha256",secret).update(raw).digest("hex");
  const a=Buffer.from(signature),b=Buffer.from(expected);
  if(!signature||a.length!==b.length||!crypto.timingSafeEqual(a,b))return res.status(401).json({message:"Invalid GitHub webhook signature"});
  const event=String(req.headers["x-github-event"]||"");
  if(event==="ping")return res.json({received:true});
  const installationId=Number(req.body?.installation?.id||0);
  if(event==="installation"&&req.body?.action==="deleted"&&installationId){
   await Promise.all([
    GitHubInstallation.deleteMany({installationId}),
    Site.updateMany({githubInstallationId:installationId},{$unset:{githubInstallationId:1,githubRepoId:1,githubRepoFullName:1,githubBranch:1,githubConnectedAt:1}})
   ]);
   return res.json({received:true,disconnected:true});
  }
  if(event==="installation_repositories"&&req.body?.action==="removed"&&installationId){
   const removed=(req.body?.repositories_removed||[]).map(repo=>Number(repo.id)).filter(Number.isSafeInteger);
   if(removed.length)await Site.updateMany({githubInstallationId:installationId,githubRepoId:{$in:removed}},{$unset:{githubRepoId:1,githubRepoFullName:1,githubBranch:1,githubConnectedAt:1}});
   return res.json({received:true,removed:removed.length});
  }
  const repoId=Number(req.body?.repository?.id||0);
  if(!installationId||!repoId)return res.json({received:true,ignored:"missing installation or repository"});
  const sites=await Site.find({githubInstallationId:installationId,githubRepoId:repoId});
  if(!sites.length)return res.json({received:true,ignored:"repository not connected in FlowCheck"});
  let queued=0;
  for(const site of sites){
   if(event==="push"){
    const branch=String(req.body?.ref||"").replace(/^refs\/heads\//,"");
    if(site.githubBranch&&branch!==site.githubBranch)continue;
    const head=req.body?.head_commit||req.body?.commits?.at?.(-1)||{};
    const commitSha=String(head.id||req.body?.after||"");
    if(!commitSha||/^0+$/.test(commitSha))continue;
    await Activity.create({userId:site.userId,siteId:site.id,provider:"github",eventType:"push",repo:site.githubRepoFullName,branch,commitSha,message:String(head.message||"").slice(0,1000),author:String(head.author?.name||req.body?.sender?.login||"").slice(0,200),occurredAt:new Date(),deploymentUrl:site.baseUrl});
    const run=await enqueueAutoScan(site,commitSha,"github-push",90_000,{branch,repository:site.githubRepoFullName,message:String(head.message||"").slice(0,1000)});
    if(run)queued++;
   }else if(event==="deployment_status"&&req.body?.deployment_status?.state==="success"){
    const deployment=req.body?.deployment||{};
    const deploymentRef=String(deployment.ref||"").replace(/^refs\/heads\//,"");
    if(site.githubBranch&&deploymentRef&&!/^[a-f0-9]{40}$/i.test(deploymentRef)&&deploymentRef!==site.githubBranch)continue;
    const run=await enqueueAutoScan(site,String(deployment.sha||""),"github-deployment",0,{branch:site.githubBranch,repository:site.githubRepoFullName});
    if(run)queued++;
   }
  }
  return res.status(202).json({received:true,queued});
 }catch(e){console.error("[github app webhook]",e.response?.data||e.message);return res.status(500).json({message:"Could not process GitHub event"});}
});

// GitHub Actions calls this endpoint after the user's deployment job completes.
// It reuses the exact same automatic browser scan queue used by the dashboard button.
r.post("/integrations/github/push/:siteId",async(req,res)=>{try{
 const site=await Site.findById(req.params.siteId);
 if(!site)return res.status(404).json({message:"Site not found"});
 const supplied=String(req.headers["x-flowcheck-secret"]||"");
 const expected=String(site.webhookSecret||"");
 const a=Buffer.from(supplied),b=Buffer.from(expected);
 if(!supplied||a.length!==b.length||!crypto.timingSafeEqual(a,b))return res.status(401).json({message:"Invalid FlowCheck integration secret"});
 const commitSha=String(req.body?.commitSha||req.body?.commit_sha||"").slice(0,100);
 const branch=String(req.body?.branch||"").slice(0,200);
 const repository=String(req.body?.repository||"").slice(0,300);
 const message=String(req.body?.message||"").slice(0,1000);
 if(!commitSha)return res.status(400).json({message:"commitSha is required"});
 const duplicate=await Run.findOne({siteId:site.id,scanType:"auto","deployInfo.commitSha":commitSha}).lean();
 if(duplicate)return res.status(200).json({message:"This commit has already been scanned",duplicate:true,runId:duplicate._id,status:duplicate.status});
 const run=await enqueueAutoScan(site,commitSha,"github-actions");
 if(!run)return res.status(429).json({message:"Automatic scan was not queued. Check execution quota or whether another scan is already running."});
 run.deployInfo={...(run.deployInfo||{}),platform:"github-actions",commitSha,branch,repository,message};
 await run.save();
 publishRun(run.toObject());
 await Activity.create({userId:site.userId,siteId:site.id,provider:"github",eventType:"push_scan",repo:repository,branch,commitSha,message,author:String(req.body?.author||"").slice(0,200),occurredAt:new Date(),deploymentUrl:site.baseUrl});
 return res.status(202).json({message:"GitHub push received; automatic website scan queued",runId:run.id,siteId:site.id,commitSha,status:run.status});
 }catch(e){console.error("[github-actions] trigger failed",e.message);return res.status(500).json({message:e.message||"Could not queue GitHub-triggered scan"})}});
r.post("/webhooks/deploy/:siteId",async(req,res)=>{const s=await Site.findById(req.params.siteId);if(!s)return res.status(404).json({message:"Site not found"});if(req.headers["x-webhook-secret"]!==s.webhookSecret)return res.status(401).json({message:"Invalid webhook secret"});const flows=await Flow.find({siteId:s.id,enabled:true});const owner=await User.findById(s.userId).select("plan planExpiresAt");let queued=0;for(const f of flows){const commitSha=req.body?.head_commit?.id||req.body?.commit||"";if(commitSha&&await Run.exists({siteId:s.id,flowId:f.id,"deployInfo.commitSha":commitSha}))continue;const q=await reserveExecution(s.userId,owner?.plan,owner?.planExpiresAt);if(!q.allowed)break;const run=await Run.create({siteId:s.id,flowId:f.id,flowName:f.name,userId:s.userId,trigger:"deploy",status:"queued",startedAt:new Date(),deployInfo:{commitSha:req.body?.head_commit?.id||req.body?.commit||""}});try{await runQueue.add("execute-flow",{runId:run.id,siteId:s.id,flowId:f.id,userId:s.userId},{jobId:String(run.id),attempts:1});queued++;}catch(err){await Run.findByIdAndUpdate(run.id,{status:"error",summary:"Queue unavailable",errorLog:err.message,finishedAt:new Date()});await releaseExecution(s.userId);}}await enqueueAutoScan(s,req.body?.head_commit?.id||req.body?.commit||"",s.deployPlatform||"webhook").catch(e=>console.error("[webhook] auto scan queue failed",e.message));res.status(202).json({queued,skipped:flows.length-queued,reason:queued<flows.length?"Weekly free execution limit may have been reached.":undefined})});
r.get("/public/status/:slug",async(req,res)=>{const s=await Site.findOne({"statusPage.slug":req.params.slug,"statusPage.enabled":true}).select("name status lastRunAt");if(!s)return res.status(404).json({message:"Status page not found"});res.json(s)});

r.use(auth);

// GitHub App installation is workspace-level. No user tokens or repository webhooks are stored.
r.get("/integrations/github/connect",async(req,res)=>{
 try{
  const slug=String(process.env.GITHUB_APP_SLUG||"").trim();
  if(!slug||!process.env.GITHUB_APP_ID||!process.env.GITHUB_PRIVATE_KEY||!process.env.GITHUB_WEBHOOK_SECRET)
   return res.status(503).json({message:"GitHub connection is being configured by FlowCheck. Please try again later."});
  const nonce=crypto.randomBytes(16).toString("hex");
  const state=jwt.sign({purpose:"github-app-install",userId:req.user.id,nonce},process.env.JWT_SECRET,{expiresIn:"10m"});
  // The install URL is opened on github.com after this API request originates
  // from the separate Vercel frontend. The callback is a cross-site top-level
  // navigation, so this short-lived state cookie must use SameSite=None + Secure.
  res.cookie("github_app_install_state",nonce,{
   httpOnly:true,
   secure:true,
   sameSite:"none",
   maxAge:10*60*1000,
   path:"/api/integrations/github/setup"
  });
  res.json({url:`https://github.com/apps/${encodeURIComponent(slug)}/installations/new?state=${encodeURIComponent(state)}`});
 }catch(e){res.status(500).json({message:"Could not start GitHub installation"});}
});
r.get("/integrations/github/status",async(req,res)=>{
 const c=await GitHubInstallation.findOne({userId:req.user.id}).select("accountLogin accountType avatarUrl repositorySelection createdAt");
 res.json({connected:Boolean(c),account:c?{login:c.accountLogin,accountType:c.accountType,avatarUrl:c.avatarUrl,repositorySelection:c.repositorySelection,connectedAt:c.createdAt}:null});
});
r.get("/integrations/github/repos",async(req,res)=>{
 try{
  const c=await GitHubInstallation.findOne({userId:req.user.id});
  if(!c)return res.status(409).json({message:"Install the FlowCheck GitHub App first"});
  const repositories=await listGitHubInstallationRepositories(c.installationId);
  res.json(repositories.map(repo=>({id:repo.id,fullName:repo.full_name,private:repo.private,defaultBranch:repo.default_branch,htmlUrl:repo.html_url})));
 }catch(e){console.error("[github app repositories]",e.response?.data||e.message);res.status(502).json({message:"Could not load installed repositories. Check the GitHub App installation and permissions."});}
});
r.delete("/integrations/github",async(req,res)=>{
 try{
  const c=await GitHubInstallation.findOne({userId:req.user.id});
  await Site.updateMany({userId:req.user.id},{$unset:{githubInstallationId:1,githubRepoId:1,githubRepoFullName:1,githubBranch:1,githubConnectedAt:1}});
  if(c)await GitHubInstallation.deleteOne({_id:c._id});
  res.json({message:"GitHub disconnected from this FlowCheck workspace. The app installation itself can be removed from GitHub settings."});
 }catch(e){res.status(500).json({message:"Could not disconnect GitHub"});}
});
r.post("/sites/:siteId/github/connect",async(req,res)=>{
 try{
  const site=await ownedSite(req.params.siteId,req.user.id);
  if(!site)return res.status(404).json({message:"Site not found"});
  const installation=await GitHubInstallation.findOne({userId:req.user.id});
  if(!installation)return res.status(409).json({message:"Install the FlowCheck GitHub App first"});
  const repoId=Number(req.body.repoId);
  if(!Number.isSafeInteger(repoId)||repoId<=0)return res.status(400).json({message:"Choose a valid repository"});
  const repositories=await listGitHubInstallationRepositories(installation.installationId);
  const repo=repositories.find(item=>Number(item.id)===repoId);
  if(!repo)return res.status(403).json({message:"This repository is not included in the FlowCheck GitHub App installation. Update the app's repository access on GitHub first."});
  site.githubRepoId=repo.id;site.githubRepoFullName=repo.full_name;site.githubBranch=repo.default_branch;site.githubInstallationId=installation.installationId;site.githubConnectedAt=new Date();site.deployPlatform="github";
  await site.save();
  res.status(200).json({message:"Repository connected. Pushes to the default branch will trigger automatic live website scans.",site:{id:site.id,repo:site.githubRepoFullName,branch:site.githubBranch}});
 }catch(e){console.error("[github app connect repo]",e.response?.data||e.message);res.status(502).json({message:"Could not connect this repository. Check the GitHub App installation and try again."});}
});
r.delete("/sites/:siteId/github/connect",async(req,res)=>{
 try{
  const site=await ownedSite(req.params.siteId,req.user.id);
  if(!site)return res.status(404).json({message:"Site not found"});
  site.githubRepoId=undefined;site.githubRepoFullName=undefined;site.githubBranch=undefined;site.githubInstallationId=undefined;site.githubConnectedAt=undefined;await site.save();
  res.json({message:"Repository disconnected"});
 }catch(e){res.status(500).json({message:"Could not disconnect repository"});}
});

r.get("/queue/status",async(req,res)=>{try{const counts=await runQueue.getJobCounts("waiting","active","completed","failed","delayed");const [waiting,active,failed]=await Promise.all([runQueue.getWaiting(0,4),runQueue.getActive(0,4),runQueue.getFailed(0,4)]);res.json({queue:"flow-runs",counts,recent:{waiting:waiting.map(j=>({id:j.id,name:j.name,ageMs:Date.now()-j.timestamp})),active:active.map(j=>({id:j.id,name:j.name})),failed:failed.map(j=>({id:j.id,name:j.name,reason:j.failedReason}))}})}catch(e){res.status(503).json({message:"Queue diagnostics unavailable",error:e.message})}});

r.get("/usage",async(req,res)=>{try{const user=await User.findById(req.user.id).select("plan planExpiresAt").lean();const usage=await getExecutionUsage({_id:req.user.id,...user});res.json({plan:user?.plan||"free",period:"weekly",executions:usage.used,limit:usage.limit,remaining:usage.remaining,weekStartsAt:usage.weekStart,resetsAt:usage.resetsAt})}catch(e){res.status(500).json({message:"Could not load usage"})}});

// Core workspace APIs
const siteInput = z.object({
 name: z.string().trim().min(2).max(100),
 baseUrl: z.string().url(),
 deployPlatform: z.enum(["manual","vercel","netlify","render","railway","github"]).default("manual")
});
const ownedSite = (siteId,userId) => Site.findOne({_id:siteId,userId});
const publicSite = (site) => {
 const value = site?.toObject ? site.toObject() : { ...site };
 delete value.webhookSecret;
 if(value.authConfig){
  delete value.authConfig.usernameEncrypted;
  delete value.authConfig.passwordEncrypted;
 }
 return value;
};
async function enqueueAutoScan(site, commitSha="", platform="webhook", delay=0, metadata={}) {
 const duplicate=commitSha?await Run.findOne({siteId:site.id,scanType:"auto","deployInfo.commitSha":commitSha}):null;
 if(duplicate){
  if(platform==="github-deployment"&&duplicate.status==="queued"){
   const queuedJob=await runQueue.getJob(String(duplicate.id));
   if(queuedJob&&await queuedJob.getState()==="delayed")await queuedJob.changeDelay(Date.now()).catch(()=>{});
   duplicate.deployInfo={...(duplicate.deployInfo||{}),platform,...metadata};
   await duplicate.save();
  }
  return duplicate;
 }
 const owner=await User.findById(site.userId).select("plan planExpiresAt");
 const quota=await reserveExecution(site.userId,owner?.plan,owner?.planExpiresAt);
 if(!quota.allowed)return null;
 const run=await Run.create({siteId:site.id,userId:site.userId,flowName:"Automatic deployment scan",trigger:"deploy",scanType:"auto",status:"queued",startedAt:new Date(),deployInfo:{platform,commitSha,...metadata}});
 try { await runQueue.add("execute-auto-scan",{runId:run.id,siteId:site.id,userId:site.userId,scanType:"auto",deploymentTrigger:true},{jobId:String(run.id),attempts:1,delay,removeOnComplete:{age:86400,count:1000},removeOnFail:{age:604800,count:5000}}); publishRun(run.toObject()); return run; }
 catch(e){await Run.findByIdAndUpdate(run.id,{status:"error",summary:"Could not queue automatic deployment scan",errorLog:e.message,finishedAt:new Date()});await releaseExecution(site.userId);throw e;}
}
r.get("/sites",async(req,res)=>{try{const sites=await Site.find({userId:req.user.id}).sort({updatedAt:-1}).lean();res.json(sites.map(publicSite))}catch(e){res.status(500).json({message:"Could not load sites"})}});
r.post("/sites",async(req,res)=>{try{const body=siteInput.parse(req.body);const parsed=new URL(body.baseUrl);if(!["http:","https:"].includes(parsed.protocol))return res.status(400).json({message:"Base URL must use HTTP or HTTPS"});const site=await Site.create({userId:req.user.id,...body,baseUrl:parsed.href,webhookSecret:randomSecret(),status:"unknown"});res.status(201).json(publicSite(site))}catch(e){res.status(400).json({message:e.issues?.[0]?.message||e.message||"Could not create site"})}});
r.get("/sites/:siteId",async(req,res)=>{try{const site=await ownedSite(req.params.siteId,req.user.id);if(!site)return res.status(404).json({message:"Site not found"});res.json(publicSite(site))}catch(e){res.status(400).json({message:"Invalid site ID"})}});
r.patch("/sites/:siteId",async(req,res)=>{try{const updates={};if(req.body.name!==undefined)updates.name=String(req.body.name).trim();if(req.body.baseUrl!==undefined){const u=new URL(req.body.baseUrl);if(!["http:","https:"].includes(u.protocol))throw new Error("Base URL must use HTTP or HTTPS");updates.baseUrl=u.href;}if(req.body.deployPlatform!==undefined)updates.deployPlatform=req.body.deployPlatform;const site=await Site.findOneAndUpdate({_id:req.params.siteId,userId:req.user.id},updates,{new:true,runValidators:true});if(!site)return res.status(404).json({message:"Site not found"});res.json(publicSite(site))}catch(e){res.status(400).json({message:e.message||"Could not update site"})}});
r.get("/sites/:siteId/auth-config",async(req,res)=>{try{const site=await ownedSite(req.params.siteId,req.user.id);if(!site)return res.status(404).json({message:"Site not found"});const a=site.authConfig||{};res.json({enabled:Boolean(a.enabled),loginUrl:a.loginUrl||"",username:a.usernameEncrypted?"••••••••":"",hasPassword:Boolean(a.passwordEncrypted),usernameSelector:a.usernameSelector||"",passwordSelector:a.passwordSelector||"",submitSelector:a.submitSelector||"",successSelector:a.successSelector||"",successText:a.successText||"",successUrl:a.successUrl||""});}catch(e){res.status(400).json({message:"Could not load authentication settings"})}});
r.put("/sites/:siteId/auth-config",async(req,res)=>{try{const site=await ownedSite(req.params.siteId,req.user.id);if(!site)return res.status(404).json({message:"Site not found"});const b=req.body||{};if(b.enabled){let loginUrl="";if(String(b.loginUrl||"").trim()){const u=new URL(b.loginUrl);if(!["http:","https:"].includes(u.protocol))return res.status(400).json({message:"Login URL must use HTTP or HTTPS"});if(new URL(site.baseUrl).origin!==u.origin)return res.status(400).json({message:"For security, the login URL must use the same origin as the configured website"});loginUrl=u.href;}const current=site.authConfig||{};const usernameEncrypted=b.username?encrypt(String(b.username)):current.usernameEncrypted;const passwordEncrypted=b.password?encrypt(String(b.password)):current.passwordEncrypted;if(!usernameEncrypted||!passwordEncrypted)return res.status(400).json({message:"Enter the test username and password before the first save"});site.authConfig={enabled:true,loginUrl,usernameEncrypted,passwordEncrypted,usernameSelector:String(b.usernameSelector||""),passwordSelector:String(b.passwordSelector||""),submitSelector:String(b.submitSelector||""),successSelector:String(b.successSelector||""),successText:String(b.successText||""),successUrl:String(b.successUrl||"")};}else site.authConfig={enabled:false};await site.save();res.json({message:"Authentication settings saved",enabled:Boolean(site.authConfig.enabled)});}catch(e){res.status(400).json({message:e.message||"Could not save authentication settings"})}});
r.post("/sites/:siteId/auto-scan",async(req,res)=>{let reserved=false;try{const site=await ownedSite(req.params.siteId,req.user.id);if(!site)return res.status(404).json({message:"Site not found"});const existing=await Run.findOne({siteId:site.id,userId:req.user.id,scanType:"auto",status:{$in:["queued","running"]}}).sort({startedAt:-1});if(existing)return res.status(409).json({message:"An automatic scan is already running for this site.",run:existing});const user=await User.findById(req.user.id).select("plan planExpiresAt");const quota=await reserveExecution(req.user.id,user?.plan,user?.planExpiresAt);reserved=quota.allowed&&!quota.unlimited;if(!quota.allowed)return res.status(429).json({message:"You've used all 5 free executions for this week. Your limit resets next Monday (UTC).",usage:{used:quota.used,limit:quota.limit,remaining:0}});const run=await Run.create({siteId:site.id,flowName:"Automatic deployment scan",userId:req.user.id,activeKey:`${req.user.id}:auto:${site.id}`,trigger:"manual",scanType:"auto",status:"queued",startedAt:new Date()});try{await runQueue.add("execute-auto-scan",{runId:run.id,siteId:site.id,userId:req.user.id,scanType:"auto"},{jobId:String(run.id),attempts:1,removeOnComplete:{age:86400,count:1000},removeOnFail:{age:604800,count:5000}});}catch(queueError){await Run.findByIdAndUpdate(run.id,{status:"error",summary:"Could not queue automatic scan.",errorLog:queueError.message,finishedAt:new Date(),activeKey:undefined});if(reserved)await releaseExecution(req.user.id);return res.status(503).json({message:"Run queue unavailable. Check Redis configuration."});}publishRun(run.toObject());res.status(202).json({message:"Automatic scan queued",run});}catch(e){if(reserved)await releaseExecution(req.user.id).catch(()=>{});res.status(500).json({message:e.message||"Could not start automatic scan"})}});
r.delete("/sites/:siteId",async(req,res)=>{try{
 const site=await Site.findOneAndDelete({_id:req.params.siteId,userId:req.user.id});if(!site)return res.status(404).json({message:"Site not found"});
 await Promise.all([Flow.deleteMany({siteId:site.id,userId:req.user.id}),Run.deleteMany({siteId:site.id,userId:req.user.id})]);
 res.json({message:"Site and its flows deleted"});
}catch(e){res.status(400).json({message:"Could not delete site"})}});
const flowInput=z.object({name:z.string().trim().min(2).max(100),description:z.string().max(2000).optional().default(""),steps:z.array(z.object({action:z.string(),selector:z.string().optional(),target:z.string().optional(),value:z.string().optional(),description:z.string().optional()})).min(1).max(100)});
r.get("/sites/:siteId/flows",async(req,res)=>{try{const site=await ownedSite(req.params.siteId,req.user.id);if(!site)return res.status(404).json({message:"Site not found"});res.json(await Flow.find({siteId:site.id,userId:req.user.id}).sort({createdAt:-1}).lean())}catch(e){res.status(400).json({message:"Could not load flows"})}});
r.post("/sites/:siteId/flows",async(req,res)=>{try{const site=await ownedSite(req.params.siteId,req.user.id);if(!site)return res.status(404).json({message:"Site not found"});const body=flowInput.parse(req.body);const normalizedSteps=body.steps.map(({target,...step})=>({...step,selector:step.selector||target}));const flow=await Flow.create({...body,steps:normalizedSteps,siteId:site.id,userId:req.user.id,enabled:true});res.status(201).json(flow)}catch(e){res.status(400).json({message:e.issues?.[0]?.message||e.message||"Could not create flow"})}});
r.patch("/flows/:flowId",async(req,res)=>{try{const body=flowInput.parse(req.body);const normalizedSteps=body.steps.map(({target,...step})=>({...step,selector:step.selector||target}));const flow=await Flow.findOneAndUpdate({_id:req.params.flowId,userId:req.user.id},{name:body.name,description:body.description,steps:normalizedSteps,updatedAt:new Date()},{new:true,runValidators:true});if(!flow)return res.status(404).json({message:"Flow not found"});res.json(flow)}catch(e){res.status(400).json({message:e.issues?.[0]?.message||e.message||"Could not update flow"})}});
r.delete("/flows/:flowId",async(req,res)=>{const flow=await Flow.findOneAndDelete({_id:req.params.flowId,userId:req.user.id});if(!flow)return res.status(404).json({message:"Flow not found"});res.json({message:"Flow deleted"})});
r.post("/flows/generate",async(req,res)=>{try{if(!process.env.AGENT_URL)return res.status(503).json({message:"AI agent is not configured. Add AGENT_URL and AGENT_KEY to the server environment."});const result=await generateAgent({site_url:req.body.siteUrl,description:req.body.description});res.json(result)}catch(e){res.status(502).json({message:e.response?.data?.detail||e.response?.data?.message||"AI flow generation failed"})}});
r.post("/flows/:flowId/run",async(req,res)=>{let reserved=false;try{const flow=await Flow.findOne({_id:req.params.flowId,userId:req.user.id});if(!flow)return res.status(404).json({message:"Flow not found"});const site=await ownedSite(flow.siteId,req.user.id);if(!site)return res.status(404).json({message:"Site not found"});const existing=await Run.findOne({userId:req.user.id,flowId:flow.id,status:{$in:["queued","running"]}}).sort({startedAt:-1});if(existing)return res.status(409).json({message:"This flow already has an execution in progress.",run:existing});const user=await User.findById(req.user.id).select("plan planExpiresAt");const quota=await reserveExecution(req.user.id,user?.plan,user?.planExpiresAt);reserved=quota.allowed&&!quota.unlimited;if(!quota.allowed)return res.status(429).json({message:"You've used all 5 free executions for this week. Your limit resets next Monday (UTC).",usage:{used:quota.used,limit:quota.limit,remaining:0}});let run;try{run=await Run.create({siteId:site.id,flowId:flow.id,flowName:flow.name,userId:req.user.id,activeKey:`${req.user.id}:${flow.id}`,trigger:"manual",status:"queued",startedAt:new Date()});}catch(createError){if(reserved)await releaseExecution(req.user.id);if(createError?.code===11000)return res.status(409).json({message:"This flow already has an execution in progress."});throw createError;}try{await runQueue.add("execute-flow",{runId:run.id,siteId:site.id,flowId:flow.id,userId:req.user.id},{jobId:String(run.id),attempts:1,removeOnComplete:{age:86400,count:1000},removeOnFail:{age:604800,count:5000}});}catch(queueError){await Run.findByIdAndUpdate(run.id,{status:"error",summary:"Could not queue the run. Check Redis configuration.",errorLog:queueError.message,finishedAt:new Date()});if(reserved)await releaseExecution(req.user.id);return res.status(503).json({message:"Run queue unavailable. Check that Redis is running.",runId:run.id});}publishRun(run.toObject());const usage=await getExecutionUsage({_id:req.user.id,plan:user?.plan,planExpiresAt:user?.planExpiresAt});res.status(202).json({message:"Run queued",run,usage:{used:usage.used,limit:usage.limit,remaining:usage.remaining}});}catch(e){if(reserved)await releaseExecution(req.user.id).catch(()=>{});res.status(500).json({message:"Could not start flow run"})}});
r.get("/runs",async(req,res)=>{try{const runs=await Run.find({userId:req.user.id}).sort({startedAt:-1}).limit(200).lean();res.json(runs)}catch(e){res.status(500).json({message:"Could not load runs"})}});
r.get("/runs/:runId",async(req,res)=>{const run=await Run.findOne({_id:req.params.runId,userId:req.user.id}).lean();if(!run)return res.status(404).json({message:"Run not found"});res.json(run)});
r.get("/dashboard",async(req,res)=>{try{const userId=req.user.id;const todayStart=new Date();todayStart.setHours(0,0,0,0);const [sites,runs,totalSites,passed,failed,today]=await Promise.all([Site.find({userId}).sort({updatedAt:-1}).limit(10).lean(),Run.find({userId}).sort({startedAt:-1}).limit(50).lean(),Site.countDocuments({userId}),Run.countDocuments({userId,status:"passed"}),Run.countDocuments({userId,status:{$in:["failed","error"]}}),Run.countDocuments({userId,startedAt:{$gte:todayStart}})]);res.json({sites:sites.map(publicSite),runs,stats:{sites:totalSites,passed,failed,today}})}catch(e){res.status(500).json({message:"Unable to load dashboard data"})}});

r.post("/auth/logout",(req,res)=>res.json({message:"Logged out"}));
r.get("/settings",async(req,res)=>{const u=await User.findById(req.user.id).select("name email plan subscriptionStatus billingProvider planExpiresAt");const [projects,runs]=await Promise.all([Site.countDocuments({userId:req.user.id}),Run.countDocuments({userId:req.user.id})]);res.json({user:u,projects,runs});});
r.put("/settings/profile",async(req,res)=>{const name=String(req.body.name||"").trim();if(name.length<2||name.length>80)return res.status(400).json({message:"Name must be 2–80 characters"});const u=await User.findByIdAndUpdate(req.user.id,{name},{new:true}).select("name email plan");res.json(u);});
r.get("/plans",async(req,res)=>res.json([{id:"free",name:"Free",inr:0,usd:0,sites:1,flows:1},{id:"starter",name:"Starter",inr:499,usd:9,sites:5,flows:5},{id:"agency",name:"Agency",inr:2499,usd:39,sites:25,flows:999}]));
r.post("/billing/razorpay/order",async(req,res)=>{if(!process.env.RAZORPAY_KEY_ID||!process.env.RAZORPAY_KEY_SECRET)return res.status(503).json({message:"Razorpay is not configured"});const plans={starter:49900,agency:249900};const amount=plans[req.body.plan];if(!amount)return res.status(400).json({message:"Choose a paid plan"});const rz=new Razorpay({key_id:process.env.RAZORPAY_KEY_ID,key_secret:process.env.RAZORPAY_KEY_SECRET});const order=await rz.orders.create({amount,currency:"INR",receipt:`pdc_${req.user.id}_${Date.now()}`,notes:{userId:req.user.id,plan:req.body.plan}});res.json({orderId:order.id,amount:order.amount,currency:order.currency,keyId:process.env.RAZORPAY_KEY_ID});});
r.post("/billing/razorpay/verify",async(req,res)=>{const {razorpay_order_id,razorpay_payment_id,razorpay_signature,plan}=req.body;const expected=crypto.createHmac("sha256",process.env.RAZORPAY_KEY_SECRET||"").update(`${razorpay_order_id}|${razorpay_payment_id}`).digest("hex");if(!process.env.RAZORPAY_KEY_SECRET||expected!==razorpay_signature)return res.status(400).json({message:"Payment signature verification failed"});await User.findByIdAndUpdate(req.user.id,{plan,subscriptionStatus:"active",billingProvider:"razorpay",planExpiresAt:new Date(Date.now()+30*86400000)});res.json({message:"Plan activated"});});
r.post("/billing/stripe/checkout",async(req,res)=>{if(!process.env.STRIPE_SECRET_KEY)return res.status(503).json({message:"Stripe is not configured"});const prices={starter:{inr: "price_starter_inr",usd:"price_starter_usd"},agency:{inr:"price_agency_inr",usd:"price_agency_usd"}};const plan=prices[req.body.plan],currency=req.body.currency==="INR"?"inr":"usd";const priceId=process.env[`STRIPE_${req.body.plan.toUpperCase()}_${currency.toUpperCase()}_PRICE_ID`];if(!plan||!priceId)return res.status(400).json({message:"Stripe price ID is not configured for this plan and currency"});const stripe=new Stripe(process.env.STRIPE_SECRET_KEY);const session=await stripe.checkout.sessions.create({mode:"subscription",line_items:[{price:priceId,quantity:1}],success_url:`${process.env.CLIENT_URL}/settings?payment=success`,cancel_url:`${process.env.CLIENT_URL}/plans?payment=cancelled`,client_reference_id:req.user.id,metadata:{userId:req.user.id,plan:req.body.plan}});res.json({url:session.url});});
r.get("/activity",async(req,res)=>{const since=new Date(Date.now()-90*86400000);const items=await Activity.find({userId:req.user.id,occurredAt:{$gte:since}}).sort({occurredAt:1}).limit(2000);const grouped={};for(const a of items){const k=a.occurredAt.toISOString().slice(0,10);grouped[k]=(grouped[k]||0)+1;}res.json({items,days:Object.entries(grouped).map(([date,count])=>({date,count}))});});
;

export default r;
