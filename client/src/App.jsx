import React,{useState} from "react";
import {Routes,Route,Navigate,Link,useLocation,useNavigate} from "react-router-dom";
import {GoogleOAuthProvider} from "@react-oauth/google";
import {Activity,Globe2,LayoutDashboard,Settings,LogOut,Menu,X,CreditCard,Search,ChevronDown,GitBranch,ShieldCheck,LifeBuoy} from "lucide-react";
import Dashboard from "./pages/Dashboard";
import Sites from "./pages/Sites";
import Runs from "./pages/Runs";
import Login from "./pages/Login";
import SiteDetail from "./pages/SiteDetail";
import SettingsPage from "./pages/Settings";
import Plans from "./pages/Plans";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import Register from "./pages/Register";

function Shell(){
 const [open,setOpen]=useState(false),[search,setSearch]=useState("");
 const loc=useLocation(),nav=useNavigate();
 const user=JSON.parse(localStorage.getItem("pdc_user")||"{}");
 const links=[
  {label:"Overview",path:"/",icon:LayoutDashboard,group:"WORKSPACE"},
  {label:"Projects",path:"/sites",icon:Globe2,group:"WORKSPACE"},
  {label:"Run history",path:"/runs",icon:Activity,group:"WORKSPACE"},
  {label:"Plans & billing",path:"/plans",icon:CreditCard,group:"ACCOUNT"},
  {label:"Settings",path:"/settings",icon:Settings,group:"ACCOUNT"}
 ];
 function logout(){
  localStorage.removeItem("pdc_token");localStorage.removeItem("pdc_user");
  nav("/login",{replace:true});
 }
 const activeLabel=links.find(x=>x.path===loc.pathname)?.label||"Project details";
 const filteredLinks=links.filter(x=>x.label.toLowerCase().includes(search.trim().toLowerCase()));
 return <div className="app-shell">
  <aside className={`sidebar ${open?"sidebar-open":""}`}>
   <Link className="brand" to="/">
    <span className="brand-mark"><Activity size={19}/></span>
    <span className="brand-name">flow<span>check</span></span>
    <span className="brand-beta">BETA</span>
   </Link>
   <button className="workspace-switch">
    <span className="workspace-avatar">{(user.name||"W").slice(0,1).toUpperCase()}</span>
    <span className="workspace-copy"><b>{user.name||"My workspace"}</b><small>{user.plan||"Free"} plan</small></span>
    <ChevronDown size={15}/>
   </button>
   <label className="sidebar-search"><Search size={16}/><input aria-label="Search workspace navigation" placeholder="Search workspace" value={search} onChange={e=>setSearch(e.target.value)}/><kbd>⌘ K</kbd></label>
   <nav className="side-nav">
    {["WORKSPACE","ACCOUNT"].map(group=><div className="nav-group" key={group}>
     <div className="nav-label">{group}</div>
     {filteredLinks.filter(x=>x.group===group).map(({label,path,icon:Icon})=><Link onClick={()=>setOpen(false)} className={`nav-item ${loc.pathname===path||(path==="/sites"&&loc.pathname.startsWith("/sites/"))?"active":""}`} to={path} key={path}><Icon size={17}/><span>{label}</span>{path==="/sites"&&<span className="nav-count">↗</span>}</Link>)}
    </div>)}
    {search && filteredLinks.length===0 && <p className="search-empty">No matching pages</p>}
   </nav>
   <div className="sidebar-bottom">
    <div className="sidebar-promo"><div className="promo-icon"><ShieldCheck size={17}/></div><b>Stay ahead of failures</b><p>Run a check after every production deployment.</p><Link to="/sites">Connect a project <span>↗</span></Link></div>
    <Link className="support-link" to="/settings"><LifeBuoy size={16}/> Help & support</Link>
    <div className="user-row">
     <span className="avatar fixed-avatar">S</span>
     <div className="user-meta"><b>Sahil Sarmalkar</b><small>sahilgaming667@gmail.com</small></div>
     <button className="icon-btn logout-btn" title="Log out" onClick={logout}><LogOut size={16}/></button>
    </div>
   </div>
  </aside>
  {open&&<button aria-label="Close menu" className="scrim" onClick={()=>setOpen(false)}/>}
  <main className="main">
   <header className="topbar">
    <button className="mobile-menu" aria-label="Open menu" onClick={()=>setOpen(!open)}>{open?<X size={20}/>:<Menu size={20}/>}</button>
    <div className="breadcrumb"><span>Workspace</span><i>/</i><b>{activeLabel}</b></div>
    <div className="top-actions"><span className="environment-pill"><i/> All systems operational</span><span className="top-avatar">{(user.name||"U").slice(0,1).toUpperCase()}</span></div>
   </header>
   <div className="page-wrap">
    <Routes>
     <Route path="/" element={<Dashboard/>}/>
     <Route path="/sites" element={<Sites/>}/>
     <Route path="/sites/:id" element={<SiteDetail/>}/>
     <Route path="/runs" element={<Runs/>}/>
     <Route path="/settings" element={<SettingsPage/>}/>
     <Route path="/plans" element={<Plans/>}/>
     <Route path="*" element={<Navigate to="/"/>}/>
    </Routes>
   </div>
  </main>
 </div>
}
export default function App(){
 const token=localStorage.getItem("pdc_token");
 return <GoogleOAuthProvider clientId={import.meta.env.VITE_GOOGLE_CLIENT_ID||"missing-google-client-id"}>
  <Routes>
   <Route path="/login" element={<Login/>}/>
   <Route path="/register" element={<Register/>}/>
   <Route path="/forgot-password" element={<ForgotPassword/>}/>
   <Route path="/reset-password" element={<ResetPassword/>}/>
   <Route path="/*" element={token?<Shell/>:<Navigate to="/login" replace/>}/>
  </Routes>
 </GoogleOAuthProvider>
}
