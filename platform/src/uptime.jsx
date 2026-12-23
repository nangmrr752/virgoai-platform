import React,{useEffect,useState} from "react";
import {Activity,Plus,RefreshCw,Archive,RotateCcw,Pause,Play,Globe} from "lucide-react";
import "./uptime.css";
const KINDS=["http","tcp","dns"];
const pct=v=>v==null?"—":v.toFixed(2)+"%";
export function Uptime({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),
  [form,setForm]=useState({name:"",kind:"http",target:"https://",
   region:"ap-southeast",interval_minutes:5,failure_threshold:2,
   expected_status:"",keyword:"",owner:"",criticality:"high"});
 async function load(){try{setData(await api("operations/uptime"));}
  catch(e){warn(e.message);setData({monitors:[],regions:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/uptime",body);
   if(r.monitors)setData(r);
   if(r.check)say(`Check: ${r.check.status.toUpperCase()} in ${r.check.latency_ms}ms`+
    (r.check.error?` — ${r.check.error}`:"")+
    (r.incidents_created?" · incident raised":"")+
    (r.resolved?" · incident auto-resolved":""));
   else if(body.action==="check_all")say(`Sweep: ${r.up} up, ${r.down} down`+
    (r.incidents_created?`, ${r.incidents_created} incident(s) raised`:"")+
    (r.resolved?`, ${r.resolved} auto-resolved`:""));
   else say(msg);return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading uptime monitors…</p>;
 const monitors=data.monitors||[],s=data.summary||{},regions=data.regions||[];
 const f=(k,v)=>setForm({...form,[k]:v});
 return <section className="stack uptime">
  <div className="row wrap"><Activity/><h2>Uptime</h2>
   <span className="up-badge">Synthetic checks · SSRF-safe</span></div>
  <small>HTTP, TCP and DNS monitors checked from this Virgo server on
   their interval, with latency history, 24h/7d/30d uptime and deduped
   incidents after consecutive failures (auto-resolved on recovery
   while unassigned). Region is an operator label for grouping until
   external runners exist. Private/reserved targets are refused.</small>
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <div className="row wrap">
   <span className="up-pill">{s.total||0} monitors</span>
   <span className="up-pill up-ok">{s.up||0} up</span>
   <span className="up-pill up-bad">{s.down||0} down</span>
   <span className="up-pill up-warn">{s.unknown||0} unchecked</span>
   <span className="up-pill up-off">{s.paused||0} paused</span>
   <span className="up-pill">7d uptime {pct(s.avg_uptime_7d)}</span>
   <span className="up-pill"><Globe size={12}/> {s.regions||0} region(s)</span>
   <button disabled={busy} onClick={()=>act({action:"check_all"},"Sweep done.")}>
    <Play size={15}/> Check all now</button>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
  </div>
  <article className="card stack up-card">
   <strong>New monitor</strong>
   <div className="row wrap">
    <input value={form.name} placeholder="Name e.g. Storefront" aria-label="Monitor name"
     style={{flex:1,minWidth:160}} onChange={e=>f("name",e.target.value)}/>
    <select value={form.kind} aria-label="Kind" onChange={e=>f("kind",e.target.value)}>
     {KINDS.map(k=><option key={k} value={k}>{k.toUpperCase()}</option>)}</select>
    <input value={form.target} aria-label="Target" style={{flex:2,minWidth:220}}
     placeholder="https://app.example.com/health · host:port · domain"
     onChange={e=>f("target",e.target.value)}/>
    <select value={form.region} aria-label="Region"
     onChange={e=>f("region",e.target.value)}>
     {regions.map(r=><option key={r} value={r}>{r}</option>)}</select>
   </div>
   <div className="row wrap">
    <label>Every <input type="number" min="1" value={form.interval_minutes}
     aria-label="Interval minutes" style={{width:70}}
     onChange={e=>f("interval_minutes",Number(e.target.value))}/> min</label>
    <label>Incident after <input type="number" min="1" max="10"
     value={form.failure_threshold} aria-label="Failure threshold" style={{width:60}}
     onChange={e=>f("failure_threshold",Number(e.target.value))}/> failures</label>
    {form.kind==="http"&&<>
     <input value={form.expected_status} placeholder="Expected HTTP (blank 2xx-3xx)"
      aria-label="Expected status" style={{width:190}}
      onChange={e=>f("expected_status",e.target.value)}/>
     <input value={form.keyword} placeholder="Keyword in body (optional)"
      aria-label="Keyword" onChange={e=>f("keyword",e.target.value)}/></>}
    <input value={form.owner} placeholder="Owner" aria-label="Owner"
     onChange={e=>f("owner",e.target.value)}/>
    <select value={form.criticality} aria-label="Criticality"
     onChange={e=>f("criticality",e.target.value)}>
     {["low","medium","high","critical"].map(c=><option key={c} value={c}>{c}</option>)}
    </select>
    <button disabled={busy||!form.name}
     onClick={async()=>{await act({action:"create",monitor:form},"Monitor created.");
      setForm({...form,name:""});}}><Plus size={15}/> Create monitor</button>
    <button disabled={busy} onClick={()=>act({action:"sample"},
     "Sample monitors loaded — run Check all.")}>Sample monitors</button>
   </div>
  </article>
  {!monitors.length&&<article className="card"><strong>No monitors yet.</strong>
   <p>Create one above, or load the sample monitors.</p></article>}
  {monitors.map(m=>{const d=m.detail,st=m.stats||{};
   const state=m.status!=="active"?m.status:(m.last?m.last.status:"unchecked");
   return <article className="card stack up-card" key={m.id}>
   <div className="row wrap"><strong>{m.name}</strong>
    <span className={"up-pill "+(state==="up"?"up-ok":state==="down"?"up-bad":
     state==="unchecked"?"up-warn":"up-off")}>{state.toUpperCase()}</span>
    <span className="up-pill">{d.kind.toUpperCase()}</span>
    <span className="up-pill"><Globe size={12}/> {d.region}</span>
    <span className="up-pill">every {d.interval_minutes}m</span>
    <span className="up-pill">{d.criticality}</span>
    {d.owner&&<span className="up-pill">owner {d.owner}</span>}
    {m.last&&<span className="up-pill">{m.last.latency_ms??"—"}ms
     {m.last.source==="manual"?" · manual":""}</span>}
   </div>
   <small style={{wordBreak:"break-all"}}>{d.target}
    {m.last?.detail?.error?` — ${m.last.detail.error}`:""}
    {m.last?` · last checked ${String(m.last.checked_at).slice(0,16).replace("T"," ")}`:""}</small>
   <div className="row wrap" style={{alignItems:"center"}}>
    <div className="up-spark" aria-label="Recent checks">
     {(m.spark||[]).map((x,i)=><i key={i} className={x==="down"?"down":""}/>)}
     {!(m.spark||[]).length&&<small>No checks yet</small>}
    </div>
    <div className="up-bar"><i style={{width:(st.d7?.uptime_pct??0)+"%"}}/></div>
    <small>24h {pct(st.h24?.uptime_pct)} · 7d {pct(st.d7?.uptime_pct)} ·
     {" "}30d {pct(st.d30?.uptime_pct)} · avg {st.avg_latency_ms??"—"}ms ·
     {" "}p95 {st.p95_latency_ms??"—"}ms · {st.total||0} checks
     {st.consecutive_failures?` · ${st.consecutive_failures} consecutive failure(s)`:""}</small>
   </div>
   {!!m.history?.length&&<small>{m.history.slice(0,6).map((h,i)=>
    `${h.status}${h.latency_ms!=null?" "+h.latency_ms+"ms":""}`+
    `${h.source==="manual"?" (manual)":""}`).join(" · ")}</small>}
   <div className="row wrap">
    {m.status==="active"&&<button disabled={busy}
     onClick={()=>act({action:"check",id:m.id},"Checked.")}>
     <Play size={15}/> Check now</button>}
    {m.status==="active"&&<button disabled={busy}
     onClick={()=>act({action:"pause",id:m.id},"Paused.")}>
     <Pause size={15}/> Pause</button>}
    {m.status==="paused"&&<button disabled={busy}
     onClick={()=>act({action:"resume",id:m.id},"Resumed.")}>
     <Play size={15}/> Resume</button>}
    {data.admin&&(m.status==="archived"
     ?<button disabled={busy} onClick={()=>act({action:"restore",id:m.id},"Restored.")}>
       <RotateCcw size={15}/> Restore</button>
     :<button disabled={busy} onClick={()=>act({action:"archive",id:m.id},"Archived.")}>
       <Archive size={15}/> Archive</button>)}
   </div>
  </article>;})}
 </section>;
}
