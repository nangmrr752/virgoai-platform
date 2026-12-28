import { words } from "../text.mjs";
import { fmtDate, fmtTime } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {Activity,Crown,Play,RefreshCw,Server,Trash2} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";
import "./ai-defense.css";import "./ha-workers.css";
export function HaWorkers({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false),
 [form,setForm]=useState({kind:"digest",queue:"default",
  text:"virgo-ha-proof",priority:0,max_attempts:3}),
 [policy,setPolicy]=useState(null);
 async function load(){try{const d=await api("operations/ha");
   setData(d);setPolicy(d.policy);}
  catch(e){warn(e.message);setData({workers:[],jobs:[],leases:[],
   kinds:[],summary:{},signal:{}});}}
 useEffect(()=>{load();const t=setInterval(()=>{if(!document.hidden)load();},10000);
  return ()=>clearInterval(t);},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/ha",body);
   if(r.workers){setData(r);setPolicy(r.policy);}
   say(msg);return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading HA workers…</p>;
 const s=data.summary||{},signal=data.signal||{};
 return <section className="stack alert-noise log-anomaly ai-defense ha">
  <PageIntro note="admin">Run several Virgo replicas safely: PostgreSQL holds the
   worker registry, heartbeat, leader lease with fencing token, and
   durable job queue. Jobs are claimed atomically with
   SKIP LOCKED, so two workers never run the same job; a crashed
   worker's lease expires and the job is reclaimed, while fencing
   stops the stale worker completing it. Retries back off, exhausted
   jobs land in dead-letter. This replica: {data.this_worker}</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className={"an-pill "+(s.active?"an-ok":"an-bad")}>
    {count(s.active||0, "worker(s)")} online</span>
   <span className="an-pill"><Crown size={12}/> leader {s.leader||"none"}</span>
   <span className="an-pill">{s.queued||0} queued</span>
   <span className="an-pill">{s.running||0} running</span>
   <span className="an-pill an-ok">{s.succeeded||0} succeeded</span>
   <span className={"an-pill "+(s.dead?"an-bad":"")}>{s.dead||0} dead-letter</span>
   <span className="an-pill">oldest {s.oldest_seconds||0}s</span>
   <span className="an-pill">{s.done_1h||0} done / 1h</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   {data.admin&&<button disabled={busy}
    onClick={()=>act({action:"sample"},
     "Sample workers and jobs registered; real workers process them.")}>
    <Play size={15}/> Sample cluster</button>}
   {data.admin&&s.dead>0&&<button disabled={busy}
    onClick={()=>act({action:"purge_dead"},"Dead-letter purged.")}>
    <Trash2 size={14}/> Purge dead</button>}
  </StatBar>
  <FormCard title="Autoscaling signal" note={<>{signal.action||"steady"} · desired {count(signal.desired_replicas??1, "replica(s)")} · active {signal.active??0}</>} pinned>
   
   <small>{signal.reason}. Feed desired replicas to Kubernetes HPA
    external metrics or your compose scaler; Virgo reports the signal,
    it does not scale your cluster itself.</small>
   {data.admin&&policy&&<div className="row wrap ha-form">
    {["min_replicas","max_replicas","target_queue_per_worker",
     "target_oldest_seconds"].map(k=><label key={k}>{k.replaceAll("_"," ")}
     <input type="number" min="1" value={policy[k]}
      onChange={e=>setPolicy({...policy,[k]:Number(e.target.value)})}/>
     </label>)}
    <button disabled={busy}
     onClick={()=>act({action:"save_policy",...policy},
      "Scaling policy saved.")}>Save policy</button>
   </div>}
  </FormCard>
  <h2>Workers</h2>
  {!(data.workers||[]).length&&<p className="card empty-state">Nothing here yet.</p>}
  {(data.workers||[]).map(w=><article key={w.worker_id}
   className={"card stack an-card ad-actor ai-"+
    (w.state==="online"?"low":w.state==="draining"?"high":"critical")}>
   <div className="row wrap"><Server size={15}/>
    <strong>{w.worker_id}</strong>
    <span className={"an-pill "+(w.state==="online"?"an-ok":"an-bad")}>
     {w.state}</span>
    <span className="an-pill">{w.role}</span>
    <span className="an-pill">queues {(w.queues||[]).join(", ")}</span>
    <span className="an-pill">capacity {w.capacity}</span>
    {w.synthetic&&<span className="an-pill">synthetic sample</span>}
    <small>{w.hostname} · {w.version} · done {w.jobs_done} ·
     failed {w.jobs_failed} · heartbeat{" "}
     {fmtTime(w.heartbeat_at)}</small></div>
   {data.admin&&<div className="row wrap">
    {w.state!=="draining"
     ?<button disabled={busy} onClick={()=>act(
       {action:"drain_worker",worker_id:w.worker_id},
       "Worker draining; it claims no new jobs.")}>Drain</button>
     :<button disabled={busy} onClick={()=>act(
       {action:"resume_worker",worker_id:w.worker_id},
       "Worker resumed.")}>Resume</button>}
   </div>}
  </article>)}
  <h2>Leases</h2>
  {!(data.leases||[]).length&&<p className="card empty-state">Nothing here yet.</p>}
  {(data.leases||[]).map(l=><article key={l.name}
   className="card stack an-card">
   <div className="row wrap"><Crown size={15}/><strong>{l.name}</strong>
    <span className={"an-pill "+(l.active?"an-ok":"an-bad")}>
     {l.active?"held":"expired"}</span>
    <span className="an-pill">owner {l.owner}</span>
    <span className="an-pill">fencing #{l.fencing_token}</span>
    <small>expires {fmtTime(l.expires_at)}</small>
   </div></article>)}
  {data.admin&&<><h2>Enqueue job</h2>
  <article className="card stack an-card">
   <div className="row wrap ha-form">
    <label className="field"><span>Job kind</span><select value={form.kind}
     onChange={e=>setForm({...form,kind:e.target.value})}>
     {(data.kinds||[]).map(k=><option key={k.key} value={k.key}>
      {k.label}</option>)}
    </select></label>
    <label className="field"><span>Queue</span><input value={form.queue}
     onChange={e=>setForm({...form,queue:e.target.value})}/></label>
    <label className="field"><span>Text</span><input value={form.text}
     onChange={e=>setForm({...form,text:e.target.value})}/></label>
    <label className="field"><span>Max attempts</span><input type="number" min="1" max="10"
     value={form.max_attempts}
     onChange={e=>setForm({...form,max_attempts:Number(e.target.value)})}/></label>
    <button disabled={busy} onClick={()=>act({action:"enqueue",
      kind:form.kind,queue:form.queue,max_attempts:form.max_attempts,
      payload:form.kind==="flaky"?{succeed_on_attempt:2}:
       form.kind==="fail"?{message:"operator proof failure"}:
       form.kind==="delay"?{ms:250}:{text:form.text}},
      "Job enqueued; a worker will claim it atomically.")}>
     Enqueue</button>
   </div>
   <small>Fixed job catalog only — no shell, code, URLs or
    credentials in payloads.</small>
  </article></>}
  <h2>Jobs</h2>
  {!(data.jobs||[]).length&&<p className="card empty-state">Nothing here yet.</p>}
  {(data.jobs||[]).slice(0,30).map(j=><article key={j.id}
   className={"card stack an-card ad-actor ai-"+
    (j.status==="succeeded"?"low":j.status==="dead"?"critical":"high")}>
   <div className="row wrap"><strong>#{j.id} {j.kind}</strong>
    <span className={"an-pill "+(j.status==="succeeded"?"an-ok":
     j.status==="dead"?"an-bad":"")}>{words(j.status)}</span>
    <span className="an-pill">{j.queue}</span>
    <span className="an-pill">attempt {j.attempts}/{j.max_attempts}</span>
    <span className="an-pill">fencing #{j.fencing_token}</span>
    {j.lease_owner&&<small>owner {j.lease_owner}</small>}
    <small>{fmtDate(j.created_at)}</small></div>
   {j.result&&<small>result {JSON.stringify(j.result).slice(0,180)}</small>}
   {j.last_error&&<small>error {j.last_error}</small>}
   {data.admin&&<div className="row wrap">
    {j.status==="dead"&&<button disabled={busy}
     onClick={()=>act({action:"retry_dead",job_id:j.id},
      "Dead job requeued.")}>Retry dead</button>}
    {(j.status==="queued"||j.status==="dead")&&
     <button disabled={busy}
      onClick={()=>act({action:"cancel_job",job_id:j.id},
       "Job cancelled.")}>Cancel</button>}
   </div>}
  </article>)}
 </section>;}
