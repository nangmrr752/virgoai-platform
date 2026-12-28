import { words } from "../text.mjs";
import { fmtDate } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {CalendarRange,RefreshCw,Archive,RotateCcw,Download,Sparkles} from "lucide-react";
import "./weekly-brief.css";
const lvlClass=l=>l==="critical"?"wb-bad":l==="high"||l==="medium"?"wb-warn":
 l==="low"?"wb-pill":"wb-ok";
const DAYS=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
export function WeeklyBrief({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),[showAll,setShowAll]=useState(false),
  [windowDays,setWindowDays]=useState(7),[useAi,setUseAi]=useState(true),
  [sched,setSched]=useState({enabled:false,weekday:1,hour_utc:1,window_days:7});
 async function load(){try{const r=await api("operations/weekly-brief");
   setData(r);if(r.schedule)setSched(r.schedule);}
  catch(e){warn(e.message);setData({briefs:[]});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/weekly-brief",body);
   if(r.briefs){setData(r);if(r.schedule)setSched(r.schedule);}
   say(msg+(r.source?` · source: ${r.source}`:""));return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading weekly brief…</p>;
 const briefs=data.briefs||[],latest=briefs.find(b=>b.status==="active");
 const visible=showAll?briefs:briefs.slice(0,4);
 return <section className="stack weekly-brief">
  <PageIntro note="cross-module · cited [B1] · scheduled">One brief across incidents, changes, SLOs, uptime/journeys,
   pentest findings, SBOM, GitOps, secrets, certs and cloud cost. Every
   claim cites its evidence ref — AI summaries are citation-checked
   (invented refs stripped, uncited output discarded) and a deterministic
   template brief is the fallback. Schedule a weekly template brief, and
   export any brief as Markdown or JSON.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="wb-pill">{count(briefs.length, "brief(s)")}</span>
   {latest&&<span className={"wb-pill "+lvlClass(
     latest.detail?.health?.level==="healthy"?"ok":
     latest.detail?.health?.level==="watch"?"medium":"critical")}>
    latest health {latest.detail?.health?.score}/100 · {latest.detail?.health?.level}</span>}
   <span className="wb-pill">{data.schedule?.enabled?
     `scheduled ${DAYS[data.schedule.weekday]} ${String(data.schedule.hour_utc).padStart(2,"0")}:00 UTC`:
     "no schedule"}</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
  </StatBar>
  <FormCard title="Generate brief" open={!briefs.length}>
   
   <div className="fields">
    <label className="field"><span>Window</span> <select value={windowDays} aria-label="Window days"
      onChange={e=>setWindowDays(Number(e.target.value))}>
      {[1,7,14,30].map(d=><option key={d} value={d}>last {count(d, "day(s)")}</option>)}
     </select></label>
    <label className="row"><input type="checkbox" checked={useAi}
      onChange={e=>setUseAi(e.target.checked)}/>
     Use workspace model (cited, template fallback)</label>
    <button className="primary" disabled={busy} onClick={()=>act(
      {action:"generate",window_days:windowDays,use_ai:useAi},
      "Weekly ops brief generated.")}>
     <Sparkles size={15}/> Generate brief</button>
   </div>
   <div className="fields">
        <label className="row"><input type="checkbox" checked={!!sched.enabled}
      disabled={!data.admin}
      onChange={e=>setSched({...sched,enabled:e.target.checked})}/> Weekly schedule</label>
    <label className="field"><span>Weekday</span><select value={sched.weekday} disabled={!data.admin}
     onChange={e=>setSched({...sched,weekday:Number(e.target.value)})}>
     {DAYS.map((d,i)=><option key={d} value={i}>{d}</option>)}</select></label>
    <label className="field"><span>Hour UTC</span><select value={sched.hour_utc} disabled={!data.admin}
     onChange={e=>setSched({...sched,hour_utc:Number(e.target.value)})}>
     {Array.from({length:24},(_,h)=>
      <option key={h} value={h}>{String(h).padStart(2,"0")}:00 UTC</option>)}</select></label>
    <button disabled={busy||!data.admin} onClick={()=>act(
      {action:"schedule",...sched,window_days:windowDays},
      "Schedule saved — scheduled briefs use the cited template.")}>
     Save schedule</button>
    {!data.admin&&<small>Administrator sets the schedule.</small>}
    {data.schedule?.next_run_at&&<small>Next run {fmtDate(data.schedule.next_run_at)}</small>}
   </div>
  </FormCard>
  {!briefs.length&&<article className="card empty-state"><strong>No briefs yet.</strong>
   <p>Generate one above — it reads whatever modules already hold records
    and says so where a module is empty.</p></article>}
  {visible.map(b=>{const d=b.detail||{},h=d.health||{};
   return <article className="card stack wb-card" key={b.id}>
   <div className="row wrap"><strong>Brief #{b.id}</strong>
    <span className={"wb-pill "+lvlClass(h.level==="healthy"?"ok":
      h.level==="watch"?"medium":"critical")}>
     health {h.score}/100 · {String(h.level||"").replace("_"," ")}</span>
    <span className="wb-pill">{b.source}{b.model?` · ${b.model}`:""}</span>
    <span className="wb-pill">last {count(b.window_days, "day(s)")}</span>
    {b.status!=="active"&&<span className="wb-pill wb-off">{words(b.status)}</span>}
    <small className="right">{fmtDate(b.created_at)}</small>
   </div>
   <div className="wb-bar" role="img" aria-label={`Health ${h.score} of 100`}>
    <i className={h.score>=85?"wb-ok":h.score>=65?"wb-warn":"wb-bad"}
     style={{width:(h.score||0)+"%"}}/></div>
   <p className="wb-summary">{b.summary}</p>
   <div className="wb-evidence">
    {(d.evidence||[]).map(e=>
     <div className="wb-ev" key={e.ref}>
      <div className="row wrap">
       <span className="wb-ref">[{e.ref}]</span>
       <strong>{e.module}</strong>
       <span className={"wb-pill "+lvlClass(e.level)}>{words(e.level)}</span>
      </div>
      <span>{e.title}</span>
      <small>{e.detail}</small>
     </div>)}
   </div>
   {!!(d.actions||[]).length&&<div className="wb-actions">
    <strong>Recommended actions</strong>
    <ul>{d.actions.map((a,i)=>
      <li key={i}><span className="wb-ref">[{a.ref}]</span> {words(a.action)}</li>)}</ul>
   </div>}
   <div className="row wrap">
    <a className="button" download
     href={`/api/operations/weekly-brief?format=md&id=${b.id}`}>
     <Download size={15}/> Markdown</a>
    <a className="button" download
     href={`/api/operations/weekly-brief?format=json&id=${b.id}`}>
     <Download size={15}/> JSON</a>
    {data.admin&&(b.status==="archived"
     ?<button disabled={busy} onClick={()=>act({action:"restore",id:b.id},"Restored.")}>
       <RotateCcw size={15}/> Restore</button>
     :<button disabled={busy} onClick={()=>act({action:"archive",id:b.id},"Archived.")}>
       <Archive size={15}/> Archive</button>)}
   </div>
  </article>;})}
  {briefs.length>4&&<button disabled={busy} onClick={()=>setShowAll(!showAll)}>
   {showAll?"Show fewer briefs":`Show all ${briefs.length} briefs`}</button>}
 </section>;
}
