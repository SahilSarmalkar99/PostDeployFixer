import { Worker } from "bullmq";
import axios from "axios";
import { connection } from "../queues/queue.js";
import { Flow, Site, Run } from "../models/index.js";
import { runAgent, runAutoScan } from "../services/agent.js";
import { decrypt } from "../services/security.js";
import { publishRun } from "../services/live.js";
import { sendRunEmail } from "../services/runEmail.js";

let worker;
let started = false;

// Wait until the newly deployed site responds before starting browser automation.
// A 4xx response still proves that the host is reachable; 5xx/network errors are retried.
async function waitForDeployment(siteUrl, runId, {
  timeoutMs = Number(process.env.DEPLOYMENT_WAIT_TIMEOUT_MS || 5 * 60 * 1000),
  intervalMs = Number(process.env.DEPLOYMENT_WAIT_INTERVAL_MS || 10 * 1000),
  requestTimeoutMs = Number(process.env.DEPLOYMENT_PROBE_TIMEOUT_MS || 15 * 1000),
} = {}) {
  const target = String(siteUrl || '').trim();
  if (!target) throw new Error('Cannot wait for deployment: site URL is missing.');

  const startedAt = Date.now();
  let lastFailure = 'No response received';

  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await axios.get(target, {
        timeout: requestTimeoutMs,
        maxRedirects: 5,
        validateStatus: () => true,
        headers: { 'User-Agent': 'FlowCheck-Deployment-Probe/1.0' },
      });

      if (response.status < 500) {
        console.log(`[worker] deployment is reachable for run ${runId} (HTTP ${response.status})`);
        return { status: response.status, url: response.request?.res?.responseUrl || target };
      }

      lastFailure = `HTTP ${response.status}`;
    } catch (error) {
      lastFailure = error.code || error.message || 'Network request failed';
    }

    const remaining = timeoutMs - (Date.now() - startedAt);
    if (remaining <= 0) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(intervalMs, remaining)));
  }

  throw new Error(`Deployment did not become reachable within ${Math.round(timeoutMs / 1000)} seconds. Last check: ${lastFailure}`);
}

export function startWorker() {
  if (started) return worker;
  started = true;

  worker = new Worker(
    "flow-runs",
    async (job) => {
      const { runId, siteId, flowId, scanType } = job.data || {};
      console.log(`[worker] picked job ${job.id} (${job.name})`, { runId, siteId, flowId });
      let run;

      try {
        run = await Run.findById(runId);
        const site = await Site.findById(siteId);
        const flow = flowId ? await Flow.findById(flowId) : null;

        if (!run) throw new Error(`Run record not found: ${runId}`);
        if (!site) throw new Error(`Site record not found: ${siteId}`);
        if (flowId && !flow) throw new Error(`Flow record not found: ${flowId}`);

        run.status = "running";
        run.summary = job.data?.deploymentTrigger ? "Waiting for the deployed website to become available." : "Browser agent is executing this flow.";
        await run.save();
        publishRun(run.toObject());

        if (job.data?.deploymentTrigger) {
          await waitForDeployment(site.baseUrl, runId);
        }
        if (!process.env.AGENT_URL) throw new Error("AGENT_URL is not configured on the backend");
        if (!process.env.AGENT_KEY) throw new Error("AGENT_KEY is not configured on the backend");

        const authConfig = site.authConfig?.enabled ? {
          enabled: true, login_url: site.authConfig.loginUrl,
          username: decrypt(site.authConfig.usernameEncrypted), password: decrypt(site.authConfig.passwordEncrypted),
          username_selector: site.authConfig.usernameSelector, password_selector: site.authConfig.passwordSelector,
          submit_selector: site.authConfig.submitSelector, success_selector: site.authConfig.successSelector,
          success_text: site.authConfig.successText, success_url: site.authConfig.successUrl,
        } : { enabled: false };
        const result = scanType === "auto" ? await runAutoScan({ site_url: site.baseUrl, auth_config: authConfig }) : await runAgent({
          site_url: site.baseUrl, flow_steps: flow.steps, run_id: run.id, auth_config: authConfig,
        });

        run.status = result.status || "error";
        run.summary = result.summary || "Agent finished without a summary.";
        run.steps = result.steps || [];
        run.pages = result.pages || [];
        run.spaViews = result.spaViews || [];
        run.networkErrors = result.networkErrors || [];
        run.scanType = scanType || "flow";
        run.failedStep = run.steps.find((step) => step.status === "failed") || null;
        run.errorLog = run.failedStep?.message || (run.status === "failed" ? result.summary : "") || "";
        run.consoleErrors = result.consoleErrors || [];
        run.finalUrl = result.finalUrl || site.baseUrl;
        run.finishedAt = new Date();
        run.activeKey = undefined;
        run.durationMs = result.durationMs;
        site.status = run.status === "passed" ? "passed" : "failed";
        site.lastRunAt = new Date();
        await Promise.all([run.save(), site.save()]);
        publishRun(run.toObject());
        await sendRunEmail(run).catch(emailError => console.error("[email] Could not send run report:", emailError.response?.data || emailError.message));

        console.log(`[worker] job ${job.id} completed with status ${run.status}`);
        return { runId, status: run.status };
      } catch (error) {
        console.error(`[worker] job ${job.id} failed:`, {
          message: error.message,
          status: error.response?.status,
          agentDetail: error.response?.data?.detail || error.response?.data?.message,
          stack: error.stack,
        });
        if (run) {
          run.status = "error";
          run.summary = "The browser check could not complete.";
          run.errorLog = typeof (error.response?.data?.detail || error.response?.data?.message) === "string" ? (error.response?.data?.detail || error.response?.data?.message) : JSON.stringify(error.response?.data?.detail || error.response?.data || error.message);
          run.failedStep = { status: "failed", action: "agent_request", message: run.errorLog };
          run.finishedAt = new Date();
          run.activeKey = undefined;
          await run.save().catch((saveError) => console.error("[worker] could not save run failure:", saveError.message));
          publishRun(run.toObject());
          await sendRunEmail(run).catch(emailError => console.error("[email] Could not send failure report:", emailError.response?.data || emailError.message));
        }
        throw error;
      }
    },
    {
      connection,
      concurrency: Number(process.env.WORKER_CONCURRENCY || 2),
      lockDuration: 240000,
      stalledInterval: 30000,
      maxStalledCount: 2,
    }
  );

  worker.on("ready", () => console.log("[worker] BullMQ worker is ready and listening on flow-runs"));
  worker.on("active", (job) => console.log(`[worker] active job ${job.id}`));
  worker.on("completed", (job) => console.log(`[worker] completed job ${job.id}`));
  worker.on("failed", (job, error) => console.error(`[worker] failed job ${job?.id}:`, error.message));
  worker.on("stalled", (jobId) => console.error(`[worker] stalled job ${jobId}`));
  worker.on("error", (error) => console.error("[worker] runtime error:", error.message));

  return worker;
}

export function getWorkerStatus() {
  return { started, running: Boolean(worker && !worker.closing), queueName: "flow-runs" };
}
