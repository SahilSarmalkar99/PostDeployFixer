import React,{useState} from "react";
import {Activity,ArrowRight,Mail} from "lucide-react";
import {GoogleLogin} from "@react-oauth/google";
import api from "../services/api";
import {Link,useNavigate} from "react-router-dom";
export default function Login(){
 const [email,setEmail]=useState(""),[password,setPassword]=useState(""),[busy,setBusy]=useState(false),[err,setErr]=useState("");
 const nav=useNavigate();
 async function accept(data){localStorage.setItem("pdc_token",data.token);localStorage.setItem("pdc_user",JSON.stringify(data.user));nav("/");}
 async function submit(e){e.preventDefault();setBusy(true);setErr("");try{const {data}=await api.post("/auth/login",{email,password});await accept(data)}catch(e){setErr(e.response?.data?.message||"Unable to sign in.")}finally{setBusy(false)}}
 async function google(response){setErr("");try{const {data}=await api.post("/auth/google",{credential:response.credential});await accept(data)}catch(e){setErr(e.response?.data?.message||"Google sign-in failed.")}}
 return <div className="login-page"><div className="login-glow"/><div className="login-card"><div className="brand login-brand"><div className="brand-mark"><Activity size={20}/></div><span>flow<span className="brand-light">check</span></span></div><div className="eyebrow">POST-DEPLOY CONFIDENCE</div><h1>Know your product<br/><em>actually works.</em></h1><p className="muted">Sign in to monitor real user journeys across every deployment.</p>
 <div className="google-login"><GoogleLogin onSuccess={google} onError={()=>setErr("Google sign-in was cancelled or failed.")} text="continue_with" shape="rectangular" width="100%"/></div>
 <div className="or-divider"><span>or continue with email</span></div>
 <form onSubmit={submit}><label>Email address</label><input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@company.com" required/><label>Password</label><input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Your password" required/><div className="forgot-row"><Link to="/forgot-password">Forgot password?</Link></div><button className="primary full" disabled={busy}>{busy?"Signing in":"Continue to workspace"}<ArrowRight size={17}/></button>{err&&<p className="error-text">{err}</p>}</form><p className="login-foot">New to FlowCheck? <Link to="/register">Create an account</Link></p></div></div>
}
