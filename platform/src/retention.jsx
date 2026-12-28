import { words } from "../text.mjs";
import { fmtDate, fmtDay } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {Archive,FileText,Gavel,Play,RefreshCw,Scale,ShieldCheck,
 Trash2} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";import "./ai-defense.css";
import "./retention.css";
export function Retention({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false),
 [days,setDays]=useState({}),
 [hold,setHold]=useState({matter:"",custodian:"",data_class:"all",
  reason:""});
 async function load(){try{setData(await api("operations/retention"));}
  catch(e){warn(e.message);setData({classes:[],holds:[],runs:[],
   summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/retention",body);
   if(r.classes)setData(r);
   say(msg+(r.deleted_rows!=null?
    ` ${r.deleted_rows} deleted, ${r.held_rows} held.`:""));
   if(r.evidence_export?.body){
    const blob=new Blob([r.evidence_export.body],{type:"text/markdown"});
    const a=document.createElement("a");
    a.href=URL.createObjectURL(blob);
    a.download="retention-legal-hold-evidence.md";
    a.click();URL.revokeObjectURL(a.href);}
   return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading retention…</p>;
 const s=data.summary||{};
 return <section className="stack alert-noise log-anomaly ai-defense retention">
  <PageIntro note="govern">Set how long each data class is kept, dry-run the deletion
   count, then let a different administrator approve the exact purge.
   An active legal hold overrides every policy — held rows are never
   deleted, even if the hold was placed after approval. Scheduled
   policies only create a pending-approval run; nothing deletes
   itself. The audit log is append-only and never purged.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="an-pill">{s.enabled||0}/{s.policies||0} policies on</span>
   <span className="an-pill">{s.scheduled||0} scheduled</span>
   <span className={"an-pill "+(s.active_holds?"an-bad":"an-ok")}>
    {count(s.active_holds||0, "active hold(s)")}</span>
   <span className="an-pill">{s.eligible||0} eligible</span>
   <span className="an-pill">{s.held||0} held</span>
   <span className="an-pill">{s.deletable||0} deletable</span>
   <span className="an-pill">{count(s.pending_runs||0, "pending purge(s)")}</span>
   <span className="an-pill">{s.deleted_total||0} deleted total</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   {data.admin&&<button disabled={busy}
    onClick={()=>act({action:"sample"},
     "Sample policies registered and dry-run counted; nothing deleted.")}>
    <Play size={15}/> Sample policies</button>}
   {data.admin&&<button disabled={busy}
    onClick={()=>act({action:"dry_run"},
     "Dry-run counted eligible rows; nothing deleted.")}>
    Dry-run</button>}
   {data.admin&&<button disabled={busy||!(s.deletable>0)}
    onClick={()=>act({action:"request_purge"},
     "Purge requested; a different administrator must approve.")}>
    <Trash2 size={14}/> Request purge</button>}
   {data.admin&&<button disabled={busy}
    onClick={()=>act({action:"export_evidence"},
     "Evidence exported and downloaded.")}>
    <FileText size={14}/> Export evidence</button>}
  </StatBar>
  <h2>Data classes</h2>
  {!(data.classes||[]).length&&<p className="card empty-state">Nothing here yet.</p>}
  {!!(data.classes||[]).length&&<div className="card setting-list">
  {(data.classes||[]).map(c=><div key={c.key} className="setting-row">
   <div><div className="row wrap"><strong>{c.label}</strong>
    {c.hold&&<span className="an-pill an-bad"><Gavel size={12}/> legal hold</span>}
    {c.policy?<span className="an-pill">
     keep {c.policy.keep_days}d{c.policy.enabled?"":" · disabled"}
     {c.policy.schedule_enabled?
      ` · every ${c.policy.schedule_cadence_days}d`:""}</span>
     :<span className="an-pill">no policy · default {c.default_days}d</span>}
    {c.eligible!=null&&<span className="an-pill">
     {c.eligible} eligible · {c.held} held · {c.deletable} deletable</span>}
   </div>
   <small>{c.description}</small></div>
   {data.admin&&<div className="row wrap retention-form">
    <input aria-label={`Keep days for ${c.label}`} type="number" min="1"
     placeholder={String(c.policy?.keep_days||c.default_days)}
     value={days[c.key]||""}
     onChange={e=>setDays({...days,[c.key]:e.target.value})}/>
    <button disabled={busy}
     onClick={()=>act({action:"save_policy",data_class:c.key,
      keep_days:Number(days[c.key])||c.policy?.keep_days||c.default_days,
      enabled:true},"Policy saved.")}>Save policy</button>
    <button disabled={busy}
     onClick={()=>act({action:"save_policy",data_class:c.key,
      keep_days:c.policy?.keep_days||c.default_days,enabled:true,
      schedule_enabled:true,schedule_cadence_days:7},
      "Scheduled weekly; approval still required before deletion.")}>
     Schedule weekly</button>
    {c.policy?.enabled&&<button disabled={busy}
     onClick={()=>act({action:"save_policy",data_class:c.key,
      keep_days:c.policy.keep_days,enabled:false},"Policy disabled.")}>
     Disable</button>}
   </div>}
  </div>)}
  </div>}
  {(data.protected||[]).map(c=><article key={c.key}
   className="card stack an-card">
   <div className="row wrap"><ShieldCheck size={16}/>
    <strong>{c.label}</strong>
    <span className="an-pill an-ok">protected · never purged</span></div>
   <small>{c.description}</small>
  </article>)}
  <h2>Legal holds</h2>
  {data.admin&&<FormCard title={<><Scale size={15}/> Place legal hold</>} open={!(data.classes||[]).length}>
   
   <div className="row wrap retention-form">
    <label className="field"><span>Matter</span><input placeholder="Matter"
     value={hold.matter}
     onChange={e=>setHold({...hold,matter:e.target.value})}/></label>
    <label className="field"><span>Custodian</span><input placeholder="Custodian"
     value={hold.custodian}
     onChange={e=>setHold({...hold,custodian:e.target.value})}/></label>
    <label className="field"><span>Hold data class</span><select value={hold.data_class}
     onChange={e=>setHold({...hold,data_class:e.target.value})}>
     <option value="all">All data classes</option>
     {(data.classes||[]).map(c=>
      <option key={c.key} value={c.key}>{c.label}</option>)}
    </select></label>
    <label className="field"><span>Hold reason</span><input placeholder="Reason (10+ chars)"
     value={hold.reason}
     onChange={e=>setHold({...hold,reason:e.target.value})}/></label>
    <button disabled={busy||!hold.matter||hold.reason.length<10}
     onClick={()=>act({action:"place_hold",...hold},
      "Legal hold placed; it overrides every retention policy.")}>
     Place hold</button>
   </div>
   <small>Release needs a different administrator and a written
    reason.</small>
  </FormCard>}
  {(data.holds||[]).map(h=><article key={h.id}
   className={"card stack an-card ad-actor ai-"+
    (h.status==="active"?"critical":"low")}>
   <div className="row wrap"><Gavel size={15}/>
    <strong>#{h.id} {h.matter}</strong>
    <span className={"an-pill "+(h.status==="active"?"an-bad":"an-ok")}>
     {words(h.status)}</span>
    <span className="an-pill">{words(h.data_class)}</span>
    {h.custodian&&<small>custodian {h.custodian}</small>}</div>
   <small>{h.reason}
    {h.status==="released"?" · released: "+h.release_reason:""}</small>
   {data.admin&&h.status==="active"&&<div className="row wrap">
    <button disabled={busy}
     onClick={()=>act({action:"release_hold",hold_id:h.id,
      reason:"Matter closed, released from Retention console"},
      "Legal hold released.")}>Release hold</button>
   </div>}
  </article>)}
  <h2>Purge runs</h2>
  {!(data.runs||[]).length&&<p className="card empty-state">Nothing here yet.</p>}
  {(data.runs||[]).slice(0,20).map(r=><article key={r.id}
   className="card stack an-card">
   <div className="row wrap"><strong>#{r.id} {r.trigger}</strong>
    <span className={"an-pill "+(r.status==="executed"?"an-ok":
     r.status==="pending_approval"?"":"an-bad")}>{words(r.status)}</span>
    <small>{r.eligible_rows} eligible · {r.held_rows} held ·
     {" "}{r.deleted_rows} deleted ·
     {" "}{fmtDate(r.created_at)}</small></div>
   {(r.detail?.classes||[]).filter(c=>c.eligible>0).map(c=>
    <small key={c.data_class}>{c.label}: {c.eligible} eligible
     {c.hold?" (legal hold)":""} · keep {c.keep_days}d ·
     cutoff {fmtDay(c.cutoff)}</small>)}
   {data.admin&&<div className="row wrap">
    {r.status==="pending_approval"&&<>
     <button disabled={busy} onClick={()=>act({action:"decide_purge",
      run_id:r.id,approve:true},"Purge approved; ready to execute.")}>
      Approve purge</button>
     <button disabled={busy} onClick={()=>act({action:"decide_purge",
      run_id:r.id,approve:false},"Purge rejected.")}>Reject</button></>}
    {r.status==="approved"&&
     <button disabled={busy} onClick={()=>act({action:"execute_purge",
      run_id:r.id},"Purge executed.")}>
      <Trash2 size={14}/> Execute purge</button>}
   </div>}
  </article>)}
  {(data.evidence||[]).length>0&&<><h2>Evidence exports</h2>
   {(data.evidence||[]).map(e=><article key={e.id}
    className="card stack an-card">
    <div className="row wrap"><strong>{e.title}</strong>
     <small>sha256 {e.digest.slice(0,16)}… ·
      {" "}{fmtDate(e.created_at)}</small></div>
   </article>)}</>}
 </section>;}
