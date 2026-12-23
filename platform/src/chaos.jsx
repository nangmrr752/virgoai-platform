import { fmtDate, plural } from "./format.js";
import React,{useEffect,useState} from "react";
import {Flame,ShieldCheck,CalendarClock,Play,OctagonX,CheckCircle2} from "lucide-react";
import "./chaos.css";
const SAMPLE={kind:"pod-kill",service:"api",environment:"staging",blast_percent:25,
 duration_minutes:30,owner:"on-call",
 hypothesis:"Killing one api replica causes no user-visible errors; traffic shifts and the replacement is ready within 2 minutes.",
 fault:"Delete one api pod with kubectl/Chaos Mesh (external tooling).",
 abort_criteria:"Abort immediately if error rate exceeds 2% for 2 minutes or p95 latency doubles.",
 rollback:"Stop the experiment; deployment recreates the pod automatically. Verify replicas healthy."};
export function Chaos({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),[form,setForm]=useState(SAMPLE),
  [evidence,setEvidence]=useState({}),[held,setHeld]=useState({}),
  [reason,setReason]=useState({}),[when,setWhen]=useState({});
 async function load(){try{setData(await api("operations/chaos"));}
  catch(e){warn(e.message);setData({experiments:[],templates:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/chaos",body);setData(r);
   say(msg+(r.result?` Resilience ${r.result.score}/100 (${r.result.verdict}).`:""));}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading chaos game days…</p>;
 const set=(k,v)=>setForm(f=>({...f,[k]:v}));
 const pick=kind=>{const t=(data.templates||[]).find(x=>x.kind===kind);
  if(t)setForm(f=>({...f,kind,hypothesis:t.hypothesis,fault:t.fault,blast_percent:t.blast}));};
 const s=data.summary||{};
 return <section className="stack chaos">
  <div className="row wrap"><Flame/><h2>Chaos game days</h2>
   <span className="chaos-badge">Plan · approve · score · never injects faults</span></div>
  <small>Design experiments with a hypothesis, bounded blast radius, guardrails and abort
   criteria. An administrator approves before scheduling; faults are run by your team with
   your own tooling (Chaos Mesh, Litmus, FIS, tabletop) — Virgo never injects anything.
   Paste observation evidence afterwards for a resilience score.</small>
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <article className="card row wrap chaos-card">
   <span className="chaos-pill">{plural(s.total||0,"experiment")}</span>
   <span className={"chaos-pill"+(s.scheduled?" chaos-caution":"")}>{s.scheduled||0} approved/scheduled</span>
   <span className={"chaos-pill"+(s.completed?" chaos-ok":"")}>{s.completed||0} completed</span>
   <small className="right">{s.avg_score!=null?`Average resilience ${s.avg_score}/100`:"No scored game day yet"}</small>
  </article>
  <article className="card stack chaos-card">
   <strong>New experiment plan</strong>
   <div className="field-grid">
    <label>Template<select value={form.kind} onChange={e=>pick(e.target.value)}>
     {(data.templates||[]).map(t=><option key={t.kind} value={t.kind}>{t.title}</option>)}
    </select></label>
    <label>Target service<input placeholder="Target service" value={form.service}
     onChange={e=>set("service",e.target.value)}/></label>
    <label>Environment<select value={form.environment} onChange={e=>set("environment",e.target.value)}>
     <option value="staging">staging</option><option value="development">development</option>
     <option value="production">production</option></select></label>
    <label>Blast % <input type="number" min="1" max="100" value={form.blast_percent}
     onChange={e=>set("blast_percent",e.target.value)}/></label>
    <label>Minutes <input type="number" min="5" max="480" value={form.duration_minutes}
     onChange={e=>set("duration_minutes",e.target.value)}/></label>
    <label>Owner<input placeholder="Owner" value={form.owner} onChange={e=>set("owner",e.target.value)}/></label>
   </div>
   <div className="text-grid">
   <label>Hypothesis<textarea value={form.hypothesis}
     onChange={e=>set("hypothesis",e.target.value)}/></label>
   <label>Fault (run externally)<textarea value={form.fault}
     onChange={e=>set("fault",e.target.value)}/></label>
   <label>Abort criteria<textarea value={form.abort_criteria}
     onChange={e=>set("abort_criteria",e.target.value)}/></label>
   <label>Rollback / stop step<textarea value={form.rollback}
     onChange={e=>set("rollback",e.target.value)}/></label>
   </div>
   <div className="row wrap">
    <button className="primary" disabled={busy} onClick={()=>act({action:"create",plan:form},
     "Plan created — awaiting administrator approval.")}>
     <ShieldCheck size={15}/> Submit plan for approval</button>
    <button disabled={busy} onClick={()=>setForm(SAMPLE)}>Sample plan</button>
   </div>
  </article>
  {!(data.experiments||[]).length&&<article className="card">
   <strong>No chaos experiments yet.</strong>
   <p>Start with the sample pod-kill plan in staging — small blast radius, clear abort criteria.</p></article>}
  {(data.experiments||[]).map(x=>{const p=x.plan||{},r=x.result||{};
   const done=(p.guardrails||[]).filter(g=>g.done).length;
   return <article className="card stack chaos-card" key={x.id}>
    <div className="row wrap"><strong>{x.name}</strong><span>{p.service}</span>
     <span className="chaos-pill">{x.status.replaceAll("_"," ")}</span>
     <span className={"chaos-pill chaos-"+(p.risk?.gate||"proceed")}>
      risk {p.risk?.score}/100 · {p.risk?.gate}</span>
     {r.score!=null&&<span className="chaos-pill chaos-ok">
      resilience {r.score}/100 · {r.verdict}</span>}
     <small className="right">{p.environment} · blast {p.blast_percent}% ·
      {p.duration_minutes}m{p.owner?` · owner ${p.owner}`:""}
      {p.scheduled_at?` · ${fmtDate(p.scheduled_at)}`:""}</small></div>
    <small><strong>Hypothesis:</strong> {p.hypothesis}</small>
    <small><strong>Fault:</strong> {p.fault} <strong>Abort:</strong> {p.abort_criteria}</small>
    <small><strong>Rollback:</strong> {p.rollback}</small>
    <small>Risk: {(p.risk?.reasons||[]).join(" · ")}</small>
    <strong>Guardrails {done}/{(p.guardrails||[]).length}</strong>
    <div className="check-grid">
     {(p.guardrails||[]).map((g,i)=><label key={i} className="check">
      <input type="checkbox" checked={!!g.done}
       disabled={busy||!["pending_approval","approved","scheduled"].includes(x.status)}
       onChange={e=>act({action:"guardrail",id:x.id,index:i,done:e.target.checked},"Guardrail updated.")}/>
      <span>{g.label}</span></label>)}
    </div>
    {p.yaml&&<details><summary>Draft experiment YAML for your tooling (Virgo never applies it)</summary>
     <pre className="chaos-yaml">{p.yaml}</pre></details>}
    {x.status==="pending_approval"&&<div className="row wrap">
     <input aria-label="Decision reason" placeholder="Reason (required for block gate / rejection)" value={reason[x.id]||""}
      onChange={e=>setReason({...reason,[x.id]:e.target.value})} style={{flex:1,minWidth:220}}/>
     <button disabled={busy} onClick={()=>act({action:"approve",id:x.id,reason:reason[x.id]||""},
      "Plan approved.")}><CheckCircle2 size={15}/> Approve</button>
     <button disabled={busy} onClick={()=>act({action:"reject",id:x.id,reason:reason[x.id]||""},
      "Plan rejected.")}>Reject</button></div>}
    {x.status==="approved"&&<div className="row wrap">
     <input aria-label="Game day start" type="datetime-local" value={when[x.id]||""}
      onChange={e=>setWhen({...when,[x.id]:e.target.value})}/>
     <button disabled={busy||!when[x.id]} onClick={()=>act({action:"schedule",id:x.id,
      scheduled_at:new Date(when[x.id]).toISOString()},"Game day scheduled.")}>
      <CalendarClock size={15}/> Schedule</button></div>}
    {["approved","scheduled"].includes(x.status)&&<div className="row wrap">
     <button disabled={busy} onClick={()=>act({action:"start",id:x.id},
      "Experiment running — inject the fault with your own tooling now.")}>
      <Play size={15}/> Start (guardrails must be complete)</button></div>}
    {x.status==="running"&&<div className="stack">
     <textarea aria-label="Observation evidence" placeholder={"Observation evidence, e.g. alert fired, detected in 3 min, error rate 0.4%, recovered in 12 min"}
      value={evidence[x.id]||""} onChange={e=>setEvidence({...evidence,[x.id]:e.target.value})}/>
     <div className="row wrap">
      <label>Hypothesis held?
       <select value={held[x.id]??"yes"} onChange={e=>setHeld({...held,[x.id]:e.target.value})}>
        <option value="yes">yes</option><option value="no">no</option></select></label>
      <button disabled={busy} onClick={()=>act({action:"complete",id:x.id,
       evidence:evidence[x.id]||"",observations:{hypothesis_held:(held[x.id]??"yes")==="yes"}},
       "Experiment completed.")}>Complete &amp; score</button>
      <button disabled={busy} onClick={()=>act({action:"abort",id:x.id,
       evidence:evidence[x.id]||"aborted by operator",
       observations:{hypothesis_held:false}},"Experiment aborted and scored.")}>
       <OctagonX size={15}/> Abort now</button>
     </div></div>}
    {r.score!=null&&<small>{(r.notes||[]).join(" · ")}
     {r.observations?` Evidence: ${String(r.observations).slice(0,300)}`:""}</small>}
   </article>;})}
 </section>;
}
