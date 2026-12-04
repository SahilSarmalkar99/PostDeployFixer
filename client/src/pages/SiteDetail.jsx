import React, { useCallback, useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { Play, Plus, Copy, ArrowLeft, RefreshCw } from "lucide-react";
import api from "../services/api";

const DEFAULT_STEPS = [
  { action: "visit", value: "/", description: "Open homepage" },
  { action: "assert_text", value: "Example Domain", description: "Verify page content" },
];

export default function SiteDetail() {
  const { id } = useParams();
  const [site, setSite] = useState(null);
  const [flows, setFlows] = useState([]);
  const [usage, setUsage] = useState(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [stepsText, setStepsText] = useState(JSON.stringify(DEFAULT_STEPS, null, 2));
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState("");
  const [running, setRunning] = useState("");
  const [creating, setCreating] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [siteResponse, flowsResponse, usageResponse] = await Promise.all([
        api.get(`/sites/${id}`),
        api.get(`/sites/${id}/flows`),
        api.get("/usage").catch(() => null),
      ]);
      setSite(siteResponse.data);
      setFlows(Array.isArray(flowsResponse.data) ? flowsResponse.data : []);
      setUsage(usageResponse?.data || null);
    } catch (error) {
      setMsg(error.response?.data?.message || "Could not load this site.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function create(event) {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    setMsg("");
    try {
      const steps = JSON.parse(stepsText);
      if (!Array.isArray(steps) || steps.length === 0) {
        throw new Error("Steps must be a non-empty JSON array.");
      }
      await api.post(`/sites/${id}/flows`, { name, description, steps });
      setShow(false);
      setName("");
      setDescription("");
      setStepsText(JSON.stringify(DEFAULT_STEPS, null, 2));
      setMsg("Flow created successfully.");
      await load();
    } catch (error) {
      setMsg(error.response?.data?.message || error.message || "Could not create flow.");
    } finally {
      setCreating(false);
    }
  }

  async function generate() {
    if (generating || !description.trim() || !site) return;
    setGenerating(true);
    setMsg("");
    try {
      const { data } = await api.post("/flows/generate", {
        siteUrl: site.baseUrl,
        description: description.trim(),
      });
      if (!Array.isArray(data.steps) || data.steps.length === 0) {
        throw new Error("The agent did not return valid executable steps.");
      }
      setStepsText(JSON.stringify(data.steps, null, 2));
      setMsg("AI generated steps. Review them before saving.");
    } catch (error) {
      setMsg(error.response?.data?.message || error.message || "AI generation failed. Check agent configuration.");
    } finally {
      setGenerating(false);
    }
  }

  async function run(flowId) {
    // Prevent double-clicks and duplicate requests while a run is being submitted.
    if (running) return;
    setRunning(flowId);
    setMsg("Submitting run…");
    try {
      const { data } = await api.post(`/flows/${flowId}/run`);
      const remaining = data.usage?.remaining;
      const limit = data.usage?.limit;
      setMsg(
        `Run ${data.run?._id || data.runId || ""} queued.` +
        (Number.isInteger(remaining) && Number.isInteger(limit)
          ? ` ${remaining} of ${limit} free weekly executions remaining.`
          : "")
      );
      await load();
    } catch (error) {
      const message = error.response?.data?.message || "Could not start run.";
      setMsg(message);
      if (error.response?.status === 429) {
        await api.get("/usage").then((response) => setUsage(response.data)).catch(() => {});
      }
    } finally {
      setRunning("");
    }
  }

  async function copyWebhook() {
    const url = `${(import.meta.env.VITE_API_URL || "http://localhost:4000/api").replace(/\/api$/, "")}/api/webhooks/deploy/${site._id}`;
    try {
      await navigator.clipboard.writeText(url);
      setMsg("Webhook URL copied.");
    } catch {
      setMsg(url);
    }
  }

  if (loading && !site) return <div className="panel">Loading site…</div>;
  if (!site) return <div className="panel"><p>{msg || "Site could not be loaded."}</p><button className="secondary" onClick={load}><RefreshCw size={14}/> Retry</button></div>;

  return (
    <>
      <Link to="/sites" className="back-link"><ArrowLeft size={15}/> All sites</Link>
      <div className="page-heading">
        <div>
          <div className="eyebrow">SITE OVERVIEW</div>
          <h1>{site.name}</h1>
          <p className="muted">{site.baseUrl}</p>
        </div>
        <span className={`status large ${site.status || "unknown"}`}><i/>{site.status || "unknown"}</span>
      </div>

      {usage && usage.limit !== null && (
        <div className="panel" style={{ marginBottom: 16 }}>
          <div className="section-head">
            <div><h2>Free plan usage</h2><p className="muted">Weekly browser-flow executions</p></div>
            <b>{usage.executions} / {usage.limit}</b>
          </div>
          <p className="muted">{usage.remaining} executions remaining this week. Resets {usage.resetsAt ? new Date(usage.resetsAt).toLocaleString() : "next Monday"}.</p>
        </div>
      )}

      <div className="panel webhook-panel">
        <div>
          <h2>Deploy webhook</h2>
          <p className="muted">Trigger your checks after a successful deployment.</p>
          <code>{(import.meta.env.VITE_API_URL || "http://localhost:4000/api").replace(/\/api$/, "")}/api/webhooks/deploy/{site._id}</code>
        </div>
        <button className="secondary" onClick={copyWebhook}><Copy size={15}/> Copy URL</button>
      </div>

      <div className="section-head standalone">
        <div><h2>Test flows</h2><p className="muted">A flow is a real user journey to verify.</p></div>
        <button className="primary" onClick={() => setShow(true)}><Plus size={16}/> Create flow</button>
      </div>
      {msg && <div className="notice">{msg}</div>}

      {flows.length ? flows.map((flow) => (
        <div className="flow-row" key={flow._id}>
          <div className="flow-icon"><Play size={16}/></div>
          <div className="flow-info">
            <b>{flow.name}</b>
            <small>{flow.description || "No description added"}</small>
          </div>
          <span className="muted">{flow.steps?.length || 0} steps</span>
          <button className="secondary" onClick={() => run(flow._id)} disabled={Boolean(running)}>
            <Play size={14}/> {running === flow._id ? "Queueing…" : "Run now"}
          </button>
        </div>
      )) : (
        <div className="panel empty-state">
          <h3>No flows configured</h3>
          <p>Create your first user journey, then run it against the live site.</p>
          <button className="primary" onClick={() => setShow(true)}><Plus size={16}/> Create flow</button>
        </div>
      )}

      {show && (
        <div className="modal-backdrop">
          <form className="modal" onSubmit={create}>
            <button type="button" className="modal-close" onClick={() => setShow(false)}>×</button>
            <div className="eyebrow">FLOW BUILDER</div>
            <h2>Create a test flow</h2>
            <label>Flow name</label>
            <input required minLength={2} placeholder="User login" value={name} onChange={(event) => setName(event.target.value)}/>
            <label>Describe the journey</label>
            <textarea rows="4" placeholder="Visit the login page, enter test credentials and verify the dashboard appears." value={description} onChange={(event) => setDescription(event.target.value)}/>
            <label>Executable steps (JSON)</label>
            <textarea rows="8" value={stepsText} onChange={(event) => setStepsText(event.target.value)} spellCheck="false"/>
            <button type="button" className="secondary full" onClick={generate} disabled={!description.trim() || generating}>
              {generating ? "Generating…" : "Generate steps with AI"}
            </button>
            <p className="muted tiny">Review the JSON. Supported actions: visit, click, type, select, wait, assert_text, assert_url.</p>
            <button className="primary full" disabled={creating}>{creating ? "Creating…" : "Create flow"} <Plus size={16}/></button>
          </form>
        </div>
      )}
    </>
  );
}
