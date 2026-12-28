import { words } from "../text.mjs";
import { fmtDate, fmtStamp } from "./format.js";
import React,{useEffect,useMemo,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {BadgeCheck,Download,Play,PlugZap,RefreshCw,Search,ShieldCheck,
 Trash2} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";
import "./ai-defense.css";import "./vendor-validation.css";
function download(name,body){
 const blob=new Blob([body],{type:"text/markdown"});
 const a=document.createElement("a");a.href=URL.createObjectURL(blob);
 a.download=name;a.click();URL.revokeObjectURL(a.href);}
const proofClass=p=>p==="live-verified"?"an-ok":
 ["live-reachable","simulated","expired"].includes(p)?"an-warn":
 ["auth-failed","failed"].includes(p)?"an-bad":"";
export function VendorValidation({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false),
 [query,setQuery]=useState(""),[category,setCategory]=useState("all"),
 [form,setForm]=useState({vendor_key:"slack",name:"",endpoint:"",
  credential_ref:"",auth_type:"",scope_ref:"",revalidate_days:30});
 async function load(){try{setData(await api("operations/vendor-validation"));}
  catch(e){warn(e.message);setData({catalog:[],targets:[],runs:[],
   events:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/vendor-validation",body);
   if(r.targets)setData(r);
   if(r.evidence_markdown)download("vendor-validation-evidence.md",
    r.evidence_markdown);
   say(msg);return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 const targets=useMemo(()=>(data?.targets||[]).filter(t=>
  (category==="all"||t.category===category)&&
  (!query||`${t.name} ${t.label} ${t.vendor_key} ${t.proof}`
   .toLowerCase().includes(query.toLowerCase()))),[data,query,category]);
 if(!data)return <p>Loading vendor validation…</p>;
 const s=data.summary||{},admin=data.admin;
 const probe=(data.catalog||[]).find(c=>c.key===form.vendor_key);
 return <section className="stack alert-noise log-anomaly ai-defense vendor-validation">
  <PageIntro note="credential-ref · proof expiry">Read-only identity/health probes for Slack, Jira, ServiceNow,
   Splunk and cloud/network/security vendors. Credentials are named
   server environment references only — values are never stored or shown.
   <strong> live-verified</strong> means the real vendor endpoint answered
   2xx with the expected shape; simulated evidence never counts as live
   proof, and proof expires until revalidated.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="an-pill an-ok">{s.live_verified||0} live-verified</span>
   <span className="an-pill">{count(s.targets||0, "target(s)")}</span>
   <span className="an-pill">{s.categories||0} categories</span>
   <span className={"an-pill "+(s.due?"an-warn":"")}>{s.due||0} due</span>
   <span className="an-pill an-warn">{s.simulated||0} simulated</span>
   {(s.auth_failed||s.failed)>0&&<span className="an-pill an-bad">
    {(s.auth_failed||0)+(s.failed||0)} failed/auth</span>}
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   <button disabled={busy||!admin} onClick={()=>act({action:"sample"},
    "Sample targets created with simulated proof only — no vendor contacted.")}>
    <Play size={15}/> Sample targets</button>
   <button disabled={busy||!admin} onClick={()=>act({action:"revalidate_due"},
    "Due targets revalidated against their real endpoints.")}>
    <BadgeCheck size={15}/> Revalidate due</button>
   <button disabled={busy} onClick={()=>act({action:"export_evidence"},
    "Evidence pack downloaded.")}><Download size={14}/> Evidence</button>
  </StatBar>
  {!admin&&<small>Administrator required to add targets or run probes.
   You can inspect proof labels and evidence.</small>}
  <article className="card stack an-card">
   <strong><ShieldCheck size={15}/> Proof contract</strong>
   <div className="vendor-grid">
    <span>live-verified<strong>2xx + expected vendor shape</strong></span>
    <span>live-reachable<strong>2xx, shape not confirmed</strong></span>
    <span>auth-failed<strong>401 / 403 from vendor</strong></span>
    <span>simulated<strong>no endpoint contacted</strong></span>
    <span>expired<strong>proof older than revalidate window</strong></span>
    <span>Secrets<strong>env refs only, never stored</strong></span>
   </div>
  </article>
  <FormCard title="Add validation target" open={!(data.targets||[]).length}>
   
   <div className="row wrap vendor-form">
    <label>Vendor<select value={form.vendor_key} disabled={!admin}
     onChange={e=>setForm({...form,vendor_key:e.target.value,endpoint:"",
      auth_type:""})}>
     {(data.catalog||[]).map(c=><option key={c.key} value={c.key}>
      {c.label} · {c.category}</option>)}</select></label>
    <label>Name<input value={form.name} disabled={!admin}
     placeholder="Slack workspace prod"
     onChange={e=>setForm({...form,name:e.target.value})}/></label>
    <label>Endpoint<input value={form.endpoint} disabled={!admin}
     placeholder={probe?.default_endpoint||"https://…"}
     onChange={e=>setForm({...form,endpoint:e.target.value})}/></label>
    <label>Credential ref (env name)<input value={form.credential_ref}
     disabled={!admin} placeholder="VENDOR_CREDENTIAL_SLACK"
     onChange={e=>setForm({...form,credential_ref:e.target.value})}/></label>
    <label>Scope<input value={form.scope_ref} disabled={!admin}
     placeholder={probe?.scope_hint||"tenant"}
     onChange={e=>setForm({...form,scope_ref:e.target.value})}/></label>
    <label>Revalidate days<input type="number" min="1" max="365"
     value={form.revalidate_days} disabled={!admin}
     onChange={e=>setForm({...form,revalidate_days:e.target.value})}/></label>
    <button disabled={busy||!admin||!form.name} onClick={()=>act(
     {action:"create_target",...form},"Target saved. Run Validate for live proof.")}>
     Save target</button>
   </div>
   {probe&&<small>{probe.description} Probe: {probe.method} {probe.probe_path}
    {" "}· auth {probe.auth_type} · expects {probe.expect_keys.join(", ")||"2xx"}</small>}
  </FormCard>
  <div className="row wrap vendor-tools">
   <label className="vendor-search"><Search size={15}/>
    <input value={query} placeholder="Search targets…" aria-label="Search targets"
     onChange={e=>setQuery(e.target.value)}/></label>
   <select value={category} aria-label="Category filter" onChange={e=>setCategory(e.target.value)}>
    <option value="all">All categories</option>
    {["application","cloud","network","security","server","devops"]
     .map(c=><option key={c} value={c}>{c}</option>)}
   </select>
  </div>
  <div className="vendor-list">
   {targets.map(t=><article key={t.id} className="card stack an-card">
    <div className="row wrap"><strong>{t.label}</strong><span>{t.name}</span>
     <span className={"an-pill "+proofClass(t.proof)}>{words(t.proof)}</span>
     <span className="an-pill">{t.category}</span>
     {t.due&&<span className="an-pill an-warn">revalidation due</span>}
     {t.fixture&&<span className="an-pill an-warn">local fixture</span>}</div>
    <small>{t.endpoint} · credential {t.credential_ref||"none"}
     {" "}({t.credential_present?"set in server env":"not set"})
     {" "}· scope {t.scope_ref||"—"} · last http {t.last_status??"—"}
     {" "}· {t.last_latency_ms??"—"} ms · checked {t.last_checked_at?fmtDate(t.last_checked_at):"never"}
     {" "}· expires {t.proof_expires_at?fmtDate(t.proof_expires_at):"n/a"}</small>
    <div className="row wrap">
     <button disabled={busy||!admin} onClick={()=>act(
      {action:"validate",target_id:t.id},
      `Live probe finished for ${t.name}.`)}>
      <BadgeCheck size={14}/> Validate live</button>
     <button disabled={busy||!admin} onClick={()=>act(
      {action:"simulate",target_id:t.id},
      "Simulated evidence recorded — not live proof.")}>Simulate</button>
     <button disabled={busy||!admin} onClick={()=>act(
      {action:"delete_target",target_id:t.id},"Target deleted.")}>
      <Trash2 size={14}/> Delete</button>
    </div>
   </article>)}
   {!targets.length&&<p>No validation targets yet. Add one above or load
    sample targets (simulated proof only).</p>}
  </div>
  <article className="card stack an-card">
   <strong>Recent evidence runs</strong>
   {(data.runs||[]).slice(0,12).map(r=><small key={r.id}>
    {fmtStamp(r.checked_at)} · {r.vendor_key} · <span className={"an-pill "+
     proofClass(r.proof)}>{words(r.proof)}</span> http {r.http_status??"—"}
    {" "}· {r.latency_ms??"—"} ms · digest {String(r.evidence_digest).slice(0,12)}…
    {r.evidence?.note?` · ${r.evidence.note}`:""}
    {r.evidence?.reason?` · ${r.evidence.reason}`:""}</small>)}
   {!(data.runs||[]).length&&<small>No runs yet.</small>}
  </article>
 </section>;}
