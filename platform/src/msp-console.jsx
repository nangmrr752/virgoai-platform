import { words } from "../text.mjs";
import { fmtDate, fmtDay } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {Building2,FileText,Lock,Play,RefreshCw,ShieldCheck} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";import "./ai-defense.css";
import "./msp-console.css";
export function MspConsole({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false),
 [form,setForm]=useState({name:"",client_team:"",tier:"standard",
  sla_target:99.9,response_minutes:60,owner_email:"",scope:"report",
  days:30,reason:"Managed service operations and client reporting",
  create_workspace:false});
 async function load(){try{setData(await api("operations/msp"));}
  catch(e){warn(e.message);setData({tenants:[],grants:[],reports:[],
   summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/msp",body);
   if(r.tenants)setData(r);
   say(msg+(r.report?` Health ${r.report.metrics?.health?.score}/100.`:""));
   if(r.report?.body){
    const blob=new Blob([r.report.body],{type:"text/markdown"});
    const a=document.createElement("a");
    a.href=URL.createObjectURL(blob);
    a.download=`${r.report.title.replace(/[^a-z0-9]+/gi,"-")}.md`;
    a.click();URL.revokeObjectURL(a.href);}
   return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading MSP console…</p>;
 const s=data.summary||{};
 const tenantName=id=>(data.tenants||[]).find(t=>t.id===id)?.name||`#${id}`;
 return <section className="stack alert-noise log-anomaly ai-defense msp">
  <PageIntro note="multi-tenant">Link client workspaces as tenants and see cross-tenant health,
   incidents, findings, SLOs and connectors in one place. Tenant detail
   and client reports stay locked until delegated access is approved by
   a different administrator and unexpired — revoke or let it expire and
   the tenant locks again. Every query is scoped to your operator
   workspace; no tenant can see another tenant.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="an-pill">{count(s.tenants||0, "tenant(s)")}</span>
   <span className="an-pill an-ok">{s.active||0} unlocked</span>
   <span className={"an-pill "+(s.locked?"an-bad":"an-ok")}>
    {s.locked||0} locked</span>
   <span className="an-pill">{count(s.pending_grants||0, "pending grant(s)")}</span>
   <span className={"an-pill "+(s.at_risk?"an-bad":"an-ok")}>
    {s.at_risk||0} at risk</span>
   <span className="an-pill">{count(s.open_incidents||0, "open incident(s)")}</span>
   <span className="an-pill">{count(s.open_findings||0, "open finding(s)")}</span>
   <span className="an-pill">{count(s.reports||0, "report(s)")}</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   {data.admin&&<button disabled={busy}
    onClick={()=>act({action:"sample"},
     "Sample tenants registered (synthetic client workspaces).")}>
    <Play size={15}/> Sample tenants</button>}
  </StatBar>
  {data.admin&&<FormCard title="Link client workspace" open={!(data.tenants||[]).length}>
   
   <div className="row wrap msp-form">
    <label className="field"><span>Tenant name</span><input placeholder="Tenant name"
     value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
    <label className="field"><span>Client workspace</span><input placeholder="Client workspace"
     value={form.client_team} list="msp-workspaces"
     onChange={e=>setForm({...form,client_team:e.target.value})}/></label>
    <datalist id="msp-workspaces">
     {(data.workspaces||[]).map(w=><option key={w} value={w}/>)}
    </datalist>
    <label className="field"><span>Tier</span><select value={form.tier}
     onChange={e=>setForm({...form,tier:e.target.value})}>
     <option value="standard">Standard</option>
     <option value="premium">Premium</option>
     <option value="enterprise">Enterprise</option>
    </select></label>
    <label className="field"><span>Owner email</span><input placeholder="Owner email"
     value={form.owner_email}
     onChange={e=>setForm({...form,owner_email:e.target.value})}/></label>
    <label><input type="checkbox" checked={form.create_workspace}
     onChange={e=>setForm({...form,create_workspace:e.target.checked})}/>
     create workspace</label>
    <button disabled={busy||!form.name||!form.client_team}
     onClick={()=>act({action:"create_tenant",...form},
      "Tenant linked; delegated access pending approval.")}>
     Link tenant</button>
   </div>
   <small>Linking never unlocks data by itself: a different
    administrator must approve the delegated-access grant.</small>
  </FormCard>}
  {(data.tenants||[]).map(t=><article key={t.id}
   className={"card stack an-card ad-actor ai-"+
    (!t.unlocked?"high":t.metrics?.health?.band==="critical"?"critical":
     t.metrics?.health?.band==="at_risk"?"high":"low")}>
   <div className="row wrap">
    {t.unlocked?<ShieldCheck size={16}/>:<Lock size={16}/>}
    <strong>{t.name}</strong>
    <span className="an-pill">{t.tier}</span>
    <span className="an-pill">{words(t.status)}</span>
    <span className={"an-pill "+(t.unlocked?"an-ok":"an-bad")}>
     {t.unlocked?`health ${t.metrics?.health?.score}/100 · `+
      t.metrics?.health?.band:"locked · "+t.access}</span>
    <small>{t.client_team} · SLA {t.sla_target}% / {t.response_minutes}m
     {t.owner_email?" · "+t.owner_email:""}</small>
   </div>
   {t.unlocked&&t.metrics?<>
    <div className="row wrap">
     <span className="an-pill">incidents {t.metrics.incidents_open} open
      ({t.metrics.incidents_critical} critical, {t.metrics.incidents_high} high)</span>
     <span className="an-pill">findings {t.metrics.findings_open} open
      ({t.metrics.findings_critical} critical)</span>
     <span className="an-pill">SLOs {t.metrics.slo_total}
      ({t.metrics.slo_critical} critical, {t.metrics.slo_warning} warning)</span>
     <span className="an-pill">connectors {t.metrics.connectors_active}
      ({t.metrics.connectors_error} error, {t.metrics.connectors_stale} stale)</span>
     <span className="an-pill">response SLA {t.metrics.sla_attainment==null?
      "no data":t.metrics.sla_attainment+"%"}</span>
    </div>
    {t.metrics.health?.reasons?.length>0&&
     <small>Health deductions: {t.metrics.health.reasons.join(", ")}</small>}
   </>:<small>Delegated access is {t.access}. Metrics and reports are
    hidden until an approved, unexpired grant exists.</small>}
   <div className="row wrap">
    {data.admin&&<button disabled={busy}
     onClick={()=>act({action:"request_access",tenant_id:t.id,
      scope:"report",days:30,
      reason:"Managed service operations and client reporting"},
      "Delegated access requested; another administrator must approve.")}>
     Request report access</button>}
    <button disabled={busy||!t.unlocked}
     onClick={()=>act({action:"generate_report",tenant_id:t.id,
      period_days:30},"Client report generated and downloaded.")}>
     <FileText size={14}/> Client report (30d)</button>
    {data.admin&&t.status!=="archived"&&<button disabled={busy}
     onClick={()=>act({action:"set_tenant_status",tenant_id:t.id,
      status:"archived"},"Tenant archived.")}>Archive</button>}
   </div>
  </article>)}
  <h2>Delegated access grants</h2>
  {!(data.grants||[]).length&&<p className="card empty-state">Nothing here yet.</p>}
  {(data.grants||[]).slice(0,20).map(g=><article key={g.id}
   className="card stack an-card">
   <div className="row wrap"><strong>#{g.id} {tenantName(g.tenant_id)}</strong>
    <span className="an-pill">{g.scope}</span>
    <span className={"an-pill "+(g.status==="active"?"an-ok":
     g.status==="pending"?"":"an-bad")}>{words(g.status)}</span>
    <small>expires {fmtDay(g.expires_at)}</small>
   </div>
   <small>{g.reason}</small>
   {data.admin&&<div className="row wrap">
    {g.status==="pending"&&<>
     <button disabled={busy} onClick={()=>act({action:"decide_access",
      grant_id:g.id,approve:true},"Delegated access approved.")}>
      Approve</button>
     <button disabled={busy} onClick={()=>act({action:"decide_access",
      grant_id:g.id,approve:false},"Delegated access rejected.")}>
      Reject</button></>}
    {["pending","active"].includes(g.status)&&
     <button disabled={busy} onClick={()=>act({action:"revoke_access",
      grant_id:g.id,reason:"Revoked from MSP console"},
      "Delegated access revoked; tenant locks immediately.")}>
      Revoke</button>}
   </div>}
  </article>)}
  {(data.reports||[]).length>0&&<><h2>Client reports</h2>
   {(data.reports||[]).slice(0,10).map(r=><article key={r.id}
    className="card stack an-card">
    <div className="row wrap"><strong>{r.title}</strong>
     <small>{fmtDate(r.created_at)} · health
      {" "}{r.metrics?.health?.score}/100</small></div>
   </article>)}</>}
 </section>;}
