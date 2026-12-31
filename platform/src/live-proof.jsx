import React,{useEffect,useMemo,useState} from "react";
import { PageIntro, StatBar } from "./page.jsx";
import { fmtStamp } from "./format.js";
import {BadgeCheck,Copy,Download,FlaskConical,ShieldAlert} from "lucide-react";
import "./ai-defense.css";import "./live-proof.css";
const pill=c=>c==="live_verified"?"an-ok":
 ["live_reachable","attested"].includes(c)?"an-warn":
 c==="attention"?"an-bad":"";
const FILTERS=[["all","All"],["live_verified","Live-verified"],
 ["live_reachable","Live-reachable"],["attested","Attested"],
 ["simulated","Simulated / fixture"],["unvalidated","Unvalidated"],
 ["attention","Needs attention"]];
export function LiveProof({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[filter,setFilter]=useState("all"),
 [query,setQuery]=useState("");
 useEffect(()=>{api("operations/live-proof").then(setData)
  .catch(e=>{warn(e.message);setData({items:[],summary:{}});});},[]);
 const items=useMemo(()=>(data?.items||[]).filter(i=>
  (filter==="all"||i.class===filter)&&
  (!query||`${i.source} ${i.name} ${i.detail}`.toLowerCase()
   .includes(query.toLowerCase()))),[data,filter,query]);
 if(!data)return <p>Loading live-proof center…</p>;
 const s=data.summary||{};
 function download(){
  const blob=new Blob([data.report+"\n"],{type:"text/markdown"});
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);
  a.download="live-proof-center.md";a.click();
  URL.revokeObjectURL(a.href);}
 return <section className="stack alert-noise log-anomaly ai-defense live-proof">
  <PageIntro note="read only · nothing probed">One honest picture of
   what is actually proven live in this workspace — vendor probes,
   connectors, LAN relay, computer agents, executor provenance, uptime
   and restore drills. Simulated and fixture evidence is labelled as
   such and never counts as live proof. This page probes nothing and
   sends no credential.</PageIntro>
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="an-pill an-ok">{s.live_pct||0}% live</span>
   <span className="an-pill">{s.live_verified||0} live-verified</span>
   <span className="an-pill">{s.live_reachable||0} live-reachable</span>
   <span className="an-pill an-warn">{s.simulated||0} simulated</span>
   <span className={"an-pill "+(s.attention?"an-bad":"")}>
    {s.attention||0} needs attention</span>
   <span className="an-pill">{s.total||0} tracked</span>
  </StatBar>
  <div className="row wrap">
   <span className="an-pill"><BadgeCheck size={13}/> {s.attested||0} attested manifest(s) — not running bits</span>
   <span className="an-pill"><FlaskConical size={13}/> {s.unvalidated||0} unvalidated</span>
   {!!s.stale_live&&<span className="an-pill an-warn">
    <ShieldAlert size={13}/> {s.stale_live} live but stale (&gt;30 days)</span>}
   <button onClick={download}><Download size={15}/> Download report</button>
   <button onClick={()=>navigator.clipboard?.writeText(data.report)
    .then(()=>say("Report copied."),
     ()=>warn("Copy failed — download the report instead."))}>
    <Copy size={15}/> Copy report</button>
  </div>
  <div className="row wrap live-proof-filters" role="group"
   aria-label="Proof class filter">
   {FILTERS.map(([key,label])=><button key={key}
    aria-pressed={filter===key}
    className={filter===key?"primary":""}
    onClick={()=>setFilter(key)}>{label}</button>)}
   <label>Search <input value={query} aria-label="Search proof items"
    onChange={e=>setQuery(e.target.value)}/></label>
  </div>
  {!items.length&&<p className="card empty-state">
   {s.total?"No proof items match this filter.":
    "Nothing tracked yet. Validate a vendor, sync a connector or run a restore drill and its proof will appear here."}
  </p>}
  <div className="live-proof-list">
   {items.map((i,n)=><article key={n} className="card stack">
    <div className="row wrap">
     <strong>{i.name}</strong>
     <span className={"an-pill "+pill(i.class)}>{i.class_label}</span>
     <span className="an-pill">{i.source}</span>
     <span className="an-pill">{i.freshness}</span>
    </div>
    <p>{i.detail}</p>
    <small>{i.evidence_at?`Evidence ${fmtStamp(i.evidence_at)}`:
     "No evidence recorded"} · Next: {i.next_action} ·{" "}
     <a href={i.href}>Open</a></small>
   </article>)}
  </div>
  <small>Live-verified proves the fixed read or drill named above at
   that moment only — not full connector coverage, write access, or a
   live vendor tenant beyond that probe.</small>
 </section>;
}
