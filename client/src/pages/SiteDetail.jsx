import React, { useCallback, useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { Play, Plus, ArrowLeft, RefreshCw, Trash2, ChevronDown, ShieldCheck, Eye, EyeOff, Code2, ListPlus, ScanSearch, Github, Unplug } from "lucide-react";
import api from "../services/api";

const blankStep = () => ({ action: "click", selector: "", value: "", description: "" });
const starterSteps = [
  { action: "visit", value: "/", description: "Open the application" },
  { action: "assert_text", selector: "body", value: "", description: "Verify expected page content" },
];

export default function SiteDetail() {
  const { id } = useParams();
  const [site, setSite] = useState(null), [flows, setFlows] = useState([]), [usage, setUsage] = useState(null);
  const [name, setName] = useState(""), [description, setDescription] = useState(""), [steps, setSteps] = useState(starterSteps);
  const [show, setShow] = useState(false), [editingFlowId, setEditingFlowId] = useState(null), [advanced, setAdvanced] = useState(false), [stepsText, setStepsText] = useState(JSON.stringify(starterSteps, null, 2));
  const [msg, setMsg] = useState(""), [running, setRunning] = useState(""), [scanning, setScanning] = useState(false), [creating, setCreating] = useState(false), [generating, setGenerating] = useState(false), [loading, setLoading] = useState(true);
  const [auth, setAuth] = useState({ enabled: false, loginUrl: "", username: "", password: "", usernameSelector: "", passwordSelector: "", submitSelector: "", successSelector: "", successText: "", successUrl: "" });
  const [authSaved, setAuthSaved] = useState(false), [savingAuth, setSavingAuth] = useState(false), [showPassword, setShowPassword] = useState(false), [showAuthAdvanced, setShowAuthAdvanced] = useState(false);
  const [githubConnected, setGithubConnected] = useState(false), [githubRepos, setGithubRepos] = useState([]), [selectedRepo, setSelectedRepo] = useState(""), [githubBusy, setGithubBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sr, fr, ur, ar, gh] = await Promise.all([api.get(`/sites/${id}`), api.get(`/sites/${id}/flows`), api.get("/usage").catch(() => null), api.get(`/sites/${id}/auth-config`).catch(() => null), api.get("/integrations/github/status").catch(() => ({ data: { connected: false } }))]);
      setSite(sr.data); setFlows(Array.isArray(fr.data) ? fr.data : []); setUsage(ur?.data || null);
      setGithubConnected(Boolean(gh.data.connected));
      if (gh.data.connected) {
        const repos = await api.get("/integrations/github/repos").catch(() => ({ data: [] }));
        setGithubRepos(Array.isArray(repos.data) ? repos.data : []);
      } else setGithubRepos([]);
      if (ar?.data) { setAuth(a => ({ ...a, ...ar.data, username: "", password: "" })); setAuthSaved(Boolean(ar.data.enabled)); }
    } catch (error) { setMsg(error.response?.data?.message || "Could not load this site."); }
    finally { setLoading(false); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  function updateStep(index, key, value) { setSteps(old => old.map((s, i) => i === index ? { ...s, [key]: value } : s)); }
  function addStep() { setSteps(old => [...old, blankStep()]); }
  function removeStep(index) { setSteps(old => old.filter((_, i) => i !== index)); }
  function openBuilder() { setEditingFlowId(null); setName(""); setDescription(""); setSteps(starterSteps); setStepsText(JSON.stringify(starterSteps, null, 2)); setAdvanced(false); setShow(true); }
  function openEdit(flow) { setEditingFlowId(flow._id); setName(flow.name || ""); setDescription(flow.description || ""); setSteps(flow.steps || []); setStepsText(JSON.stringify(flow.steps || [], null, 2)); setAdvanced(false); setShow(true); }
  async function create(event) {
    event.preventDefault(); if (creating) return; setCreating(true); setMsg("");
    try {
      const finalSteps = advanced ? JSON.parse(stepsText) : steps;
      if (!Array.isArray(finalSteps) || !finalSteps.length) throw new Error("Add at least one test step.");
      if (editingFlowId) await api.patch(`/flows/${editingFlowId}`, { name, description, steps: finalSteps }); else await api.post(`/sites/${id}/flows`, { name, description, steps: finalSteps });
      setShow(false); setMsg(editingFlowId ? "Flow updated successfully." : "Flow created successfully."); await load();
    } catch (error) { setMsg(error.response?.data?.message || error.message || "Could not create flow."); }
    finally { setCreating(false); }
  }
  async function generate() {
    if (generating || !description.trim() || !site) return; setGenerating(true); setMsg("");
    try { const { data } = await api.post("/flows/generate", { siteUrl: site.baseUrl, description: description.trim() }); if (!Array.isArray(data.steps) || !data.steps.length) throw new Error("AI did not return valid steps."); setSteps(data.steps); setStepsText(JSON.stringify(data.steps, null, 2)); setAdvanced(false); setMsg("AI generated steps. Review them before saving."); }
    catch (error) { setMsg(error.response?.data?.message || "AI generation failed. Check agent configuration."); }
    finally { setGenerating(false); }
  }
  async function startAutoScan() {
    if (scanning) return; setScanning(true); setMsg("Queueing automatic deployment scan…");
    try { const { data } = await api.post(`/sites/${id}/auto-scan`); setMsg(`Automatic scan queued. Run ID: ${data.run?._id || ""}`); }
    catch (error) { setMsg(error.response?.data?.message || "Could not start automatic scan."); if (error.response?.status === 429) await api.get("/usage").then(r => setUsage(r.data)).catch(() => {}); }
    finally { setScanning(false); }
  }
  async function run(flowId) {
    if (running) return; setRunning(flowId); setMsg("Submitting run…");
    try { const { data } = await api.post(`/flows/${flowId}/run`); setMsg(`Run ${data.run?._id || data.runId || ""} queued.`); await load(); }
    catch (error) { setMsg(error.response?.data?.message || "Could not start run."); if (error.response?.status === 429) await api.get("/usage").then(r => setUsage(r.data)).catch(() => {}); }
    finally { setRunning(""); }
  }
  async function attachGithubRepository() {
    if (!selectedRepo || githubBusy) return;
    const repo = githubRepos.find(item => item.fullName === selectedRepo);
    if (!repo) return;
    setGithubBusy(true); setMsg("");
    try {
      await api.post(`/sites/${id}/github/connect`, { repoId: repo.id, fullName: repo.fullName });
      setMsg(`Connected ${repo.fullName}. Pushes to ${repo.defaultBranch} will trigger automatic live scans.`);
      await load();
    } catch (error) {
      setMsg(error.response?.data?.message || "Could not connect this repository.");
    } finally { setGithubBusy(false); }
  }

  async function detachGithubRepository() {
    if (githubBusy || !window.confirm("Stop automatic scans for this GitHub repository?")) return;
    setGithubBusy(true); setMsg("");
    try { await api.delete(`/sites/${id}/github/connect`); setMsg("GitHub repository disconnected."); await load(); }
    catch (error) { setMsg(error.response?.data?.message || "Could not disconnect repository."); }
    finally { setGithubBusy(false); }
  }

  async function saveAuth(e) {
    e.preventDefault(); setSavingAuth(true); setMsg("");
    try { if (!authSaved && (!auth.username.trim() || !auth.password)) throw new Error("Enter the test username and password before the first save."); const payload = { ...auth }; if (!payload.username) delete payload.username; if (!payload.password) delete payload.password; await api.put(`/sites/${id}/auth-config`, payload); setAuthSaved(Boolean(auth.enabled)); setAuth(a => ({ ...a, username: "", password: "" })); setMsg(auth.enabled ? "Authentication profile saved securely." : "Authentication disabled."); await load(); }
    catch (error) { setMsg(error.response?.data?.message || "Could not save authentication settings."); }
    finally { setSavingAuth(false); }
  }
  if (loading && !site) return <div className="panel">Loading site…</div>;
  if (!site) return <div className="panel"><p>{msg || "Site could not be loaded."}</p><button className="secondary" onClick={load}><RefreshCw size={14}/> Retry</button></div>;
  const field = { width: "100%", marginTop: 6 };
  const stepTypes = ["visit", "click", "type", "select", "wait", "assert_text", "assert_url"];
  return <>
    <Link to="/sites" className="back-link"><ArrowLeft size={15}/> All sites</Link>
    <div className="page-heading"><div><div className="eyebrow">AUTONOMOUS DEPLOYMENT TESTING</div><h1>{site.name}</h1><p className="muted">{site.baseUrl}</p></div><div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}><span className={`status large ${site.status || "unknown"}`}><i/>{site.status || "unknown"}</span><button className="primary" onClick={startAutoScan} disabled={scanning}><ScanSearch size={16}/>{scanning?"Queueing scan…":"Run automatic scan"}</button><Link className="secondary" to="/runs">View reports</Link></div></div>
    <div className="panel" style={{marginBottom:16}}><h2>Automatic deployment scan</h2><p className="muted">FlowCheck discovers same-origin pages, checks HTTP responses, maps navigation, inspects forms and controls, checks internal links, and captures browser/network errors. It does not submit forms or perform destructive actions.</p></div>
    {usage && usage.limit !== null && <div className="panel" style={{ marginBottom: 16 }}><div className="section-head"><div><h2>Free plan usage</h2><p className="muted">Weekly browser-flow executions</p></div><b>{usage.executions} / {usage.limit}</b></div><p className="muted">{usage.remaining} executions remaining this week.</p></div>}

    <section className="panel" style={{ marginBottom: 16 }}>
      <div className="section-head" style={{ alignItems: "center" }}>
        <div><div className="eyebrow">AUTOMATIC DEPLOYMENT TRIGGER</div><h2 style={{ margin: "4px 0" }}>GitHub repository</h2><p className="muted">Connect this website to the repository that deploys it. FlowCheck registers and secures the webhook automatically.</p></div>
        {site.githubRepoFullName && <span className="status passed"><i/> Monitoring</span>}
      </div>
      {site.githubRepoFullName ? <>
        <div className="usage-line"><span>Connected repository</span><b>{site.githubRepoFullName}</b></div>
        <div className="usage-line"><span>Watched branch</span><b>{site.githubBranch || "Default branch"}</b></div>
        <p className="muted tiny">After a push, FlowCheck waits for the live website to become available and then runs the existing browser scan.</p>
        <button className="secondary" onClick={detachGithubRepository} disabled={githubBusy}><Unplug size={15}/> {githubBusy ? "Updating…" : "Disconnect repository"}</button>
      </> : githubConnected ? <>
        <label htmlFor="github-repository-select">Choose the repository for this website</label>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 6 }}>
          <select id="github-repository-select" style={{ flex: "1 1 260px" }} value={selectedRepo} onChange={e => setSelectedRepo(e.target.value)}>
            <option value="">Select a GitHub repository</option>
            {githubRepos.map(repo => <option key={repo.id} value={repo.fullName}>{repo.fullName}{repo.private ? " · Private" : ""}</option>)}
          </select>
          <button className="primary" onClick={attachGithubRepository} disabled={!selectedRepo || githubBusy}><Github size={15}/> {githubBusy ? "Connecting…" : "Enable auto scans"}</button>
        </div>
        <p className="muted tiny" style={{ marginTop: 9 }}>No repository secrets or manual webhook setup. You need admin access to the selected repository.</p>
      </> : <>
        <p className="muted">Install the FlowCheck GitHub App first. Choose which repositories it can access on GitHub.</p>
        <Link className="primary" to="/sites"><Github size={15}/> Connect GitHub</Link>
      </>}
    </section>

    <section className="auth-card">
      <div className="auth-card-head">
        <div className="auth-icon"><ShieldCheck size={20}/></div>
        <div className="auth-head-copy"><div className="eyebrow">OPTIONAL SETUP</div><h2>Login details</h2><p>Enter a test account. FlowCheck will try to discover the login page and fields automatically.</p></div>
        <span className={`auth-state ${authSaved ? "is-ready" : "is-empty"}`}><i/>{authSaved ? "Saved" : "Not set up"}</span>
      </div>
      <form onSubmit={saveAuth} className="auth-form">
        <label className="auth-toggle"><input type="checkbox" checked={Boolean(auth.enabled)} onChange={e => setAuth(a => ({ ...a, enabled: e.target.checked }))}/><span className="auth-toggle-ui"/><span><b>Use automatic login</b><small>Sign in automatically before every test flow for this site.</small></span></label>
        {auth.enabled && <>
          <div className="auth-basic-grid">
            <div className="auth-field auth-field-wide"><label htmlFor="auth-login-url">Login page address (optional)</label><input id="auth-login-url" type="url" value={auth.loginUrl} onChange={e => setAuth(a => ({ ...a, loginUrl: e.target.value }))} placeholder="Leave blank to auto-detect login page"/><small>FlowCheck will look for a login link and detect the login fields automatically.</small></div>
            <div className="auth-field"><label htmlFor="auth-username">Test email or username</label><input id="auth-username" autoComplete="off" required={!authSaved} value={auth.username} onChange={e => setAuth(a => ({ ...a, username: e.target.value }))} placeholder={authSaved ? "Saved securely — enter to change" : "qa-user@yourcompany.com"}/></div>
            <div className="auth-field"><label htmlFor="auth-password">Test password</label><div className="auth-password-wrap"><input id="auth-password" autoComplete="new-password" type={showPassword ? "text" : "password"} required={!authSaved} value={auth.password} onChange={e => setAuth(a => ({ ...a, password: e.target.value }))} placeholder={authSaved ? "Saved securely — enter to change" : "Enter test account password"}/><button type="button" className="auth-eye" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(v => !v)}>{showPassword ? <EyeOff size={16}/> : <Eye size={16}/>}</button></div></div>
          </div>
          <div className="auth-auto-note"><ShieldCheck size={16}/><span><b>We'll try to detect the login fields automatically.</b><small>If your login page uses custom fields, open the advanced settings below.</small></span></div>
          <button type="button" className="auth-advanced-trigger" onClick={() => setShowAuthAdvanced(v => !v)}><span>{showAuthAdvanced ? "Hide advanced settings" : "My login page needs custom selectors"}</span><ChevronDown size={16} style={{ transform: showAuthAdvanced ? "rotate(180deg)" : "none", transition: ".2s" }}/></button>
          {showAuthAdvanced && <div className="auth-advanced-grid">
            <div className="auth-field"><label>Username field selector</label><input value={auth.usernameSelector} onChange={e => setAuth(a => ({ ...a, usernameSelector: e.target.value }))} placeholder={'Auto-detect (or input[type="email"])'}/><small>CSS selector for the email or username box.</small></div>
            <div className="auth-field"><label>Password field selector</label><input value={auth.passwordSelector} onChange={e => setAuth(a => ({ ...a, passwordSelector: e.target.value }))} placeholder={'Auto-detect (or input[type="password"])'}/><small>CSS selector for the password box.</small></div>
            <div className="auth-field auth-field-wide"><label>Sign-in button selector</label><input value={auth.submitSelector} onChange={e => setAuth(a => ({ ...a, submitSelector: e.target.value }))} placeholder={'Auto-detect (or button[type="submit"])'}/><small>CSS selector for the button that submits the login form.</small></div>
            <div className="auth-field"><label>After login, expected URL (optional)</label><input value={auth.successUrl} onChange={e => setAuth(a => ({ ...a, successUrl: e.target.value }))} placeholder="/dashboard"/></div>
            <div className="auth-field"><label>Or expected page text (optional)</label><input value={auth.successText} onChange={e => setAuth(a => ({ ...a, successText: e.target.value }))} placeholder="Welcome back"/></div>
            <div className="auth-field auth-field-wide"><label>Or visible element selector (optional)</label><input value={auth.successSelector} onChange={e => setAuth(a => ({ ...a, successSelector: e.target.value }))} placeholder="#dashboard or [data-testid='dashboard']"/></div>
            <p className="auth-advanced-help">You only need to fill in custom selectors if automatic detection doesn't match your login form. Add at least one optional success check if your app's login page stays on the same URL.</p>
          </div>}
        </>}
        <div className="auth-footer"><p><b>Your credentials stay private.</b> Passwords are encrypted by the backend and never returned to the browser after saving. Use a dedicated test account with limited permissions.</p><button className="primary" type="submit" disabled={savingAuth}>{savingAuth ? "Saving…" : auth.enabled ? "Save login setup" : "Save settings"}</button></div>
      </form>
    </section>

    <div className="section-head standalone"><div><h2>Custom test flows</h2><p className="muted">Optional advanced testing for specific business journeys.</p></div><button className="primary" onClick={openBuilder}><Plus size={16}/> Create flow</button></div>
    {msg && <div className="notice">{msg}</div>}
    {flows.length ? flows.map(flow => <div className="flow-row" key={flow._id}><div className="flow-icon"><Play size={16}/></div><div className="flow-info"><b>{flow.name}</b><small>{flow.description || "No description added"}</small></div><span className="muted">{flow.steps?.length || 0} steps</span><button className="secondary" onClick={() => openEdit(flow)}>Edit</button><button className="secondary" onClick={() => run(flow._id)} disabled={Boolean(running)}><Play size={14}/> {running === flow._id ? "Queueing…" : "Run now"}</button></div>) : <div className="panel empty-state"><h3>No flows configured</h3><p>Create your first user journey, then run it against the live site.</p><button className="primary" onClick={openBuilder}><Plus size={16}/> Create flow</button></div>}

    {show && <div className="modal-backdrop"><form className="modal" onSubmit={create} style={{ maxWidth: 760, maxHeight: "90vh", overflowY: "auto" }}>
      <button type="button" className="modal-close" onClick={() => setShow(false)}>×</button><div className="eyebrow">VISUAL FLOW BUILDER</div><h2>{editingFlowId ? "Edit test flow" : "Create a test flow"}</h2>
      <label>Flow name</label><input required minLength={2} placeholder="Admin login and dashboard check" value={name} onChange={e => setName(e.target.value)}/>
      <label>Describe the journey (optional)</label><textarea rows="2" placeholder="Example: Sign in and verify the recruiter dashboard loads." value={description} onChange={e => setDescription(e.target.value)}/>
      <div className="section-head" style={{ marginTop: 18 }}><div><h3>Test steps</h3><p className="muted tiny">{authSaved && auth.enabled ? "Your saved authentication runs before these steps." : "Add the actions the browser should perform."}</p></div><button type="button" className="secondary" onClick={addStep}><ListPlus size={15}/> Add step</button></div>
      {!advanced && steps.map((step, i) => <div key={i} className="panel" style={{ padding: 12, margin: "10px 0", background: "var(--panel, #fff)" }}>
        <div className="section-head"><b>Step {i + 1}</b><button type="button" className="secondary" onClick={() => removeStep(i)} disabled={steps.length === 1}><Trash2 size={14}/> Remove</button></div>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(130px,0.7fr) minmax(180px,1.3fr)", gap: 10 }}>
          <div><label>Action</label><select style={field} value={step.action} onChange={e => updateStep(i, "action", e.target.value)}>{stepTypes.map(t => <option key={t} value={t}>{({visit:"Open page",click:"Click",type:"Enter text",select:"Choose option",wait:"Wait",assert_text:"Check page text",assert_url:"Check URL"})[t]}</option>)}</select></div>
          {step.action !== "visit" && <div><label>{step.action === "assert_url" ? "Expected URL pattern" : step.action === "wait" ? "CSS selector (optional)" : "CSS selector"}</label><input style={field} value={step.selector || ""} onChange={e => updateStep(i, "selector", e.target.value)} placeholder={step.action === "assert_url" ? "\/dashboard" : step.action === "wait" ? "#loading (optional)" : "#email or button[type=submit]"}/></div>}
          <div style={{ gridColumn: "1 / -1" }}><label>{step.action === "visit" ? "Page URL or path" : step.action === "click" ? "Value (not required)" : step.action === "wait" ? "Wait duration in milliseconds" : "Text / expected value"}</label><input style={field} value={step.value || ""} onChange={e => updateStep(i, "value", e.target.value)} placeholder={step.action === "visit" ? "/login" : step.action === "wait" ? "1000" : step.action === "click" ? "" : "Enter expected text or value"}/></div>
          <div style={{ gridColumn: "1 / -1" }}><label>Step note (optional)</label><input style={field} value={step.description || ""} onChange={e => updateStep(i, "description", e.target.value)} placeholder="What should this step verify?"/></div>
        </div>
      </div>)}
      {advanced && <textarea rows="12" value={stepsText} onChange={e => setStepsText(e.target.value)} spellCheck="false"/>}
      <button type="button" className="secondary full" onClick={() => { if (!advanced) setStepsText(JSON.stringify(steps, null, 2)); else { try { const parsed = JSON.parse(stepsText); if (!Array.isArray(parsed)) throw new Error(); setSteps(parsed); } catch { setMsg("Advanced steps must be a valid JSON array."); return; } } setAdvanced(v => !v); }}><Code2 size={15}/>{advanced ? "Switch to visual step builder" : "Advanced: edit JSON"}</button>
      <button type="button" className="secondary full" onClick={generate} disabled={!description.trim() || generating}>{generating ? "Generating…" : "Generate steps with AI"}</button>
      <p className="muted tiny">Supported actions: Open page, Click, Enter text, Choose option, Wait, Check page text and Check URL. Steps run in order.</p>
      <button className="primary full" disabled={creating}>{creating ? "Saving…" : editingFlowId ? "Save changes" : "Create flow"} <Plus size={16}/></button>
    </form></div>}
  </>;
}
