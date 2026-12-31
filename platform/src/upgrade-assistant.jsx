import React,{useCallback,useEffect,useMemo,useState} from "react";
import { PageIntro, StatBar } from "./page.jsx";
import {Copy,Download,RefreshCw,ShieldAlert,ShieldCheck} from "lucide-react";
import "./ai-defense.css";import "./live-proof.css";
const pill=s=>s==="pass"?"an-ok":s==="block"?"an-bad":
 s==="warn"?"an-warn":"";
const FILTERS=[["all","All"],["block","Blocked"],["warn","Warnings"],
 ["manual","Manual checks"],["pass","Ready"]];
export function UpgradeAssistant({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[filter,setFilter]=useState("all"),
 [from,setFrom]=useState("0.12.0-alpha"),
 [to,setTo]=useState("0.13.0-alpha");
 const load=useCallback(()=>{
  warn("");say("");
  api(`operations/upgrade-assistant?from=${encodeURIComponent(from)}`+
   `&to=${encodeURIComponent(to)}`).then(setData)
   .catch(e=>{warn(e.message);setData({checks:[],summary:{},
    versions:[]});});},[from,to]);
 useEffect(load,[load]);
 const checks=useMemo(()=>(data?.checks||[]).filter(c=>
  filter==="all"||c.status===filter),[data,filter]);
 if(!data)return <p>Loading upgrade assistant…</p>;
 const s=data.summary||{},versions=data.versions||[];
 function download(){
  const blob=new Blob([data.report+"\n"],{type:"text/markdown"});
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);
  a.download="upgrade-assistant.md";a.click();
  URL.revokeObjectURL(a.href);}
 return <section className="stack alert-noise log-anomaly ai-defense live-proof">
  <PageIntro note="read only · nothing changed">Check this deployment
   against the breaking changes between two releases before you
   upgrade — startup secrets, platform admin, vendor approval,
   private-endpoint opt-in, webhook and executor transport. Secret
   values are never shown; settings Virgo cannot see (executor hosts,
   webhook senders) stay manual checks, never passes.</PageIntro>
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <div className="row wrap">
   <label>Current version <select value={from} aria-label="Current version"
    onChange={e=>setFrom(e.target.value)}>
    {versions.map(v=><option key={v} value={v}>{v}</option>)}</select></label>
   <label>Target version <select value={to} aria-label="Target version"
    onChange={e=>setTo(e.target.value)}>
    {versions.map(v=><option key={v} value={v}>{v}</option>)}</select></label>
   <button onClick={load}><RefreshCw size={15}/> Re-check</button>
   <button onClick={download} disabled={!data.report}>
    <Download size={15}/> Download report</button>
   <button disabled={!data.report}
    onClick={()=>navigator.clipboard?.writeText(data.report)
     .then(()=>say("Report copied."),
      ()=>warn("Copy failed — download the report instead."))}>
    <Copy size={15}/> Copy report</button>
  </div>
  <StatBar>
   <span className={"an-pill "+(s.ready?"an-ok":"an-bad")}>
    {s.ready?<ShieldCheck size={13}/>:<ShieldAlert size={13}/>}
    {s.ready?"No blockers":"Blocked — fix below first"}</span>
   <span className="an-pill an-ok">{s.pass||0} ready</span>
   <span className="an-pill an-warn">{s.warn||0} warnings</span>
   <span className={"an-pill "+(s.block?"an-bad":"")}>
    {s.block||0} blocked</span>
   <span className="an-pill">{s.manual||0} manual checks</span>
  </StatBar>
  <div className="row wrap live-proof-filters" role="group"
   aria-label="Check status filter">
   {FILTERS.map(([key,label])=><button key={key}
    aria-pressed={filter===key}
    className={filter===key?"primary":""}
    onClick={()=>setFilter(key)}>{label}</button>)}
  </div>
  {!checks.length&&<p className="card empty-state">
   No checks match this filter.</p>}
  <div className="live-proof-list">
   {checks.map(c=><article key={c.key} className="card stack">
    <div className="row wrap">
     <strong>{c.title}</strong>
     <span className={"an-pill "+pill(c.status)}>{c.status_label}</span>
     <span className="an-pill">since {c.since}</span>
    </div>
    <p>{c.detail}</p>
    <small>Next: {c.action} · <a href={c.href}>Open</a></small>
   </article>)}
  </div>
  <small>A green report is not a guarantee: back up first, migrations
   are forward-only, and manual checks still need a human on the
   executor hosts and webhook senders.</small>
 </section>;
}
