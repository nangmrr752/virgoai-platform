import { fmtDate, fmtDay, plural } from "./format.js";
import React,{useEffect,useState} from "react";
import {ShieldCheck,RefreshCw,Archive,RotateCcw,ClipboardCheck} from "lucide-react";
import "./certs.css";
const SAMPLE={domain:"example.com",port:443,owner:"platform-team",
 registrar:"",domain_expiry:new Date(Date.now()+200*86400000).toISOString().slice(0,10),
 auto_renew:true,warn_days:30};
export function Certs({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),[form,setForm]=useState(SAMPLE),[manual,setManual]=useState({});
 async function load(){try{setData(await api("operations/certs"));}
  catch(e){warn(e.message);setData({domains:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/certs",body);setData(r);
   say(msg+(r.incidents_created?` ${r.incidents_created} expiry incident raised.`:""));}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading certificates…</p>;
 const set=(k,v)=>setForm(f=>({...f,[k]:v})),s=data.summary||{},steps=s.steps||[];
 return <section className="stack certs">
  <div className="row wrap"><ShieldCheck/><h2>Certificate &amp; domain expiry watchdog</h2>
   <span className="cert-badge">Observe · warn · incident · never renews for you</span></div>
  <small>Register public domains and Virgo checks live TLS expiry (SSRF-safe: public
   addresses only, connection pinned to a validated IP) plus the domain-registration
   expiry you record. Warning at your threshold, urgent ≤14 days, critical ≤7 or expired —
   expiry raises a deduped incident. Virgo never renews certificates, DNS or registrar
   records; work the renewal checklist and verify from outside.</small>
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <article className="card row wrap cert-card">
   <span className="cert-pill">{plural(s.total||0,"domain")} watched</span>
   <span className={"cert-pill"+(s.ok?" cert-ok":"")}>{s.ok||0} healthy</span>
   <span className={"cert-pill"+(s.warning?" cert-warning":"")}>{s.warning||0} warning</span>
   <span className={"cert-pill"+(s.urgent?" cert-critical":"")}>{s.urgent||0} urgent / expired</span>
   <span className="cert-pill">{s.unknown||0} not checked</span>
   <button className="right" disabled={busy}
    onClick={()=>act({action:"check_all"},"Sweep complete.")}>
    <RefreshCw size={15}/> Check all now</button>
  </article>
  <article className="card stack cert-card">
   <strong>Register domain</strong>
   <div className="field-grid">
    <label>Domain<input placeholder="app.example.com" value={form.domain}
     onChange={e=>set("domain",e.target.value)}/></label>
    <label>Port <input type="number" min="1" max="65535" value={form.port}
     onChange={e=>set("port",e.target.value)}/></label>
    <label>Owner<input placeholder="Owner" value={form.owner} onChange={e=>set("owner",e.target.value)}/></label>
    <label>Registrar<input placeholder="Registrar (optional)" value={form.registrar}
     onChange={e=>set("registrar",e.target.value)}/></label>
    <label>Domain expiry <input type="date" value={form.domain_expiry}
     onChange={e=>set("domain_expiry",e.target.value)}/></label>
    <label>Warn days <input type="number" min="1" max="180" value={form.warn_days}
     onChange={e=>set("warn_days",e.target.value)}/></label>
    <label className="field-check"><input type="checkbox" checked={form.auto_renew}
     onChange={e=>set("auto_renew",e.target.checked)}/> Auto-renew on</label>
   </div>
   <div className="row wrap">
    <button className="primary" disabled={busy} onClick={()=>act({action:"create",domain_record:form},"Domain registered — run Check TLS.")}>
     <ShieldCheck size={15}/> Register domain</button>
    <button disabled={busy} onClick={()=>setForm(SAMPLE)}>Sample domain</button>
   </div>
  </article>
  {!(data.domains||[]).length&&<article className="card">
   <strong>No domains watched yet.</strong>
   <p>Start with your customer-facing domain — an expired certificate is a full outage.</p></article>}
  {(data.domains||[]).map(d=>{const det=d.detail||{},a=d.assessment||{},c=d.last_check||{};
   const done=(d.checklist||[]).filter(Boolean).length;
   return <article className="card stack cert-card" key={d.id}>
    <div className="row wrap"><strong>{d.domain}{det.port&&det.port!==443?":"+det.port:""}</strong>
     <span className="cert-pill">{d.status}</span>
     <span className={"cert-pill cert-"+a.level}>{a.level}</span>
     <span className={"cert-pill cert-"+(a.cert?.level||"unknown")}>
      cert {a.cert?.label}{c.valid_to?` · ${fmtDay(c.valid_to)}`:""}</span>
     <span className={"cert-pill cert-"+(a.domain?.level||"unknown")}>
      domain {a.domain?.label}{det.domain_expiry?` · ${fmtDay(det.domain_expiry)}`:""}</span>
     <small className="right">{det.owner?`owner ${det.owner} · `:""}
      {det.registrar?`${det.registrar} · `:""}auto-renew {det.auto_renew?"on":"off"}
      {" · "}warn {det.warn_days}d</small></div>
    {c.checked_at&&<small>Last check {fmtDate(c.checked_at)}
     {c.manual?" (manual record)":` · ${c.protocol||"TLS"} · ${c.ip||""}`}
     {c.issuer?` · issuer ${c.issuer}`:""}{c.subject?` · CN ${c.subject}`:""}
     {c.authorized===false?` · validation: ${c.auth_error||"not authorized"}`:""}
     {c.sans?` · SANs ${c.sans}`:""}</small>}
    {d.status==="active"&&<div className="row wrap">
     <button disabled={busy} onClick={()=>act({action:"check",id:d.id},"TLS check complete.")}>
      <RefreshCw size={15}/> Check TLS now</button>
     <label>Manual cert expiry <input type="date" value={manual[d.id]||""}
      onChange={e=>setManual({...manual,[d.id]:e.target.value})}/></label>
     <button disabled={busy||!manual[d.id]}
      onClick={()=>act({action:"record",id:d.id,valid_to:manual[d.id]},"Manual expiry recorded.")}>
      <ClipboardCheck size={15}/> Record</button>
    </div>}
    <details><summary>Renewal checklist ({done}/{steps.length})</summary>
     <div className="stack">{steps.map((step,i)=>
      <label key={i}><input type="checkbox" disabled={busy}
       checked={!!(d.checklist||[])[i]}
       onChange={()=>act({action:"checklist",id:d.id,step:i},"Checklist updated.")}/> {step}</label>)}
     </div></details>
    <div className="row wrap">
     {d.status==="active"
      ?<button disabled={busy} onClick={()=>act({action:"archive",id:d.id},"Domain archived (admin).")}>
        <Archive size={14}/> Archive</button>
      :<button disabled={busy} onClick={()=>act({action:"restore",id:d.id},"Domain restored (admin).")}>
        <RotateCcw size={14}/> Restore</button>}
    </div>
   </article>;})}
 </section>;
}
