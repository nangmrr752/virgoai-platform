import { many, words } from "../text.mjs";
import { fmtDate, fmtStamp } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {Radar,Upload,RefreshCw,Play,Clock3,ShieldAlert,Sparkles,Search} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";
const sevClass=s=>s==="critical"?"an-bad":s==="high"||s==="medium"?"an-warn":"an-ok";
export function LogAnomaly({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),[query,setQuery]=useState(""),[filter,setFilter]=useState("all"),
  [form,setForm]=useState({name:"app-logs",kind:"application",content:"",use_ai:true,retention_days:30}),
  [sched,setSched]=useState({name:"attack-scan",cadence_minutes:15,window_hours:24,correlation_minutes:60,min_confidence:60,create_incidents:true,use_ai:false,enabled:true}),
  [response,setResponse]=useState({chain_id:"",response_action:"block_ip",target:"",reason:""});
 async function load(){try{setData(await api("operations/log-anomaly"));}
  catch(e){warn(e.message);setData({chains:[],runs:[],schedules:[],sources:[],responses:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/log-anomaly",body);
   if(r.chains)setData(r);say(msg+(r.scan_summary?` ${r.scan_summary}.`:""));return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading log anomaly correlation…</p>;
 const s=data.summary||{},chains=data.chains||[],runs=data.runs||[];
 const f=(k,v)=>setForm({...form,[k]:v}),sf=(k,v)=>setSched({...sched,[k]:v}),
  rf=(k,v)=>setResponse({...response,[k]:v});
 async function onFile(e){const file=e.target.files?.[0];if(!file)return;
  f("content",await file.text());if(!form.name)f("name",file.name.replace(/\.[^.]+$/,""));}
 const visible=chains.filter(c=>(filter==="all"||c.severity===filter||
   (filter==="cross"&&(c.kinds||[]).length>=2)||c.status===filter)&&
  (!query||JSON.stringify(c).toLowerCase().includes(query.toLowerCase())));
 return <section className="stack alert-noise log-anomaly">
  <PageIntro note="app + network + security">Scheduled auto-scan of Connector Hub events (syslog, webhook and
   vendor tools) plus pasted/uploaded JSON, NDJSON, CSV, syslog, CEF and LEEF.
   Deterministic baselines and exploit signatures correlate the same IP, user,
   device, session and asset into attack chains with confidence and MITRE
   ATT&CK mapping. Secrets are redacted, retention is capped, incidents are
   deduped, and response actions are approval-only — Virgo never auto-blocks.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="an-pill">{count(s.events||0, "stored event(s)")}</span>
   <span className="an-pill">app {s.application||0}</span>
   <span className="an-pill">network {s.network||0}</span>
   <span className="an-pill">security {s.security||0}</span>
   <span className={"an-pill "+(s.critical?"an-bad":"an-ok")}>{count(s.critical||0, "critical chain(s)")}</span>
   <span className={"an-pill "+(s.high?"an-warn":"an-ok")}>{s.high||0} high</span>
   <span className="an-pill">{s.cross_source||0} cross-source</span>
   <span className="an-pill">worst confidence {s.worst_confidence||0}/100</span>
   <span className="an-pill">{count(s.schedules||0, "schedule(s) on")}</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   <button disabled={busy} onClick={()=>act({action:"run_now",use_ai:form.use_ai},"Scan complete.")}>
    <Play size={15}/> Scan now</button>
  </StatBar>
  <FormCard title="Ingest logs" open={!chains.length}>
   
   <div className="fields">
    <label className="field"><span>Source name</span><input value={form.name} placeholder="Source name"
     style={{flex:1,minWidth:170}} onChange={e=>f("name",e.target.value)}/></label>
    <label className="field"><span>Log kind</span><select value={form.kind} onChange={e=>f("kind",e.target.value)}>
     <option value="application">Application</option><option value="network">Network</option>
     <option value="security">Security tool</option></select></label>
    <label>Retention days <input type="number" min="1" max="365" value={form.retention_days}
     onChange={e=>f("retention_days",Number(e.target.value))}/></label>
    <label className="an-file"><Upload size={15}/> Upload
     <input type="file" accept=".json,.ndjson,.csv,.log,.txt,.cef,.leef" hidden onChange={onFile}/></label>
    <label className="row"><input type="checkbox" checked={form.use_ai}
     onChange={e=>f("use_ai",e.target.checked)}/><Sparkles size={15}/> AI summary</label>
   </div>
   <label className="field"><span>Log content</span><textarea rows={6} value={form.content} placeholder={'Paste application, network or security logs…\n{"timestamp":"2026-12-25T10:00:00Z","source_ip":"203.0.113.7","user":"alice","message":"Failed password"}'}
    onChange={e=>f("content",e.target.value)}/></label>
   <div className="row wrap">
    <button disabled={busy||!form.content} onClick={async()=>{
      const r=await act({action:"ingest",...form},"Logs ingested and scanned.");
      if(r)f("content","");}}><Radar size={15}/> Ingest + scan</button>
    <button disabled={busy} onClick={()=>act({action:"sample",use_ai:form.use_ai},
      "Sample cross-source attack scanned.")}>Sample attack</button>
    <small>Max 1 MB · 5,000 events per ingest · 20,000 retained per workspace</small>
   </div>
  </FormCard>
  <FormCard title="Scheduled auto-scan" note="atomic claim · no double-run">
   
   <div className="fields">
    <label className="field"><span>Schedule name</span><input value={sched.name} onChange={e=>sf("name",e.target.value)}/></label>
    <label>Every minutes <input type="number" min="5" max="10080" value={sched.cadence_minutes}
     onChange={e=>sf("cadence_minutes",Number(e.target.value))}/></label>
    <label>Window hours <input type="number" min="1" max="720" value={sched.window_hours}
     onChange={e=>sf("window_hours",Number(e.target.value))}/></label>
    <label>Correlation minutes <input type="number" min="5" max="1440" value={sched.correlation_minutes}
     onChange={e=>sf("correlation_minutes",Number(e.target.value))}/></label>
    <label>Incident confidence <input type="number" min="1" max="100" value={sched.min_confidence}
     onChange={e=>sf("min_confidence",Number(e.target.value))}/></label>
    <label className="row"><input type="checkbox" checked={sched.create_incidents}
     onChange={e=>sf("create_incidents",e.target.checked)}/> Create incidents + notify</label>
    <label className="row"><input type="checkbox" checked={sched.use_ai}
     onChange={e=>sf("use_ai",e.target.checked)}/> AI summary</label>
    <button disabled={busy||!sched.name} onClick={()=>act({action:"schedule",...sched},
      "Schedule saved.")}>Save schedule</button>
   </div>
   {(data.schedules||[]).map(x=><div className="row wrap" key={x.id}>
    <strong>{x.name}</strong><span className={"an-pill "+(x.enabled?"an-ok":"an-off")}>
     {x.enabled?"enabled":"disabled"}</span>
    <span className="an-pill">every {x.cadence_minutes}m</span>
    <span className="an-pill">window {x.window_hours}h</span>
    <span className="an-pill">next {fmtDate(x.next_run_at||"")}</span>
    {x.last_summary&&<small>{x.last_summary}</small>}
    <button disabled={busy} onClick={()=>act({action:"schedule_run",id:x.id},"Scheduled scan run complete.")}>Run</button>
    <button disabled={busy} onClick={()=>act({action:"schedule_toggle",id:x.id},"Schedule updated.")}>
     {x.enabled?"Disable":"Enable"}</button>
   </div>)}
   {!data.schedules?.length&&<small>No schedule yet. Save one to auto-scan connector and stored logs.</small>}
  </FormCard>
  {!!runs.length&&<article className="card stack an-card">
   <strong>Latest scan</strong>
   <div className="row wrap"><span className="an-pill">{runs[0].trigger}</span>
    <span className="an-pill">{runs[0].summary?.events||0} events</span>
    <span className="an-pill">{runs[0].summary?.chains||0} chains</span>
    <span className="an-pill">summary {runs[0].source}{runs[0].model?` · ${runs[0].model}`:""}</span>
    {runs[0].diff&&<span className="an-pill">diff +{runs[0].diff.counts.added} new ·
     {runs[0].diff.counts.escalated} escalated · {runs[0].diff.counts.gone} gone</span>}
   </div>
   {runs[0].summary_text&&<p className="an-summary">{runs[0].summary_text}</p>}
   <small>History: {runs.slice(0,6).map(r=>`${fmtDate(r.created_at)} ${r.trigger} ${many(r.summary?.chains||0, "chain(s)")}`).join(" · ")}</small>
  </article>}
  {!!chains.length&&<div className="row wrap an-filter"><Search size={15}/>
   <input value={query} placeholder="Search IP, user, asset, MITRE…" aria-label="Search attack chains"
    style={{flex:1,minWidth:180}} onChange={e=>setQuery(e.target.value)}/>
   <select value={filter} aria-label="Chain filter" onChange={e=>setFilter(e.target.value)}>
    <option value="all">All chains</option><option value="critical">Critical</option>
    <option value="high">High</option><option value="cross">Cross-source</option>
    <option value="open">Open</option><option value="resolved">Resolved</option></select>
  </div>}
  {!chains.length&&<article className="card empty-state"><strong>No attack chains yet.</strong>
   <p>Load the sample attack, ingest logs, or scan Connector Hub events.</p></article>}
  {visible.map(c=><article className={"card stack an-card la-chain "+c.severity} key={c.id}>
   <div className="row wrap"><ShieldAlert/><strong>{c.title}</strong>
    <span className={"an-pill "+sevClass(c.severity)}>{c.severity}</span>
    <span className="an-pill">confidence {c.confidence}/100</span>
    <span className="an-pill">{(c.kinds||[]).join(" + ")}</span>
    <span className="an-pill">{count(c.event_count, "event(s)")}</span>
    <span className="an-pill">{words(c.status)}</span>
    {c.incident_id&&<span className="an-pill an-warn">incident #{c.incident_id}</span>}
   </div>
   <div className="an-riskbar"><i className={sevClass(c.severity)}
    style={{width:c.confidence+"%"}}/></div>
   <small>Why: {(c.reasons||[]).join(" · ")}</small>
   <div className="row wrap">
    {(c.mitre||[]).map(m=><span className="an-pill" key={m}>{m}</span>)}
   </div>
   <small>Entities: {Object.entries(c.entities||{}).filter(([,v])=>v.length)
     .map(([k,v])=>`${k}: ${v.join(", ")}`).join(" · ")||"—"}</small>
   <div className="la-timeline">
    {(c.timeline||[]).slice(0,20).map((e,i)=><div className="la-event" key={i}>
     <small>{fmtStamp(e.at)}</small>
     <span className="an-pill">{e.kind}{e.service?` · ${e.service}`:""}</span>
     <span><code>{e.message}</code>
      {!!e.signals?.length&&<small> — {e.signals.join(", ")}</small>}</span>
    </div>)}
   </div>
   <div className="row wrap">
    <button disabled={busy} onClick={()=>act({action:"chain_status",id:c.id,status:"acknowledged"},"Chain acknowledged.")}>Acknowledge</button>
    <button disabled={busy} onClick={()=>act({action:"chain_status",id:c.id,status:"resolved"},"Chain resolved.")}>Resolve</button>
    <button disabled={busy} onClick={()=>{rf("chain_id",c.id);
      rf("target",c.entities?.ips?.[0]||c.entities?.users?.[0]||"");}}>Propose response</button>
   </div>
  </article>)}
  <FormCard title="Approval-only response">
   
   <small>Propose block/disable/isolate/WAF/revoke. A different administrator
    approves; approval records intent only and Virgo does not execute it.</small>
   <div className="fields">
    <label className="field"><span>Response chain</span><select value={response.chain_id} onChange={e=>rf("chain_id",e.target.value)}>
     <option value="">Select chain</option>
     {chains.map(c=><option value={c.id} key={c.id}>{c.title}</option>)}</select></label>
    <label className="field"><span>Response action</span><select value={response.response_action} onChange={e=>rf("response_action",e.target.value)}>
     <option value="block_ip">Block IP</option><option value="disable_user">Disable user</option>
     <option value="isolate_device">Isolate device</option><option value="waf_rule">WAF rule</option>
     <option value="revoke_sessions">Revoke sessions</option></select></label>
    <label className="field"><span>Response target</span><input value={response.target} placeholder="Target IP / user / device" onChange={e=>rf("target",e.target.value)}/></label>
    <label className="field"><span>Response reason</span><input value={response.reason} placeholder="Written reason (10+ chars)" style={{flex:1,minWidth:200}}
     onChange={e=>rf("reason",e.target.value)}/></label>
    <button disabled={busy||!response.chain_id||!response.target||response.reason.length<10}
     onClick={()=>act({action:"response_propose",...response,chain_id:Number(response.chain_id)},
      "Response proposed for approval.")}>Propose</button>
   </div>
   {(data.responses||[]).map(r=><div className="row wrap" key={r.id}>
    <span className="an-pill">{words(r.action)}</span><strong>{r.target}</strong>
    <span className={"an-pill "+(r.status==="pending"?"an-warn":"an-ok")}>{words(r.status)}</span>
    <small>{r.chain_title} · {r.reason}</small>
    {data.admin&&r.status==="pending"&&<>
     <button disabled={busy} onClick={()=>act({action:"response_decide",id:r.id,approve:true},
      "Response approved, not executed.")}>Approve (not executed)</button>
     <button disabled={busy} onClick={()=>act({action:"response_decide",id:r.id,approve:false},
      "Response rejected.")}>Reject</button></>}
   </div>)}
  </FormCard>
 </section>;
}
