import React,{useCallback,useEffect,useState} from "react";
import {useSearchParams} from "react-router-dom";
import {Activity,RefreshCw,ChevronDown,ChevronUp,AlertTriangle,CheckCircle2,Clock,Image as ImageIcon} from "lucide-react";
import api from "../services/api";
import { connectLive } from "../services/live";

function RunDetails({run}){
 const steps=Array.isArray(run.steps)?run.steps:[];
 const failed=steps.find(s=>s.status==="failed")||run.failedStep;
 return <div style={{margin:"10px 0 18px 48px",padding:16,border:"1px solid #e6e9ee",borderRadius:12,background:"#fafbfc"}}>
  <div style={{display:"flex",gap:12,flexWrap:"wrap",marginBottom:12}}>
   <span><b>{steps.filter(s=>s.status==="passed").length}</b> passed</span>
   <span style={{color:"#c0392b"}}><b>{steps.filter(s=>s.status==="failed").length}</b> failed</span>
   <span><b>{steps.filter(s=>s.status==="skipped").length}</b> skipped</span>
   {run.durationMs!=null&&<span><Clock size={13} style={{display:"inline",verticalAlign:"-2px"}}/> {(run.durationMs/1000).toFixed(1)}s</span>}
  </div>
  {run.summary&&<p style={{margin:"0 0 12px",fontWeight:600}}>{run.summary}</p>}
  {failed&&<div style={{padding:12,border:"1px solid #f1c7c4",background:"#fff5f4",borderRadius:9,marginBottom:14}}>
   <div style={{display:"flex",alignItems:"center",gap:7,color:"#b42318",fontWeight:700,marginBottom:6}}><AlertTriangle size={16}/> Failure details · Step {(failed.index??0)+1}</div>
   <div style={{fontSize:13,lineHeight:1.6}}><b>Action:</b> {failed.action||"Unknown"}<br/>{failed.selector&&<><b>Selector:</b> <code>{failed.selector}</code><br/></>} {failed.value&&<><b>Expected value:</b> {failed.value}<br/></>}<b>Error:</b> {failed.message||run.errorLog||"Execution failed; no detailed message was returned."}</div>
  </div>}
  {run.errorLog&&!failed&&<div style={{padding:12,background:"#fff5f4",borderRadius:9,marginBottom:12,color:"#9f241c",fontSize:13}}><b>Error:</b> {run.errorLog}</div>}
  <div style={{display:"grid",gap:8}}>{steps.map((s,i)=><div key={i} style={{display:"flex",gap:10,alignItems:"flex-start",padding:"9px 10px",background:"white",border:"1px solid #eceef1",borderRadius:8}}>
   {s.status==="passed"?<CheckCircle2 size={16} color="#16834a"/>:s.status==="failed"?<AlertTriangle size={16} color="#c0392b"/>:<Clock size={16} color="#89919b"/>}
   <div style={{minWidth:0,flex:1,fontSize:12}}><b>Step {i+1} · {s.action||"Action"}</b><div style={{color:"#69727e",overflowWrap:"anywhere"}}>{s.message||s.description||"No step message"}</div>{s.selector&&<code>{s.selector}</code>}</div>
   <span className={`status ${s.status||"unknown"}`}>{s.status||"unknown"}</span>
   {s.screenshotBase64&&<a href={`data:image/jpeg;base64,${s.screenshotBase64}`} target="_blank" rel="noreferrer" title="Open failure screenshot"><ImageIcon size={16}/></a>}
  </div>)}</div>
  {run.consoleErrors?.length>0&&<details style={{marginTop:12}}><summary style={{cursor:"pointer",fontSize:12,fontWeight:700}}>Browser console errors ({run.consoleErrors.length})</summary><pre style={{whiteSpace:"pre-wrap",fontSize:11,background:"#171b22",color:"#f1f3f5",padding:12,borderRadius:8,overflowX:"auto"}}>{run.consoleErrors.join("\n")}</pre></details>}
  {run.scanType==="auto"&&<div style={{marginTop:16}}><h3 style={{marginBottom:8}}>Discovered pages ({run.pages?.length||0})</h3>{(run.pages||[]).map((p,i)=><div key={i} style={{border:"1px solid #e7eaf0",borderRadius:9,padding:12,marginBottom:9,background:"white"}}><div style={{display:"flex",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}><b style={{fontSize:12,overflowWrap:"anywhere"}}>{p.title||p.url}</b><span className={`status ${p.status}`}>{p.status}</span></div><small style={{color:"#667085",overflowWrap:"anywhere"}}>{p.url} · HTTP {p.httpStatus??"—"}</small>{p.headings?.length>0&&<p style={{fontSize:12,margin:"7px 0"}}>Headings: {p.headings.join(" · ")}</p>}<p style={{fontSize:12,color:"#667085",margin:"5px 0"}}>{p.links?.length||0} links · {p.buttons?.length||0} buttons · {p.forms?.length||0} forms · {p.brokenLinks?.length||0} broken links</p>{p.issues?.map((issue,j)=><div key={j} style={{fontSize:12,color:"#b42318",marginTop:4}}>• {issue}</div>)}{p.screenshotBase64&&<a href={`data:image/jpeg;base64,${p.screenshotBase64}`} target="_blank" rel="noreferrer" style={{fontSize:12}}>Open page screenshot</a>}</div>)}</div>}
  {run.spaViews?.length>0&&<div style={{marginTop:16}}><h3 style={{marginBottom:8}}>Discovered in-app views ({run.spaViews.length})</h3>{run.spaViews.map((v,i)=><div key={i} style={{border:"1px solid #e7eaf0",borderRadius:9,padding:12,marginBottom:8,background:"white"}}><b style={{fontSize:12}}>{v.label||"Application view"}</b>{v.headings?.length>0&&<p style={{fontSize:12,margin:"6px 0"}}>{v.headings.join(" · ")}</p>}<small style={{color:"#667085"}}>{v.url}</small></div>)}</div>}
  {run.networkErrors?.length>0&&<details style={{marginTop:12}}><summary style={{cursor:"pointer",fontSize:12,fontWeight:700}}>Network issues and warnings ({run.networkErrors.length})</summary><pre style={{whiteSpace:"pre-wrap",fontSize:11,background:"#171b22",color:"#f1f3f5",padding:12,borderRadius:8,overflowX:"auto"}}>{JSON.stringify(run.networkErrors,null,2)}</pre></details>}
  {run.finalUrl&&<p style={{fontSize:11,color:"#69727e",marginTop:12,overflowWrap:"anywhere"}}>Final URL: {run.finalUrl}</p>}
 </div>
}
export default function Runs(){
 const [searchParams]=useSearchParams();
 const [runs,setRuns]=useState([]),[queue,setQueue]=useState(null),[queueError,setQueueError]=useState(""),[loading,setLoading]=useState(false),[expanded,setExpanded]=useState({});
 const load=useCallback(async()=>{setLoading(true);try{const [a,b]=await Promise.all([api.get("/runs"),api.get("/queue/status")]);setRuns(a.data);setQueue(b.data);setQueueError("")}catch(e){setQueueError(e.response?.data?.message||"Could not refresh run diagnostics")}finally{setLoading(false)}},[]);
 useEffect(()=>{load();const disconnect=connectLive(run=>setRuns(old=>[run,...old.filter(x=>x._id!==run._id)].sort((a,b)=>new Date(b.startedAt)-new Date(a.startedAt))));return disconnect},[load]);
 useEffect(()=>{const id=searchParams.get("runId");if(id)setExpanded(v=>({...v,[id]:true}))},[searchParams]);
 return <><div className="page-heading"><div><div className="eyebrow">OBSERVABILITY</div><h1>Run history</h1><p className="muted">Inspect execution results, failed steps, errors and screenshots.</p></div><button className="secondary" onClick={load} disabled={loading}><RefreshCw size={15}/> {loading?"Refreshing…":"Refresh"}</button></div>
 <div className="panel" style={{marginBottom:16}}><div className="section-head"><div><h2>Queue monitor</h2><p className="muted">Queue diagnostics · live execution events</p></div><span className={`status ${queueError?"failed":queue?"passed":"unknown"}`}>{queueError?"Unavailable":queue?"Connected":"Loading"}</span></div>{queueError?<p className="muted">{queueError}</p>:queue?<div className="stats-grid">{["waiting","active","completed","failed","delayed"].map(k=><div className="stat-card" key={k}><small>{k}</small><strong>{queue.counts?.[k]??0}</strong></div>)}</div>:<p className="muted">Loading queue status…</p>}</div>
 <div className="panel"><div className="section-head"><div><h2>All executions</h2><p className="muted">Select any run to inspect its step-by-step result.</p></div></div>{runs.length?runs.map(run=><div key={run._id} style={{borderBottom:"1px solid #edf0f3"}}><button onClick={()=>setExpanded(v=>({...v,[run._id]:!v[run._id]}))} style={{display:"flex",alignItems:"center",gap:12,width:"100%",padding:"14px 0",border:0,background:"transparent",textAlign:"left",cursor:"pointer",color:"inherit"}}><span className={`activity-icon ${run.status}`}><Activity size={16}/></span><span style={{flex:1,minWidth:0}}><b style={{display:"block"}}>{run.flowName||"Flow run"} {run.scanType==="auto"?"· Automatic scan":""}</b><small style={{display:"block",color:"#68727e"}}>{run.summary||run.trigger} · {new Date(run.startedAt).toLocaleString()}</small></span><span className={`status ${run.status}`}>{run.status}</span>{expanded[run._id]?<ChevronUp size={17}/>:<ChevronDown size={17}/>}</button>{expanded[run._id]&&<RunDetails run={run}/>}</div>):<div className="empty-state"><Activity size={28}/><h3>No executions yet</h3><p>Run a flow manually or connect a deployment webhook.</p></div>}</div></>;
}
