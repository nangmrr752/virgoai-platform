import { words } from "../text.mjs";
import { fmtDate, plural } from "./format.js";
import { FormCard, PageIntro, StatBar } from "./page.jsx";
import React,{useEffect,useState} from "react";
import {Building2,ReceiptText,Archive,RotateCcw,Copy} from "lucide-react";
import "./vendor.css";
const thisMonth=()=>new Date().toISOString().slice(0,7);
const SAMPLE={name:"Acme Cloud",service:"Managed Kubernetes",category:"Cloud",
 criticality:"critical",monthly_fee:1200,currency:"USD",sla_target_percent:99.9,
 renewal_date:new Date(Date.now()+60*86400000).toISOString().slice(0,10),
 owner:"platform-team",contact:"support@acme.example",data_sensitivity:"confidential",
 exit_plan:"",backup_provider:""};
export function Vendors({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),[form,setForm]=useState(SAMPLE),
  [period,setPeriod]=useState(thisMonth()),[outage,setOutage]=useState({});
 async function load(p=period){try{setData(await api(`operations/vendors?period=${p}`));}
  catch(e){warn(e.message);setData({vendors:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{setData(await api("operations/vendors",{...body,period}));say(msg);}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading vendors…</p>;
 const set=(k,v)=>setForm(f=>({...f,[k]:v}));
 const s=data.summary||{};
 const money=(c,n)=>`${c||"USD"} ${Number(n||0).toLocaleString(undefined,{minimumFractionDigits:2})}`;
 return <section className="stack vendor">
  <PageIntro note="Track · calculate · draft · never files claims">Register vendor contracts with SLA targets and monthly fees, log outages, and
   Virgo calculates monthly uptime, credit tiers (10/25/50% of fee) and a claim draft.
   Risk score weighs criticality, spend concentration, renewal horizon, exit-plan and
   owner gaps, data sensitivity and SLA breaches. Review contract terms before sending
   any claim — Virgo never contacts vendors itself.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="vendor-pill">{plural(s.total||0,"active vendor")}</span>
   <span className="vendor-pill">{money("USD",s.monthly_fee)}/mo fees</span>
   <span className={"vendor-pill "+(s.breaches?"vendor-breach":"vendor-ok")}>
    {plural(s.breaches||0,"SLA breach","SLA breaches")}</span>
   <span className={"vendor-pill"+(s.credits_due?" vendor-medium":"")}>{money("USD",s.credits_due)} credits due</span>
   <span className={"vendor-pill"+(s.high_risk?" vendor-high":"")}>{s.high_risk||0} high risk</span>
   <span className="vendor-pill">{plural(s.renewals_90d||0,"renewal")} in 90 days</span>
   <label className="right inline-field">Period <input type="month" value={period}
    onChange={e=>{setPeriod(e.target.value);load(e.target.value);}}/></label>
  </StatBar>
  <FormCard title="Register vendor contract" open={!(data.vendors||[]).length}>
   
   <div className="field-grid">
    <label>Vendor<input placeholder="Vendor name" value={form.name} onChange={e=>set("name",e.target.value)}/></label>
    <label>Service<input placeholder="Service bought" value={form.service}
     onChange={e=>set("service",e.target.value)}/></label>
    <label>Criticality<select value={form.criticality} onChange={e=>set("criticality",e.target.value)}>
     <option value="low">low</option><option value="medium">medium</option>
     <option value="high">high</option><option value="critical">critical</option></select></label>
    <label>Monthly fee<input type="number" min="0" value={form.monthly_fee}
     onChange={e=>set("monthly_fee",e.target.value)}/></label>
    <label>Currency<input value={form.currency} onChange={e=>set("currency",e.target.value)}/></label>
    <label>SLA % <input type="number" step="0.01" min="50" max="99.999" value={form.sla_target_percent}
     onChange={e=>set("sla_target_percent",e.target.value)}/></label>
    <label>Renewal <input type="date" value={form.renewal_date}
     onChange={e=>set("renewal_date",e.target.value)}/></label>
    <label>Internal owner<input placeholder="Internal owner" value={form.owner} onChange={e=>set("owner",e.target.value)}/></label>
    <label>Vendor contact<input placeholder="Vendor contact" value={form.contact}
     onChange={e=>set("contact",e.target.value)}/></label>
    <label>Data sensitivity<select value={form.data_sensitivity} onChange={e=>set("data_sensitivity",e.target.value)}>
     <option value="none">no data</option><option value="internal">internal data</option>
     <option value="confidential">confidential data</option>
     <option value="regulated">regulated data</option></select></label>
    <label>Backup provider<input placeholder="Backup provider (optional)" value={form.backup_provider}
     onChange={e=>set("backup_provider",e.target.value)}/></label>
   </div>
   <label>Exit plan<textarea placeholder="How would you leave this vendor? Data export, replacement, notice period…"
     value={form.exit_plan} onChange={e=>set("exit_plan",e.target.value)}/></label>
   <div className="row wrap">
    <button className="primary" disabled={busy} onClick={()=>act({action:"create",vendor:form},"Vendor registered.")}>
     <Building2 size={15}/> Register vendor</button>
    <button disabled={busy} onClick={()=>setForm(SAMPLE)}>Sample vendor</button>
   </div>
  </FormCard>
  {!(data.vendors||[]).length&&<article className="card empty-state">
   <strong>No vendors registered yet.</strong>
   <p>Start with your most critical provider — cloud, payments, DNS — and its contracted SLA.</p></article>}
  {(data.vendors||[]).map(v=>{const d=v.detail||{},c=v.credit||{},r=v.risk||{};
   const o=outage[v.id]||{};
   const setO=(k,val)=>setOutage({...outage,[v.id]:{...o,[k]:val}});
   return <article className="card stack vendor-card" key={v.id}>
    <div className="row wrap"><strong>{v.name}</strong><span>{d.service}</span>
     <span className="vendor-pill">{words(v.status)}</span>
     <span className={"vendor-pill vendor-"+r.level}>risk {r.score}/100 · {r.level}</span>
     <span className={"vendor-pill "+(c.breach?"vendor-breach":"vendor-ok")}>
      {c.period} uptime {c.uptime_percent}% / SLA {d.sla_target_percent}%
      {c.breach?` · credit ${c.credit_percent}% = ${money(d.currency,c.credit_amount)}`:" · met"}</span>
     <small className="right">{d.criticality} · {money(d.currency,d.monthly_fee)}/mo
      ({r.spend_share_percent}% of fees)
      {r.renewal_days!=null?` · renewal ${r.renewal_days<0?`${-r.renewal_days}d overdue`:`in ${r.renewal_days}d`}`:""}
      {d.owner?` · owner ${d.owner}`:""}</small></div>
    <small>Downtime {c.downtime_minutes}m of {c.allowed_minutes}m allowed in {c.period}.
     Risk: {(r.reasons||[]).join(" · ")}</small>
    {(v.outages||[]).length>0&&<small>Outages: {v.outages.slice(-5).map(x=>
     `${fmtDate(x.started_at)} (${x.minutes}m ${x.severity})`).join(" · ")}</small>}
    {v.status==="active"&&<details><summary>Log outage</summary><div className="field-grid">
     <label>Outage start <input type="datetime-local" value={o.started_at||""}
      onChange={e=>setO("started_at",e.target.value)}/></label>
     <label>End <input type="datetime-local" value={o.ended_at||""}
      onChange={e=>setO("ended_at",e.target.value)}/></label>
     <label>Severity<select value={o.severity||"major"} onChange={e=>setO("severity",e.target.value)}>
      <option value="minor">minor</option><option value="major">major</option>
      <option value="critical">critical</option></select></label>
     <label>Summary<input placeholder="Ticket or cause" value={o.summary||""}
      onChange={e=>setO("summary",e.target.value)}/></label>
    </div><div className="row">
     <button disabled={busy||!o.started_at||!o.ended_at} onClick={()=>act({action:"outage",id:v.id,
      outage:{started_at:new Date(o.started_at).toISOString(),
       ended_at:new Date(o.ended_at).toISOString(),severity:o.severity||"major",
       summary:o.summary||""}},"Outage logged — uptime and credit recalculated.")}>
      <ReceiptText size={15}/> Save outage</button>
    </div></details>}
    {v.claim&&<details><summary>SLA credit claim draft (review contract terms before sending)</summary>
     <pre className="vendor-claim">{v.claim}</pre>
     <button onClick={()=>navigator.clipboard?.writeText(v.claim)}>
      <Copy size={14}/> Copy claim draft</button></details>}
    <div className="row wrap">
     {v.status==="active"
      ?<button disabled={busy} onClick={()=>act({action:"archive",id:v.id},"Vendor archived (admin).")}>
        <Archive size={14}/> Archive</button>
      :<button disabled={busy} onClick={()=>act({action:"restore",id:v.id},"Vendor restored (admin).")}>
        <RotateCcw size={14}/> Restore</button>}
    </div>
   </article>;})}
 </section>;
}
