import { many } from "../text.mjs";
import { fmtDate } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {Route,Plus,RefreshCw,Archive,RotateCcw,Pause,Play,Trash2,Check,X,Minus} from "lucide-react";
import "./journeys.css";
const METHODS=["GET","POST","PUT","PATCH","DELETE","HEAD"];
const pct=v=>v==null?"—":v.toFixed(2)+"%";
const blankStep=()=>({name:"",method:"GET",path:"/",expect_status:"",
 keyword:"",json_path:"",expect_value:"",max_latency_ms:"",body:"",
 extract_text:""});
function parseExtract(text){
 const out={};
 for(const line of String(text||"").split("\n")){
  const m=line.trim().match(/^([a-zA-Z_]\w*)\s*=\s*(.+)$/);
  if(m)out[m[1]]=m[2].trim();
 }
 return out;
}
export function Journeys({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),
  [form,setForm]=useState({name:"",base_url:"https://",interval_minutes:15,
   failure_threshold:2,owner:"",criticality:"high",steps:[blankStep()]});
 async function load(){try{setData(await api("operations/journeys"));}
  catch(e){warn(e.message);setData({journeys:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/journeys",body);
   if(r.journeys)setData(r);
   if(r.run)say(`Run: ${r.run.status.toUpperCase()} in ${r.run.latency_ms}ms`+
    (r.run.error?` — ${r.run.error}`:"")+
    (r.incidents_created?" · incident raised":"")+
    (r.resolved?" · incident auto-resolved":""));
   else if(body.action==="run_all")say(`Sweep: ${r.up} up, ${r.down} down`+
    (r.incidents_created?`, ${many(r.incidents_created, "incident(s)")} raised`:"")+
    (r.resolved?`, ${r.resolved} auto-resolved`:""));
   else say(msg);return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading journeys…</p>;
 const journeys=data.journeys||[],s=data.summary||{};
 const f=(k,v)=>setForm({...form,[k]:v});
 const sf=(i,k,v)=>setForm({...form,steps:form.steps.map((x,j)=>
  j===i?{...x,[k]:v}:x)});
 async function create(){
  const steps=form.steps.map(x=>({name:x.name,method:x.method,path:x.path,
   expect_status:x.expect_status||null,keyword:x.keyword,
   json_path:x.json_path,expect_value:x.expect_value,
   max_latency_ms:x.max_latency_ms||null,body:x.body,
   extract:parseExtract(x.extract_text)}));
  const r=await act({action:"create",journey:{...form,steps}},"Journey created.");
  if(r)setForm({...form,name:"",steps:[blankStep()]});
 }
 return <section className="stack journeys">
  <PageIntro note="Multi-step synthetics · SSRF-safe">Ordered HTTP journeys (login → browse → checkout-shaped flows)
   with per-step assertions — status, body keyword, JSON path value,
   latency budget — variable extraction (<code>{"{{var}}"}</code>) and
   cookie carry-over between steps. A failed step stops the journey;
   later steps are marked skipped. Incidents open after consecutive
   failed runs and auto-resolve on recovery while unassigned.
   HTTP-level only: no JavaScript runs, and no credentials are stored —
   use a dedicated synthetic account's public flow or token-free checks.
   Private/reserved targets are refused.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="jr-pill">{s.total||0} journeys</span>
   <span className="jr-pill jr-ok">{s.up||0} up</span>
   <span className="jr-pill jr-bad">{s.down||0} down</span>
   <span className="jr-pill jr-warn">{s.unknown||0} unchecked</span>
   <span className="jr-pill jr-off">{s.paused||0} paused</span>
   <span className="jr-pill">7d success {pct(s.avg_uptime_7d)}</span>
   <button disabled={busy} onClick={()=>act({action:"run_all"},"Sweep done.")}>
    <Play size={15}/> Run all now</button>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
  </StatBar>
  <FormCard title="New journey" open={!journeys.length}>
   
   <div className="fields">
    <label className="field"><span>Journey name</span><input value={form.name} placeholder="Name e.g. Storefront checkout" style={{flex:1,minWidth:180}}
     onChange={e=>f("name",e.target.value)}/></label>
    <label className="field"><span>Base URL</span><input value={form.base_url} style={{flex:2,minWidth:220}} placeholder="https://app.example.com"
     onChange={e=>f("base_url",e.target.value)}/></label>
    <label className="field"><span>Owner</span><input value={form.owner} placeholder="Owner" onChange={e=>f("owner",e.target.value)}/></label>
    <label className="field"><span>Criticality</span><select value={form.criticality} onChange={e=>f("criticality",e.target.value)}>
     {["low","medium","high","critical"].map(c=><option key={c} value={c}>{c}</option>)}
    </select></label>
   </div>
   <div className="row wrap">
    <label>Every <input type="number" min="1" value={form.interval_minutes}
     aria-label="Interval minutes" style={{width:70}}
     onChange={e=>f("interval_minutes",Number(e.target.value))}/> min</label>
    <label>Incident after <input type="number" min="1" max="10"
     value={form.failure_threshold} aria-label="Failure threshold" style={{width:60}}
     onChange={e=>f("failure_threshold",Number(e.target.value))}/> failed runs</label>
   </div>
   {form.steps.map((x,i)=><div className="jr-form-step stack" key={i}>
    <div className="row"><strong>Step {i+1}</strong>{form.steps.length>1&&<button disabled={busy} aria-label={`Remove step ${i+1}`}
      onClick={()=>setForm({...form,steps:form.steps.filter((_,j)=>j!==i)})}>
      <Trash2 size={15}/></button>}</div>
    <div className="fields">
     <label className="field"><span>Step name</span><input value={x.name} placeholder="Step name" aria-label={`Step ${i+1} name`}
       onChange={e=>sf(i,"name",e.target.value)}/></label>
     <label className="field"><span>Method</span><select value={x.method} aria-label={`Step ${i+1} method`}
      onChange={e=>sf(i,"method",e.target.value)}>
      {METHODS.map(m=><option key={m} value={m}>{m}</option>)}</select></label>
     <label className="field"><span>Path</span><input value={x.path} aria-label={`Step ${i+1} path`}
       placeholder="/login · /api/orders/{{id}}"
      onChange={e=>sf(i,"path",e.target.value)}/></label>
     
     <label className="field"><span>Expected status</span><input value={x.expect_status} placeholder="Expected HTTP (blank 2xx-3xx)"
      aria-label={`Step ${i+1} expected status`} 
      onChange={e=>sf(i,"expect_status",e.target.value)}/></label>
     <label className="field"><span>Keyword in body</span><input value={x.keyword} placeholder="Keyword in body"
      aria-label={`Step ${i+1} keyword`}
      onChange={e=>sf(i,"keyword",e.target.value)}/></label>
     <label className="field"><span>JSON path</span><input value={x.json_path} placeholder="JSON path e.g. data.id"
      aria-label={`Step ${i+1} JSON path`}
      onChange={e=>sf(i,"json_path",e.target.value)}/></label>
     <label className="field"><span>Expected value</span><input value={x.expect_value} placeholder="Expected value"
      aria-label={`Step ${i+1} expected value`}
      onChange={e=>sf(i,"expect_value",e.target.value)}/></label>
     <label className="field"><span>Max latency (ms)</span><input value={x.max_latency_ms} placeholder="Max latency ms"
      aria-label={`Step ${i+1} max latency`} 
      onChange={e=>sf(i,"max_latency_ms",e.target.value)}/></label>
    <label className="field"><span>Request body</span><textarea value={x.body} placeholder='Request body (JSON), {{var}} allowed'
      aria-label={`Step ${i+1} body`} rows={2} 
      onChange={e=>sf(i,"body",e.target.value)}/></label>
     <label className="field"><span>Extract variables</span><textarea value={x.extract_text} rows={2} 
      placeholder={"Extract variables, one per line:\nid = data.id"}
      aria-label={`Step ${i+1} extract`}
      onChange={e=>sf(i,"extract_text",e.target.value)}/></label>
    </div>
   </div>)}
   <div className="row wrap">
    <button disabled={busy||form.steps.length>=10}
     onClick={()=>setForm({...form,steps:[...form.steps,blankStep()]})}>
     <Plus size={15}/> Add step</button>
    <button disabled={busy||!form.name} onClick={create}>
     <Plus size={15}/> Create journey</button>
    <button disabled={busy} onClick={()=>act({action:"sample"},
     "Sample journey loaded — run it.")}>Sample journey</button>
   </div>
  </FormCard>
  {!journeys.length&&<article className="card empty-state"><strong>No journeys yet.</strong>
   <p>Create one above, or load the sample journey.</p></article>}
  {journeys.map(j=>{const d=j.detail,st=j.stats||{};
   const state=j.status!=="active"?j.status:(j.last?j.last.status:"unchecked");
   const lastSteps=j.last?.detail?.steps||[];
   return <article className="card stack jr-card" key={j.id}>
   <div className="row wrap"><strong>{j.name}</strong>
    <span className={"jr-pill "+(state==="up"?"jr-ok":state==="down"?"jr-bad":
     state==="unchecked"?"jr-warn":"jr-off")}>{state.toUpperCase()}</span>
    <span className="jr-pill">{count(d.steps.length, "step(s)")}</span>
    <span className="jr-pill">every {d.interval_minutes}m</span>
    <span className="jr-pill">{d.criticality}</span>
    {d.owner&&<span className="jr-pill">owner {d.owner}</span>}
    {j.last&&<span className="jr-pill">{j.last.latency_ms??"—"}ms total</span>}
   </div>
   <small style={{wordBreak:"break-all"}}>{d.base_url}
    {j.last?.detail?.error?` — ${j.last.detail.error}`:""}
    {j.last?` · last run ${fmtDate(j.last.checked_at)}`:""}</small>
   <div className="row wrap" style={{alignItems:"center"}}>
    <div className="jr-spark" role="img" aria-label="Recent runs">
     {(j.spark||[]).map((x,i)=><i key={i} className={x==="down"?"down":""}/>)}
     {!(j.spark||[]).length&&<small>No runs yet</small>}
    </div>
    <small>24h {pct(st.h24?.uptime_pct)} · 7d {pct(st.d7?.uptime_pct)} ·
     {" "}30d {pct(st.d30?.uptime_pct)} · avg {st.avg_latency_ms??"—"}ms ·
     {" "}p95 {st.p95_latency_ms??"—"}ms · {st.total||0} runs
     {st.consecutive_failures?` · ${many(st.consecutive_failures, "consecutive failure(s)")}`:""}</small>
   </div>
   {!!lastSteps.length&&<div className="jr-steps">
    {lastSteps.map((x,i)=><div className={"jr-step "+x.status} key={i}>
     {x.status==="passed"?<Check size={15}/>:x.status==="failed"?<X size={15}/>:<Minus size={15}/>}
     <strong>{x.name}</strong>
     <span className="jr-pill">{(x.method && x.method!=="UNDEFINED")?x.method:"GET"} {x.path}</span>
     {x.status_code&&<span className="jr-pill">HTTP {x.status_code}</span>}
     {x.latency_ms!=null&&<span className="jr-pill">{x.latency_ms}ms</span>}
     {(x.assertions||[]).map((a,k)=><span key={k}
      className={"jr-assert"+(a.ok?"":" bad")}>{a.label}
      {a.detail?` (${a.detail})`:""}</span>)}
     {x.error&&<small>{x.error}</small>}
    </div>)}
   </div>}
   {!lastSteps.length&&<small>{d.steps.map(x=>`${x.method||"GET"} ${x.path}`).join(" → ")}</small>}
   <div className="row wrap">
    {j.status==="active"&&<button disabled={busy}
     onClick={()=>act({action:"run",id:j.id},"Ran.")}>
     <Play size={15}/> Run now</button>}
    {j.status==="active"&&<button disabled={busy}
     onClick={()=>act({action:"pause",id:j.id},"Paused.")}>
     <Pause size={15}/> Pause</button>}
    {j.status==="paused"&&<button disabled={busy}
     onClick={()=>act({action:"resume",id:j.id},"Resumed.")}>
     <Play size={15}/> Resume</button>}
    {data.admin&&(j.status==="archived"
     ?<button disabled={busy} onClick={()=>act({action:"restore",id:j.id},"Restored.")}>
       <RotateCcw size={15}/> Restore</button>
     :<button disabled={busy} onClick={()=>act({action:"archive",id:j.id},"Archived.")}>
       <Archive size={15}/> Archive</button>)}
   </div>
  </article>;})}
 </section>;
}
