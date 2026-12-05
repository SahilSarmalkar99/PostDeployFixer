import axios from "axios";
import { User, Site, Activity } from "../models/index.js";
export async function sendRunEmail(run) {
  if (!process.env.BREVO_API_KEY || !process.env.BREVO_SENDER_EMAIL) {
    console.warn("[email] Run notification not sent: configure BREVO_API_KEY and BREVO_SENDER_EMAIL"); return { sent: false, reason: "Brevo is not configured" };
  }
  const [user, site, activity] = await Promise.all([
    User.findById(run.userId).select("name email"), Site.findById(run.siteId).select("name baseUrl"),
    Activity.findOne({ userId: run.userId, siteId: run.siteId, repo: { $exists: true, $ne: "" } }).sort({ occurredAt: -1 }).select("repo branch commitSha deploymentUrl")
  ]);
  if (!user?.email) return { sent: false, reason: "Account email unavailable" };
  const steps = run.steps || [], passed = steps.filter(s => s.status === "passed").length, failed = steps.filter(s => s.status === "failed").length, skipped = steps.filter(s => s.status === "skipped").length;
  const clientUrl = (process.env.CLIENT_URL || "http://localhost:5173").split(",")[0].replace(/\/$/, "");
  const reportUrl = `${clientUrl}/runs?runId=${run._id}`;
  const esc = v => String(v ?? "—").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const rows = steps.map((s,i)=>`<tr><td>${i+1}</td><td>${esc(s.action)}</td><td>${esc(s.status)}</td><td>${esc(s.message || s.description || "")}</td></tr>`).join("");
  const repo = activity?.repo ? `https://github.com/${activity.repo}` : "No repository linked in recent webhook activity";
  const html = `<div style="font-family:Arial,sans-serif;max-width:720px;margin:auto;color:#202938"><h2>FlowCheck execution report</h2><p><b>Status:</b> ${esc(run.status).toUpperCase()}</p><p><b>Website:</b> ${esc(site?.name)} — <a href="${esc(site?.baseUrl)}">${esc(site?.baseUrl)}</a></p><p><b>Flow:</b> ${esc(run.flowName)}<br><b>Trigger:</b> ${esc(run.trigger)}<br><b>Started:</b> ${esc(run.startedAt)}<br><b>Duration:</b> ${run.durationMs == null ? "—" : (run.durationMs/1000).toFixed(1)+" seconds"}</p><p><b>Repository:</b> ${activity?.repo ? `<a href="${esc(repo)}">${esc(activity.repo)}</a>` : esc(repo)}<br><b>Branch:</b> ${esc(activity?.branch)}<br><b>Commit:</b> ${esc(activity?.commitSha)}<br><b>Deployment:</b> ${activity?.deploymentUrl ? `<a href="${esc(activity.deploymentUrl)}">Open deployment</a>` : "—"}</p><h3>Results</h3><p>Passed: ${passed} · Failed: ${failed} · Skipped: ${skipped}</p>${run.errorLog ? `<p style="color:#b42318"><b>Error:</b> ${esc(run.errorLog)}</p>` : ""}<table cellpadding="8" cellspacing="0" border="1" style="border-collapse:collapse;width:100%;font-size:13px"><thead><tr><th>#</th><th>Action</th><th>Status</th><th>Details</th></tr></thead><tbody>${rows}</tbody></table><p><a href="${esc(reportUrl)}">Open execution report in FlowCheck</a></p></div>`;
  await axios.post("https://api.brevo.com/v3/smtp/email", { sender:{email:process.env.BREVO_SENDER_EMAIL,name:process.env.BREVO_SENDER_NAME||"FlowCheck"}, to:[{email:user.email,name:user.name}], subject:`FlowCheck ${run.status}: ${run.flowName}`, htmlContent:html }, { headers:{"api-key":process.env.BREVO_API_KEY,"content-type":"application/json"}, timeout:15000 });
  console.log(`[email] run report sent to ${user.email}`); return { sent:true, to:user.email };
}
