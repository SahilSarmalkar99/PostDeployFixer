import React, { useCallback, useEffect, useState } from "react";
import { Plus, Globe2, ExternalLink, Github, ShieldCheck, Unplug, CheckCircle2 } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import api from "../services/api";

export default function Sites() {
  const [sites, setSites] = useState([]);
  const [show, setShow] = useState(false);
  const [form, setForm] = useState({ name: "", baseUrl: "", deployPlatform: "manual" });
  const [err, setErr] = useState("");
  const [github, setGithub] = useState({ connected: false, account: null });
  const [githubBusy, setGithubBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const location = useLocation();
  const navigate = useNavigate();

  const load = useCallback(async () => {
    const [sitesResponse, githubResponse] = await Promise.all([
      api.get("/sites"),
      api.get("/integrations/github/status").catch(() => ({ data: { connected: false } })),
    ]);
    setSites(sitesResponse.data);
    setGithub(githubResponse.data);
  }, []);

  useEffect(() => {
    load().catch(() => {});
    const params = new URLSearchParams(location.search);
    if (params.get("github") === "connected") {
      setNotice("GitHub connected. Open a website and choose its repository to enable automatic scans.");
      navigate("/sites", { replace: true });
    } else if (params.get("github") === "error") {
      setNotice(params.get("reason") || "GitHub connection failed. Please try again.");
      navigate("/sites", { replace: true });
    }
  }, [load, location.search, navigate]);

  async function connectGithub() {
    setGithubBusy(true);
    setErr("");
    try {
      const { data } = await api.get("/integrations/github/connect");
      window.location.assign(data.url);
    } catch (error) {
      setErr(error.response?.data?.message || "Could not connect GitHub.");
      setGithubBusy(false);
    }
  }

  async function disconnectGithub() {
    if (!window.confirm("Stop monitoring GitHub repositories in this FlowCheck workspace? The GitHub App will remain installed on GitHub until you uninstall it there.")) return;
    setGithubBusy(true);
    try {
      await api.delete("/integrations/github");
      setGithub({ connected: false, account: null });
      setNotice("GitHub account disconnected.");
      await load();
    } catch (error) {
      setErr(error.response?.data?.message || "Could not disconnect GitHub.");
    } finally {
      setGithubBusy(false);
    }
  }

  async function add(event) {
    event.preventDefault();
    setErr("");
    try {
      await api.post("/sites", form);
      setShow(false);
      setForm({ name: "", baseUrl: "", deployPlatform: "manual" });
      await load();
    } catch (error) {
      setErr(error.response?.data?.message || "Could not add site");
    }
  }

  return <>
    <div className="page-heading">
      <div><div className="eyebrow">MONITORING</div><h1>Sites & flows</h1><p className="muted">Connect your live websites and monitor every release.</p></div>
      <button className="primary" onClick={() => setShow(true)}><Plus size={17}/> Add website</button>
    </div>

    <section className="panel" style={{ marginBottom: 20 }}>
      <div className="section-head" style={{ alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div className="site-icon"><Github size={21}/></div>
          <div><h2 style={{ margin: 0 }}>GitHub connection</h2><p className="muted" style={{ margin: "4px 0 0" }}>Install the FlowCheck GitHub App once and choose which repositories it can access.</p></div>
        </div>
        {github.connected
          ? <span className="status passed"><i/> Connected</span>
          : <span className="status unknown"><i/> Not connected</span>}
      </div>
      {github.connected ? <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginTop: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {github.account?.avatarUrl && <img src={github.account.avatarUrl} alt="" width="34" height="34" style={{ borderRadius: "50%" }}/>}
          <div><b>@{github.account?.login}</b><div className="muted tiny">GitHub App installation · managed by FlowCheck</div></div>
        </div>
        <button className="secondary" onClick={disconnectGithub} disabled={githubBusy}><Unplug size={15}/> Disconnect</button>
      </div> : <div style={{ marginTop: 16 }}>
        <button className="primary" onClick={connectGithub} disabled={githubBusy}><Github size={16}/> {githubBusy ? "Connecting…" : "Connect GitHub"}</button>
        <p className="muted tiny" style={{ marginTop: 9 }}>You'll install FlowCheck on GitHub and choose the repositories to share. No personal access tokens, webhook URLs or repository secrets.</p>
      </div>}
    </section>

    {notice && <div className="notice"><CheckCircle2 size={16}/> {notice}</div>}
    {err && <div className="notice error-text">{err}</div>}

    {sites.length ? <div className="sites-grid">{sites.map(site => <Link className="site-card" to={`/sites/${site._id}`} key={site._id}>
      <div className="site-card-top"><div className="site-icon"><Globe2/></div><span className={`status ${site.status || "unknown"}`}><i/>{site.status || "unknown"}</span></div>
      <h3>{site.name}</h3><p>{site.baseUrl}</p>
      <div className="site-card-foot"><span>{site.githubRepoFullName ? `GitHub · ${site.githubRepoFullName}` : "Connect a repository"}</span><ExternalLink size={15}/></div>
    </Link>)}</div> : <div className="panel empty-state">
      <div className="empty-icon"><Globe2/></div><h3>No websites connected</h3><p>Add your live website, then connect its GitHub repository to enable automatic deployment checks.</p>
      <button className="primary" onClick={() => setShow(true)}><Plus size={16}/> Add your first website</button>
    </div>}

    {show && <div className="modal-backdrop"><form className="modal" onSubmit={add}>
      <button type="button" className="modal-close" onClick={() => setShow(false)}>×</button>
      <div className="eyebrow">NEW MONITORED WEBSITE</div><h2>Add a website</h2><p className="muted">Enter the public URL FlowCheck should test after each deployment.</p>
      <label>Website name</label><input required placeholder="My production website" value={form.name} onChange={event => setForm({ ...form, name: event.target.value })}/>
      <label>Live website URL</label><input required type="url" placeholder="https://example.com" value={form.baseUrl} onChange={event => setForm({ ...form, baseUrl: event.target.value })}/>
      {err && <p className="error-text">{err}</p>}
      <button className="primary full">Add website <Plus size={16}/></button>
    </form></div>}
  </>;
}
