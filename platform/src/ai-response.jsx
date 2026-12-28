import { many, words } from "../text.mjs";
import { fmtDate } from "./format.js";
import React,{useEffect,useState} from "react";
import { PageIntro, StatBar, count } from "./page.jsx";
import {ShieldAlert,Play,RefreshCw,Undo2,ScanSearch} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";import "./ai-defense.css";
import "./ai-response.css";
export function AiResponse({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false);
 async function load(){try{setData(await api("operations/ai-response"));}
  catch(e){warn(e.message);setData({playbooks:[],runs:[],summary:{},catalog:[]});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/ai-response",body);if(r.playbooks)setData(r);
   say(msg+(r.run_id?` Run #${r.run_id}: ${r.run_status}.`:"")+
    (r.scanned!==undefined?` ${many(r.scanned, "signal(s)")} matched.`:""));return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading AI response…</p>;
 const s=data.summary||{};
 return <section className="stack alert-noise log-anomaly ai-defense ai-response">
  <PageIntro note="defense vs AI agents">Graduated playbooks for AI detection, honeypot, prompt firewall,
   log anomaly and AI red-team signals. Only preapproved low-risk actions
   (notify, rate-limit, challenge) can auto-run, bounded by expiry and
   rollback. Block, isolate, revoke, WAF and token-disable actions need a
   different operator; external writes stay approved-not-executed.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="an-pill">{count(s.playbooks||0, "playbook(s)")}</span>
   <span className="an-pill an-ok">{s.active||0} active</span>
   <span className="an-pill">{count(s.runs||0, "run(s)")}</span>
   <span className={"an-pill "+(s.pending?"an-warn":"an-ok")}>{s.pending||0} pending approval</span>
   <span className="an-pill an-ok">{count(s.executed||0, "executed action(s)")}</span>
   <span className="an-pill">{s.approved_not_executed||0} approved-not-executed</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   {data.admin&&<button disabled={busy} onClick={()=>act({action:"sample"},"Sample playbook created.")}>
    <Play size={15}/> Sample playbook</button>}
  </StatBar>
  <article className="card stack an-card"><strong>Action ladder</strong>
   <div className="row wrap">{(data.catalog||[]).map(a=>
    <span key={a.id} className={"an-pill "+(a.auto?"an-ok":a.risk==="critical"?"an-bad":"an-warn")}>
     {a.label} · {a.risk}{a.auto?" · auto-ok":" · approval"}</span>)}</div>
   <small>Dry-run first. Auto actions expire automatically; rollback is recorded on the run timeline.</small>
  </article>
  {(data.playbooks||[]).map(p=><article key={p.id} className="card stack an-card">
   <div className="row wrap"><strong>{p.name}</strong>
    <span className="an-pill">{words(p.status)}</span>
    <span className="an-pill">score ≥ {p.min_score}</span>
    <span className={"an-pill "+(p.dry_run?"an-warn":"an-ok")}>{p.dry_run?"dry-run":"live low-risk auto"}</span>
    <span className="an-pill">TTL {p.ttl_minutes}m</span></div>
   <small>Owner {p.owner||"unassigned"} · sources {words((p.sources||[]).join(", "))}
    · actions {words((p.actions||[]).join(", "))} · auto {words((p.auto_actions||[]).join(", "))||"none"}</small>
   {data.admin&&<div className="row wrap">
    <button disabled={busy||p.status!=="active"} onClick={()=>act({action:"simulate",id:p.id,source:"manual",score:92},"Dry-run simulation done.")}>
     <Play size={15}/> Simulate attack</button>
    <button disabled={busy||p.status!=="active"} onClick={()=>act({action:"scan",id:p.id},"Signal scan done.")}>
     <ScanSearch size={15}/> Scan signals</button>
    {p.status==="active"?<button disabled={busy} onClick={()=>act({action:"pause",id:p.id},"Paused.")}>Pause</button>
     :<button disabled={busy} onClick={()=>act({action:"resume",id:p.id},"Resumed.")}>Resume</button>}
   </div>}
  </article>)}
  {(data.runs||[]).slice(0,20).map(r=><article key={r.id}
   className={"card stack an-card ad-actor ai-"+r.severity}>
   <div className="row wrap"><strong>Run #{r.id} · {r.detail?.title||r.source}</strong>
    <span className={"an-pill "+(r.severity==="critical"?"an-bad":"an-warn")}>{r.severity} {r.score}</span>
    <span className="an-pill">{r.source}</span><span className="an-pill">{words(r.status)}</span>
    <small>{fmtDate(r.created_at)}</small></div>
   <small>Actor {r.actor||"—"} · agent {r.agent_name||"—"} · expires {r.expires_at?fmtDate(r.expires_at):"—"}</small>
   <div className="row wrap">{(r.actions||[]).map(a=>
    <span key={a.id} className="an-pill">{a.action}: {a.status}</span>)}</div>
   {data.admin&&<div className="row wrap">
    {r.status==="pending_approval"&&<><button disabled={busy} onClick={()=>act({action:"approve",id:r.id},"Approved (external actions not executed).")}>Approve (other operator)</button>
     <button disabled={busy} onClick={()=>act({action:"reject",id:r.id},"Rejected.")}>Reject</button></>}
    {["executed","approved_not_executed","pending_approval"].includes(r.status)&&
     <button disabled={busy} onClick={()=>act({action:"rollback",id:r.id},"Rolled back.")}>
      <Undo2 size={15}/> Rollback</button>}
   </div>}
  </article>)}
  {!(data.playbooks||[]).length&&<p className="card empty-state">No playbooks yet. Create the sample to preview the ladder.</p>}
 </section>;
}
