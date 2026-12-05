import { Worker } from "bullmq";
import { connection } from "../queues/queue.js";
import { Flow, Site, Run } from "../models/index.js";
import { runAgent } from "../services/agent.js";
import { decrypt } from "../services/security.js";

let worker;
let started = false;

export function startWorker() {
  if (started) return worker;
  started = true;

  worker = new Worker(
    "flow-runs",
    async (job) => {
      const { runId, siteId, flowId } = job.data || {};
      console.log(`[worker] picked job ${job.id} (${job.name})`, { runId, siteId, flowId });
      let run;

      try {
        run = await Run.findById(runId);
        const site = await Site.findById(siteId);
        const flow = await Flow.findById(flowId);

        if (!run) throw new Error(`Run record not found: ${runId}`);
        if (!site) throw new Error(`Site record not found: ${siteId}`);
        if (!flow) throw new Error(`Flow record not found: ${flowId}`);

        run.status = "running";
        run.summary = "Browser agent is executing this flow.";
        await run.save();

        if (!process.env.AGENT_URL) throw new Error("AGENT_URL is not configured on the backend");
        if (!process.env.AGENT_KEY) throw new Error("AGENT_KEY is not configured on the backend");

        const result = await runAgent({
          site_url: site.baseUrl,
          flow_steps: flow.steps,
          run_id: run.id,
          auth_config: site.authConfig?.enabled ? {
            enabled: true,
            login_url: site.authConfig.loginUrl,
            username: decrypt(site.authConfig.usernameEncrypted),
            password: decrypt(site.authConfig.passwordEncrypted),
            username_selector: site.authConfig.usernameSelector,
            password_selector: site.authConfig.passwordSelector,
            submit_selector: site.authConfig.submitSelector,
            success_selector: site.authConfig.successSelector,
            success_text: site.authConfig.successText,
            success_url: site.authConfig.successUrl,
          } : { enabled: false },
        });

        run.status = result.status || "error";
        run.summary = result.summary || "Agent finished without a summary.";
        run.steps = result.steps || [];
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

        console.log(`[worker] job ${job.id} completed with status ${run.status}`);
        return { runId, status: run.status };
      } catch (error) {
        console.error(`[worker] job ${job.id} failed:`, error.stack || error.message);
        if (run) {
          run.status = "error";
          run.summary = "The browser check could not complete.";
          run.errorLog = typeof (error.response?.data?.detail || error.response?.data?.message) === "string" ? (error.response?.data?.detail || error.response?.data?.message) : JSON.stringify(error.response?.data?.detail || error.response?.data || error.message);
          run.failedStep = { status: "failed", action: "agent_request", message: run.errorLog };
          run.finishedAt = new Date();
          run.activeKey = undefined;
          await run.save().catch((saveError) => console.error("[worker] could not save run failure:", saveError.message));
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
