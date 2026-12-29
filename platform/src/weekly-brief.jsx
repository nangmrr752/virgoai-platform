import { words } from "../text.mjs";
import { fmtDate } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {CalendarRange,RefreshCw,Archive,RotateCcw,Download,Sparkles,CheckCheck,MailOpen,Send,Trash2,Check,X} from "lucide-react";
import "./weekly-brief.css";
const lvlClass=l=>l==="critical"?"wb-bad":l==="high"||l==="medium"?"wb-warn":
 l==="low"?"wb-pill":"wb-ok";
const DAYS=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
export function WeeklyBrief({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),[showAll,setShowAll]=useState(false),
  [windowDays,setWindowDays]=useState(1),[useAi,setUseAi]=useState(true),
  [language,setLanguage]=useState("en"),
  [chan,setChan]=useState({name:"",kind:"slack",destination:"#ops",credential_ref:"BRIEF_CREDENTIAL_SLACK_OPS",language:"en",enabled:true}),
  [sched,setSched]=useState({enabled:false,cadence:"daily",weekday:1,hour:8,minute:0,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC",language:"en",window_days:1});
 async function load(){try{const r=await api("operations/weekly-brief");
   setData(r);if(r.schedule)setSched(r.schedule);}
  catch(e){warn(e.message);setData({briefs:[]});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/weekly-brief",body);
   if(r.briefs){setData(r);if(r.schedule)setSched(r.schedule);}
   say(msg+(r.source?` · source: ${r.source}`:""));return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading daily brief…</p>;
 const briefs=data.briefs||[],latest=briefs.find(b=>b.status==="active");
 const visible=showAll?briefs:briefs.slice(0,4);
 return <section className="stack weekly-brief">
  <PageIntro note="daily · cross-module · cited [B1] · in-app + approved channels">One brief across incidents, connectors, AI security, SLOs,
   uptime/journeys, pentest findings, SBOM, GitOps, secrets, certs,
   cloud cost and AI spend. Every claim cites its evidence ref — AI
   summaries are citation-checked (invented refs stripped, uncited
   output discarded) and a deterministic template brief is the fallback.
   Schedule it daily or weekly in your timezone; it arrives here unread,
   can be sent to approved email, Slack, Telegram or webhook channels,
   and exports as Markdown or JSON in English or Khmer.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="wb-pill">{count(briefs.length, "brief(s)")}</span>
   {latest&&<span className={"wb-pill "+lvlClass(
     latest.detail?.health?.level==="healthy"?"ok":
     latest.detail?.health?.level==="watch"?"medium":"critical")}>
    latest health {latest.detail?.health?.score}/100 · {latest.detail?.health?.level}</span>}
   <span className={"wb-pill "+(data.unread?"wb-warn":"wb-ok")}>
    {count(data.unread||0,"unread brief(s)")}</span>
   <span className="wb-pill">{data.schedule?.enabled?
     `${data.schedule.cadence} ${data.schedule.cadence==="weekly"?DAYS[data.schedule.weekday]+" ":""}${String(data.schedule.hour).padStart(2,"0")}:${String(data.schedule.minute||0).padStart(2,"0")} ${data.schedule.timezone}`:
     "no schedule"}</span>
   {!!data.unread&&<button disabled={busy} onClick={()=>act(
     {action:"read_all"},"All briefs marked read.")}>
     <CheckCheck size={15}/> Mark all read</button>}
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
  </StatBar>
  <FormCard title="Generate brief" open={!briefs.length}>
   
   <div className="fields">
    <label className="field"><span>Window</span> <select value={windowDays} aria-label="Window days"
      onChange={e=>setWindowDays(Number(e.target.value))}>
      {[1,7,14,30].map(d=><option key={d} value={d}>last {count(d, "day(s)")}</option>)}
     </select></label>
    <label className="field"><span>Language</span> <select value={language}
      aria-label="Brief language" onChange={e=>setLanguage(e.target.value)}>
      <option value="en">English</option><option value="km">ខ្មែរ</option>
     </select></label>
    <label className="row"><input type="checkbox" checked={useAi}
      onChange={e=>setUseAi(e.target.checked)}/>
     Use workspace model (cited, template fallback)</label>
    <button className="primary" disabled={busy} onClick={()=>act(
      {action:"generate",window_days:windowDays,use_ai:useAi,language},
      "Daily brief generated and delivered in-app.")}>
     <Sparkles size={15}/> Generate brief</button>
   </div>
   <div className="fields">
    <label className="row"><input type="checkbox" checked={!!sched.enabled}
      disabled={!data.admin}
      onChange={e=>setSched({...sched,enabled:e.target.checked})}/> Scheduled brief</label>
    <label className="field"><span>Cadence</span><select value={sched.cadence}
     disabled={!data.admin} aria-label="Schedule cadence"
     onChange={e=>{const cadence=e.target.value;
       setSched({...sched,cadence,window_days:cadence==="daily"?1:7});
       setWindowDays(cadence==="daily"?1:7);}}>
     <option value="daily">Daily</option><option value="weekly">Weekly</option>
     </select></label>
    {sched.cadence==="weekly"&&<label className="field"><span>Weekday</span>
     <select value={sched.weekday} disabled={!data.admin}
     onChange={e=>setSched({...sched,weekday:Number(e.target.value)})}>
     {DAYS.map((d,i)=><option key={d} value={i}>{d}</option>)}</select></label>}
    <label className="field"><span>Hour</span><select value={sched.hour}
     disabled={!data.admin} aria-label="Schedule hour"
     onChange={e=>setSched({...sched,hour:Number(e.target.value)})}>
     {Array.from({length:24},(_,h)=>
      <option key={h} value={h}>{String(h).padStart(2,"0")}</option>)}</select></label>
    <label className="field"><span>Minute</span><select value={sched.minute}
     disabled={!data.admin} aria-label="Schedule minute"
     onChange={e=>setSched({...sched,minute:Number(e.target.value)})}>
     {[0,15,30,45].map(m=><option key={m} value={m}>
      {String(m).padStart(2,"0")}</option>)}</select></label>
    <label className="field"><span>Timezone</span><input value={sched.timezone}
     disabled={!data.admin} aria-label="Schedule timezone"
     onChange={e=>setSched({...sched,timezone:e.target.value})}/></label>
    <label className="field"><span>Schedule language</span>
     <select value={sched.language} disabled={!data.admin}
      aria-label="Schedule language"
      onChange={e=>setSched({...sched,language:e.target.value})}>
      <option value="en">English</option><option value="km">ខ្មែរ</option>
     </select></label>
    <button disabled={busy||!data.admin} onClick={()=>act(
      {action:"schedule",...sched,window_days:windowDays},
      "Schedule saved — scheduled briefs use the cited template and arrive in-app.")}>
     Save schedule</button>
    {!data.admin&&<small>Administrator sets the schedule.</small>}
    {data.schedule?.next_run_at&&<small>Next run {fmtDate(data.schedule.next_run_at)}
     {data.schedule.last_status?` · last ${data.schedule.last_status}`:""}</small>}
   </div>
  </FormCard>
  <FormCard title="Delivery channels" open={!!(data.channels||[]).length}>
   <p>Channels use a server credential reference only — never paste a token or password. A different administrator must approve each channel before test, manual or scheduled delivery.</p>
   {data.admin&&<div className="fields">
    <label className="field"><span>Channel name</span><input value={chan.name} aria-label="Channel name" placeholder="Ops Slack" onChange={e=>setChan({...chan,name:e.target.value})}/></label>
    <label className="field"><span>Channel kind</span><select value={chan.kind} aria-label="Channel kind" onChange={e=>{const kind=e.target.value;setChan({...chan,kind,destination:kind==="slack"?"#ops":kind==="email"?"ops@example.org":kind==="telegram"?"@ops_channel":"https://example.org/virgo-brief",credential_ref:"BRIEF_CREDENTIAL_"+kind.toUpperCase()+"_OPS"});}}>
     <option value="email">Email</option><option value="slack">Slack</option><option value="telegram">Telegram</option><option value="webhook">Webhook</option></select></label>
    <label className="field"><span>Destination</span><input value={chan.destination} aria-label="Channel destination" onChange={e=>setChan({...chan,destination:e.target.value})}/></label>
    <label className="field"><span>Credential reference</span><input value={chan.credential_ref} aria-label="Credential reference" onChange={e=>setChan({...chan,credential_ref:e.target.value})}/></label>
    <label className="field"><span>Channel language</span><select value={chan.language} aria-label="Channel language" onChange={e=>setChan({...chan,language:e.target.value})}><option value="en">English</option><option value="km">ខ្មែរ</option></select></label>
    <button className="primary" disabled={busy} onClick={()=>act({action:"channel_create",...chan},"Channel created — pending approval by a different administrator.")}><Send size={15}/> Add channel</button>
   </div>}
   {!data.admin&&<small>Administrator manages delivery channels.</small>}
   <div className="wb-channels">
   {(data.channels||[]).map(c=><article className="wb-channel" key={c.id}>
    <div className="row wrap"><strong>{c.name}</strong><span className="wb-pill">{c.kind}</span>
     <span className={"wb-pill "+(c.status==="approved"?"wb-ok":c.status==="rejected"?"wb-bad":"wb-warn")}>{words(c.status)}</span>
     <span className="wb-pill">{c.enabled?"enabled":"disabled"}</span>
     {c.credential_present!=null&&<span className={"wb-pill "+(c.credential_present?"wb-ok":"wb-warn")}>{c.credential_present?"credential set":"credential missing"}</span>}
     <small>{c.destination?`${c.destination} · ${c.credential_ref} · `:"destination hidden (admin only) · "}{c.language==="km"?"ខ្មែរ":"English"}{c.last_test_status?` · test ${c.last_test_status}`:""}</small></div>
    {data.admin&&<div className="row wrap">
     {c.status==="pending"&&<><button disabled={busy} onClick={()=>act({action:"channel_approve",channel_id:c.id},"Channel approved.")}><Check size={15}/> Approve</button>
     <button disabled={busy} onClick={()=>act({action:"channel_reject",channel_id:c.id},"Channel rejected.")}><X size={15}/> Reject</button></>}
     <button disabled={busy||c.status!=="approved"||!c.enabled} onClick={()=>act({action:"channel_test",channel_id:c.id},"Test delivery recorded.")}>Test delivery</button>
     {latest&&<button disabled={busy||c.status!=="approved"||!c.enabled} onClick={()=>act({action:"deliver",channel_id:c.id,id:latest.id},"Latest brief delivery recorded.")}><Send size={15}/> Send latest brief</button>}
     <button disabled={busy} onClick={()=>act({action:"channel_toggle",channel_id:c.id,enabled:!c.enabled},c.enabled?"Channel disabled.":"Channel enabled.")}>{c.enabled?"Disable":"Enable"}</button>
     <button disabled={busy} onClick={()=>act({action:"channel_delete",channel_id:c.id},"Channel deleted.")}><Trash2 size={15}/> Delete</button>
    </div>}
   </article>)}
   {!(data.channels||[]).length&&<p>No delivery channels yet.</p>}
   </div>
   {!!(data.deliveries||[]).length&&<div className="wb-deliveries"><strong>Delivery history</strong>
    {(data.deliveries||[]).slice(0,10).map(d=><div className="row wrap wb-delivery" key={d.id}>
     <span className={"wb-pill "+(d.status==="sent"?"wb-ok":d.status==="failed"?"wb-bad":"wb-warn")}>{words(d.status)}</span>
     <span>#{d.id} {d.channel_name} · {d.kind} · {d.trigger}{d.brief_id?` · brief #${d.brief_id}`:""} · attempts {d.attempts}</span>
     <small>{fmtDate(d.sent_at||d.created_at)}{d.error?` · ${d.error}`:""}{d.next_retry_at&&d.status==="failed"?` · retry ${fmtDate(d.next_retry_at)}`:""}</small>
     {data.admin&&d.status==="failed"&&d.attempts<5&&<button disabled={busy} onClick={()=>act({action:"delivery_retry",delivery_id:d.id},"Delivery retried.")}>Retry</button>}
    </div>)}
   </div>}
  </FormCard>
  {!briefs.length&&<article className="card empty-state"><strong>No briefs yet.</strong>
   <p>Generate one above — it reads whatever modules already hold records
    and says so where a module is empty.</p></article>}
  {visible.map(b=>{const d=b.detail||{},h=d.health||{};
   return <article className="card stack wb-card" key={b.id}>
   <div className="row wrap"><strong>Brief #{b.id}</strong>{b.unread&&<span className="wb-pill wb-warn">unread</span>}
    <span className={"wb-pill "+lvlClass(h.level==="healthy"?"ok":
      h.level==="watch"?"medium":"critical")}>
     health {h.score}/100 · {String(h.level||"").replace("_"," ")}</span>
    <span className="wb-pill">{b.source}{b.model?` · ${b.model}`:""}</span>
    <span className="wb-pill">{b.cadence} · last {count(b.window_days, "day(s)")} · {b.language==="km"?"ខ្មែរ":"English"}</span>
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
     href={`/api/operations/weekly-brief?format=md&id=${b.id}&language=${b.language}`}>
     <Download size={15}/> Markdown</a>
    <a className="button" download
     href={`/api/operations/weekly-brief?format=json&id=${b.id}`}>
     <Download size={15}/> JSON</a>
    {b.unread&&<button disabled={busy} onClick={()=>act(
      {action:"read",id:b.id},"Brief marked read.")}>
      <MailOpen size={15}/> Mark read</button>}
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
