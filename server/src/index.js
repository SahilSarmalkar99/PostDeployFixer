import "dotenv/config";import express from "express";import cors from "cors";import helmet from "helmet";import cookieParser from "cookie-parser";import rateLimit from "express-rate-limit";import connectDB from "./config/db.js";import routes from "./routes/api.js";import { startWorker, getWorkerStatus } from "./workers/runner.js";import { connection, runQueue } from "./queues/queue.js";import Stripe from "stripe";import crypto from "node:crypto";import {User} from "./models/index.js";import {createServer} from "node:http";import {attachLive} from "./services/live.js";const app=express();
// Render terminates TLS and forwards the original client address.
app.set("trust proxy",1);
app.use(helmet());
const allowedOrigins=(process.env.CLIENT_URL||"http://localhost:5173").split(",").map(value=>value.trim()).filter(Boolean);
app.use(cors({origin:allowedOrigins,credentials:true}));
// Payment webhooks must receive the unmodified request body for signature verification.
app.post("/api/webhooks/stripe",express.raw({type:"application/json"}),async(req,res)=>{try{
 if(!process.env.STRIPE_SECRET_KEY||!process.env.STRIPE_WEBHOOK_SECRET)return res.status(503).send("Stripe webhook is not configured");
 const stripe=new Stripe(process.env.STRIPE_SECRET_KEY);const event=stripe.webhooks.constructEvent(req.body,req.headers["stripe-signature"],process.env.STRIPE_WEBHOOK_SECRET);
 if(event.type==="checkout.session.completed"){const session=event.data.object;const userId=session.client_reference_id||session.metadata?.userId;const plan=session.metadata?.plan;if(userId&&["starter","agency"].includes(plan))await User.findByIdAndUpdate(userId,{plan,subscriptionStatus:"active",billingProvider:"stripe",subscriptionId:session.subscription,planExpiresAt:null});}
 if(event.type==="customer.subscription.deleted"){const sub=event.data.object;await User.findOneAndUpdate({subscriptionId:sub.id},{plan:"free",subscriptionStatus:"cancelled",subscriptionId:null});}
 res.json({received:true});
 }catch(e){console.error("Stripe webhook error",e.message);res.status(400).send("Invalid webhook");}});
app.post("/api/webhooks/razorpay",express.raw({type:"application/json"}),async(req,res)=>{try{
 const secret=process.env.RAZORPAY_WEBHOOK_SECRET;if(!secret)return res.status(503).send("Razorpay webhook is not configured");
 const signature=req.headers["x-razorpay-signature"];const expected=crypto.createHmac("sha256",secret).update(req.body).digest("hex");
 if(!signature||!crypto.timingSafeEqual(Buffer.from(signature),Buffer.from(expected)))return res.status(400).send("Invalid signature");
 const event=JSON.parse(req.body.toString());if(event.event==="subscription.charged"||event.event==="payment.captured"){const notes=event.payload?.payment?.entity?.notes||event.payload?.subscription?.entity?.notes;const userId=notes?.userId,plan=notes?.plan;if(userId&&["starter","agency"].includes(plan))await User.findByIdAndUpdate(userId,{plan,subscriptionStatus:"active",billingProvider:"razorpay"});}
 res.json({received:true});
 }catch(e){res.status(400).send("Invalid webhook");}});
app.use(express.json({limit:"1mb",verify:(req,res,buf)=>{req.rawBody=Buffer.from(buf);}}));app.use(cookieParser());app.use("/api/auth",rateLimit({windowMs:15*60*1000,limit:30}));app.get("/health",async(req,res)=>{
 try {
  const [redis,counts]=await Promise.all([connection.ping(),runQueue.getJobCounts("waiting","active","completed","failed","delayed")]);
  res.json({status:"ok",service:"post-deploy-flow-checker",redis,worker:getWorkerStatus(),queue:counts});
 } catch(error) {
  res.status(503).json({status:"degraded",service:"post-deploy-flow-checker",redis:"unavailable",worker:getWorkerStatus(),error:error.message});
 }
});app.use("/api",routes);app.use((err,req,res,next)=>{console.error(err);res.status(500).json({message:"Internal server error"})});const port=process.env.PORT||4000;const server=createServer(app);attachLive(server);connectDB().then(()=>{startWorker();server.listen(port,()=>console.log(`API listening on ${port}`))}).catch(e=>{console.error(e);process.exit(1)});