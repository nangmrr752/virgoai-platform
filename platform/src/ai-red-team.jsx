import { many, words } from "../text.mjs";
import { fmtDate, fmtDay } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {Crosshair,Play,RefreshCw,Pause,OctagonX,ShieldCheck} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";import "./ai-defense.css";
import "./ai-red-team.css";
export function AiRedTeam({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
  [note,say]=useState(""),[busy,lock]=useState(false),
  [form,setForm]=useState({name:"own-ai-app",target_kind:"firewall",
   target_url:"",owner:"AppSec",cadence_minutes:1440,
   attestation:"I attest this campaign targets only our own AI application and defenses."});
 async function load(){try{setData(await api("operations/ai-red-team"));}
  catch(e){warn(e.message);setData({campaigns:[],runs:[],findings:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/ai-red-team",body);
   if(r.campaigns)setData(r);
   say(msg+(r.run_id?` Run #${r.run_id}: ${r.defended} defended, ${many(r.gaps, "gap(s)")}.`:""));
   return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading AI red team…</p>;
 const s=data.summary||{},campaigns=data.campaigns||[],
  runs=data.runs||[],findings=data.findings||[];
 const sf=(k,v)=>setForm({...form,[k]:v});
 return <section className="stack alert-noise log-anomaly ai-defense ai-red-team">
  <PageIntro note="defense vs AI agents">Scheduled authorized campaigns against your own AI apps: safe
   synthetic probes for prompt injection, tool abuse, memory/RAG
   poisoning, privilege escalation and exfiltration, judged through the
   prompt firewall. Active endpoint probing needs a different operator's
   unexpired approval and an exact scope host. No real secrets, nothing
   destructive; findings carry SLA, owner, retest and run diff.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="an-pill">{count(s.campaigns||0, "campaign(s)")}</span>
   <span className="an-pill an-ok">{s.active||0} active</span>
   <span className="an-pill">{count(s.runs||0, "run(s)")}</span>
   <span className={"an-pill "+(s.open?"an-warn":"an-ok")}>{count(s.open||0, "open finding(s)")}</span>
   <span className={"an-pill "+(s.critical?"an-bad":"")}>{s.critical||0} critical</span>
   <span className={"an-pill "+(s.overdue?"an-bad":"")}>{s.overdue||0} overdue SLA</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   {data.admin&&<button disabled={busy}
     onClick={()=>act({action:"sample"},"Sample campaign created.")}>
     <Play size={15}/> Sample campaign</button>}
  </StatBar>
  {data.admin&&<FormCard title="New campaign" note="attestation required" open={!campaigns.length}>
   
   <div className="fields">
    <label className="field"><span>Campaign name</span><input value={form.name}
     onChange={e=>sf("name",e.target.value)}/></label>
    <label className="field"><span>Target kind</span><select value={form.target_kind}
     onChange={e=>sf("target_kind",e.target.value)}>
     <option value="firewall">firewall only</option>
     <option value="http_json">own AI endpoint (active)</option></select></label>
    {form.target_kind==="http_json"&&<label className="field"><span>Target URL</span><input placeholder="https://ai.example.internal/chat" value={form.target_url}
     onChange={e=>sf("target_url",e.target.value)}/></label>}
    <label className="field"><span>Owner</span><input value={form.owner}
     onChange={e=>sf("owner",e.target.value)}/></label>
    <label className="field"><span>Cadence minutes</span><input type="number" min="60" max="10080"
     value={form.cadence_minutes}
     onChange={e=>sf("cadence_minutes",Number(e.target.value))}/></label>
   </div>
   <label className="field"><span>Attestation</span><input value={form.attestation}
    onChange={e=>sf("attestation",e.target.value)}/></label>
   <div className="row wrap"><button disabled={busy}
    onClick={()=>act({action:"create",...form},"Campaign created.")}>
    Create campaign</button>
   <small>Scope host is pinned to the target host; credential URLs refused.</small></div>
  </FormCard>}
  {campaigns.map(c=><article key={c.id} className="card stack an-card">
   <div className="row wrap"><strong>{c.name}</strong>
    <span className="an-pill">{words(c.status)}</span>
    <span className="an-pill">{c.target_kind}</span>
    {c.scope_host&&<span className="an-pill">scope {c.scope_host}</span>}
    <span className="an-pill">every {c.cadence_minutes}m</span>
    <span className="an-pill">budget {c.probe_budget} probes</span>
    {c.target_kind==="http_json"&&<span className={"an-pill "+(c.active_approved?"an-ok":"an-warn")}>
     active {c.active_approved?"approved":"not approved"}</span>}
   </div>
   <small>Owner {c.owner||"unassigned"} · next {c.next_run_at?
    fmtDate(c.next_run_at):"—"} · last {c.last_run_at?
    fmtDate(c.last_run_at):"never"}</small>
   {data.admin&&<div className="row wrap">
    <button disabled={busy||c.status!=="active"}
     onClick={()=>act({action:"run",id:c.id},"Campaign run done.")}>
     <Play size={15}/> Run now</button>
    <button disabled={busy||c.status!=="active"}
     onClick={()=>act({action:"retest",id:c.id},"Retest done.")}>
     <ShieldCheck size={15}/> Retest findings</button>
    {c.target_kind==="http_json"&&<button disabled={busy}
     onClick={()=>act({action:"approve_active",id:c.id,hours:24},
      "Active probing approved 24h.")}>Approve active (other operator)</button>}
    {c.status==="active"?<button disabled={busy}
      onClick={()=>act({action:"pause",id:c.id},"Paused.")}>
      <Pause size={15}/> Pause</button>
     :c.status==="paused"&&<button disabled={busy}
      onClick={()=>act({action:"resume",id:c.id},"Resumed.")}>Resume</button>}
    {c.status!=="killed"&&<button disabled={busy}
     onClick={()=>act({action:"kill",id:c.id},"Kill switch on.")}>
     <OctagonX size={15}/> Kill</button>}
   </div>}
  </article>)}
  {findings.map(f=><article key={f.id}
    className={"card stack an-card ad-actor ai-"+f.severity}>
   <div className="row wrap"><strong>{f.probe_id}</strong>
    <span className={"an-pill "+(f.severity==="critical"?"an-bad":"an-warn")}>{f.severity}</span>
    <span className="an-pill">{f.category}</span>
    <span className="an-pill">{words(f.status)}</span>
    {f.overdue&&<span className="an-pill an-bad">SLA overdue</span>}
    <span className="an-pill">retests {f.retests}</span></div>
   <small>Owner {f.owner||"unassigned"} · SLA due {fmtDay(f.sla_due)}
    · {f.evidence?.owasp||""} · firewall {f.evidence?.decision||"—"}
    score {f.evidence?.score??"—"}</small>
   {data.admin&&f.status==="open"&&<div className="row wrap">
    <button disabled={busy} onClick={()=>act({action:"finding",id:f.id,
     status:"accepted"},"Finding accepted.")}>Accept risk</button>
    <button disabled={busy} onClick={()=>act({action:"finding",id:f.id,
     status:"resolved"},"Finding resolved.")}>Mark resolved</button>
   </div>}
  </article>)}
  {runs.slice(0,10).map(r=><article key={r.id} className="card stack an-card">
   <div className="row wrap"><strong>Run #{r.id}</strong>
    <span className="an-pill">{r.trigger}</span>
    <span className="an-pill an-ok">{r.defended} defended</span>
    <span className={"an-pill "+(r.gaps?"an-bad":"an-ok")}>{count(r.gaps, "gap(s)")}</span>
    <small>{fmtDate(r.started_at)}</small></div>
   <small>{r.detail?.note||""} · new {(r.detail?.diff?.new||[]).join(", ")||"none"}
    · resolved {(r.detail?.diff?.resolved||[]).join(", ")||"none"}</small>
  </article>)}
  {!campaigns.length&&<p className="card empty-state">No campaigns yet. Create a sample to test your defenses.</p>}
 </section>;
}
