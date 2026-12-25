import React,{useEffect,useState} from "react";
import {Bot,Clock3,Play,RefreshCw,Search,ShieldAlert} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";import "./ai-defense.css";
const label=s=>String(s||"").replaceAll("_"," ");
export function AiDefense({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
  [note,say]=useState(""),[busy,lock]=useState(false),
  [query,setQuery]=useState(""),[filter,setFilter]=useState("all"),
  [sched,setSched]=useState({name:"ai-attacker-scan",cadence_minutes:15,
   window_hours:24,min_confidence:65,create_incidents:true,enabled:true});
 async function load(){try{setData(await api("operations/ai-defense"));}
  catch(e){warn(e.message);setData({actors:[],runs:[],schedules:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/ai-defense",body);
   if(r.actors)setData(r);say(msg+(r.scan_summary?` ${r.scan_summary}.`:""));return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading AI attacker detection…</p>;
 const s=data.summary||{},actors=data.actors||[],runs=data.runs||[];
 const sf=(k,v)=>setSched({...sched,[k]:v});
 const visible=actors.filter(a=>(filter==="all"||a.severity===filter||
   a.classification===filter||a.status===filter)&&
  (!query||JSON.stringify(a).toLowerCase().includes(query.toLowerCase())));
 return <section className="stack alert-noise log-anomaly ai-defense">
  <div className="row wrap"><Bot/><h2>AI attacker detection</h2>
   <span className="an-badge">defense vs AI agents</span></div>
  <small>Detects attacker AI-agent behaviour across application, network and
   security logs plus Connector Hub events: machine speed and cadence,
   systematic scanning, API/ID enumeration, prompt-injection and
   system-prompt extraction probes, tool/MCP probing, reasoning probes,
   credential testing and agent-framework fingerprints. Each actor gets a
   fingerprint, confidence, timeline, MITRE ATT&CK and OWASP LLM mapping.
   Triage only — verify authorization before blocking; Virgo never auto-blocks.</small>
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <div className="row wrap">
   <span className="an-pill">{s.stored_events||0} stored log event(s)</span>
   <span className={"an-pill "+(s.likely?"an-bad":"an-ok")}>{s.likely||0} likely AI agent(s)</span>
   <span className="an-pill an-warn">{s.possible||0} possible</span>
   <span className="an-pill">{s.critical||0} critical</span>
   <span className="an-pill">{s.high||0} high</span>
   <span className="an-pill">{s.cross_source||0} cross-source</span>
   <span className="an-pill">worst confidence {s.worst_confidence||0}/100</span>
   <span className="an-pill">{s.schedules||0} schedule(s) on</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   <button disabled={busy} onClick={()=>act({action:"run_now"},"Scan complete.")}>
    <Play size={15}/> Scan now</button>
   <button disabled={busy} onClick={()=>act({action:"sample"},
     "Sample AI-agent attack scanned.")}><Bot size={15}/> Sample AI attack</button>
  </div>
  <article className="card stack an-card">
   <div className="row wrap"><Clock3/><strong>Scheduled auto-scan</strong>
    <span className="an-pill">atomic claim · deduped incidents</span></div>
   <div className="row wrap">
    <input value={sched.name} aria-label="Schedule name"
     onChange={e=>sf("name",e.target.value)}/>
    <label>Every minutes <input type="number" min="5" max="10080"
     value={sched.cadence_minutes}
     onChange={e=>sf("cadence_minutes",Number(e.target.value))}/></label>
    <label>Window hours <input type="number" min="1" max="720"
     value={sched.window_hours}
     onChange={e=>sf("window_hours",Number(e.target.value))}/></label>
    <label>Incident confidence <input type="number" min="1" max="100"
     value={sched.min_confidence}
     onChange={e=>sf("min_confidence",Number(e.target.value))}/></label>
    <label className="row"><input type="checkbox" checked={sched.create_incidents}
     onChange={e=>sf("create_incidents",e.target.checked)}/> Create incidents + notify</label>
    <button disabled={busy||!sched.name}
     onClick={()=>act({action:"schedule",...sched},"Schedule saved.")}>Save schedule</button>
   </div>
   {(data.schedules||[]).map(x=><div className="row wrap" key={x.id}>
    <strong>{x.name}</strong>
    <span className={"an-pill "+(x.enabled?"an-ok":"an-off")}>{x.enabled?"enabled":"disabled"}</span>
    <span className="an-pill">every {x.cadence_minutes}m</span>
    <span className="an-pill">next {String(x.next_run_at||"").slice(0,16).replace("T"," ")}</span>
    {x.last_summary&&<small>{x.last_summary}</small>}
    <button disabled={busy} onClick={()=>act({action:"schedule_run",id:x.id},
      "Scheduled scan run complete.")}>Run</button>
    <button disabled={busy} onClick={()=>act({action:"schedule_toggle",id:x.id},
      "Schedule updated.")}>{x.enabled?"Disable":"Enable"}</button>
   </div>)}
   {!data.schedules?.length&&<small>No schedule yet. Save one to auto-scan
    stored logs and connector events for AI-agent attackers.</small>}
  </article>
  {!!runs.length&&<article className="card stack an-card">
   <strong>Latest scan</strong>
   <div className="row wrap"><span className="an-pill">{runs[0].trigger}</span>
    <span className="an-pill">{runs[0].summary?.events||0} events</span>
    <span className="an-pill">{runs[0].summary?.actors||0} suspicious actor(s)</span>
    <span className="an-pill">{runs[0].summary?.likely||0} likely AI agent</span>
    <span className="an-pill">level {runs[0].summary?.level||"quiet"}</span></div>
  </article>}
  <div className="row wrap an-filter">
   <Search size={15}/>
   <input value={query} aria-label="Search actors" placeholder="Search actor, signal, IP, path…"
    style={{flex:1,minWidth:180}} onChange={e=>setQuery(e.target.value)}/>
   <select value={filter} aria-label="Filter actors" onChange={e=>setFilter(e.target.value)}>
    <option value="all">All actors</option><option value="likely_ai_agent">Likely AI agent</option>
    <option value="possible_ai_agent">Possible AI agent</option>
    <option value="critical">Critical</option><option value="high">High</option>
    <option value="open">Open</option><option value="acknowledged">Acknowledged</option>
    <option value="resolved">Resolved</option></select>
  </div>
  {!visible.length&&<article className="card stack an-card">
   <strong><ShieldAlert size={16}/> No AI-agent attacker detected yet</strong>
   <small>Run “Sample AI attack” to see the detection, or ingest logs in
    Observe → Log anomaly / connect security tools, then scan.</small></article>}
  {visible.map(a=><article className={"card stack an-card ad-actor "+a.severity} key={a.id}>
   <div className="row wrap"><Bot/>
    <strong>Possible AI-agent attacker: {a.actor}</strong>
    <span className={"an-pill "+(a.severity==="critical"?"an-bad":
      a.severity==="high"?"an-warn":"an-ok")}>{a.severity}</span>
    <span className="an-pill">{label(a.classification)}</span>
    <span className="an-pill">{a.status}</span>
    {a.incident_id&&<span className="an-pill">incident #{a.incident_id}</span>}
   </div>
   <div className="row wrap"><span>Confidence {a.confidence}/100</span>
    <div className="ad-meter"><i style={{width:a.confidence+"%"}}/></div>
    <span className="an-pill">{a.event_count} event(s)</span>
    <span className="an-pill">peak {a.peak_per_minute}/min</span>
    {a.median_gap_ms!=null&&<span className="an-pill">median gap {a.median_gap_ms}ms</span>}
    <span className="an-pill">{a.distinct_paths} path(s)</span>
    <span className="an-pill">{(a.kinds||[]).join(" + ")}</span></div>
   <small>Fingerprint <code>{a.fingerprint}</code> · first {String(a.first_seen).slice(0,16).replace("T"," ")}
    · last {String(a.last_seen).slice(0,16).replace("T"," ")}</small>
   <div className="row wrap">{(a.reasons||[]).map(r=>
    <span className="an-pill an-warn" key={r}>{r}</span>)}</div>
   <div className="stack">
    {(a.signals||[]).map(sig=><div className="ad-signal" key={sig.kind}>
     <span><strong>{sig.label}</strong>{sig.count>1?` ×${sig.count}`:""}
      {" "}· {sig.mitre} · {sig.owasp}</span>
     {(sig.evidence||[]).map((ev,i)=><code key={i}>{ev}</code>)}
    </div>)}
   </div>
   <small><strong>MITRE:</strong> {(a.mitre||[]).join(", ")||"—"}<br/>
    <strong>OWASP LLM:</strong> {(a.owasp_llm||[]).join(", ")||"—"}<br/>
    <strong>Entities:</strong> {Object.entries(a.entities||{})
     .filter(([,v])=>v?.length).map(([k,v])=>`${k}: ${v.join(", ")}`).join(" · ")}</small>
   {!!a.timeline?.length&&<details><summary>Timeline ({a.timeline.length})</summary>
    <div className="la-timeline">{a.timeline.map((e,i)=>
     <div className="la-event" key={i}>
      <span>{String(e.at).slice(0,19).replace("T"," ")}</span>
      <span className="an-pill">{e.kind}</span>
      <code>{e.path?e.path+" · ":""}{e.message}
       {e.signals?.length?` [${e.signals.join(", ")}]`:""}</code>
     </div>)}</div></details>}
   <small><strong>Recommended:</strong> {(a.recommended||[]).join(" · ")}</small>
   <div className="row wrap">
    {["acknowledged","resolved","archived","open"].filter(x=>x!==a.status).map(x=>
     <button key={x} disabled={busy}
      onClick={()=>act({action:"actor_status",id:a.id,status:x},
       `Actor marked ${x}.`)}>Mark {x}</button>)}
   </div>
  </article>)}
 </section>;
}
