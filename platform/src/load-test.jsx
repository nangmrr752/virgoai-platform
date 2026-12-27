import React,{useEffect,useState} from "react";
import {Copy,Download,Gauge,ShieldCheck,Trash2} from "lucide-react";
import "./ai-defense.css";import "./release-automation.css";import "./load-test.css";
export function LoadTest({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false),
 [scenario,setScenario]=useState("health"),[requests,setRequests]=useState("60"),
 [concurrency,setConcurrency]=useState("5"),[rps,setRps]=useState("20"),
 [p95,setP95]=useState("1000"),[errRate,setErrRate]=useState("1");
 async function load(){try{setData(await api("operations/load-test"));}
  catch(e){warn(e.message);setData({runs:[],scenarios:[]});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{setData(await api("operations/load-test",body));say(msg);}
  catch(e){warn(e.message);}finally{lock(false);}}
 function copy(text){
  navigator.clipboard?.writeText(text).then(()=>say("Report copied."),
   ()=>warn("Copy failed — select the text manually."));}
 function download(run){
  const blob=new Blob([run.report+"\n"],{type:"text/markdown"});
  const a=document.createElement("a");
  a.href=URL.createObjectURL(blob);
  a.download=`load-test-${run.scenario}-${run.id}.md`;a.click();
  URL.revokeObjectURL(a.href);}
 if(!data)return <p>Loading load test harness…</p>;
 const admin=data.admin,runs=data.runs||[],caps=data.caps||{};
 const chosen=(data.scenarios||[]).find(s=>s.key===scenario);
 return <section className="stack alert-noise log-anomaly ai-defense release-auto load-test">
  <div className="row wrap"><Gauge/><h2>Load test harness</h2>
   <span className="an-badge">local only · bounded · read only</span></div>
  <small>Run a safe, bounded load check against this server's own fixed
   local scenarios — health, session state, app shell, executor registry
   and vendor validation APIs. Arbitrary URLs are refused; caps are
   {caps.requests} requests, concurrency {caps.concurrency},
   {caps.rps} rps, {Math.round((caps.duration_ms||0)/1000)}s.
   This is a local capacity check, not a production load test.</small>
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  {!admin&&<small>Administrator required to run or delete load tests.</small>}
  <article className="rel-card">
   <h3>Run load test</h3>
   <div className="rel-form">
    <label>Scenario
     <select value={scenario} onChange={e=>setScenario(e.target.value)}>
      {(data.scenarios||[]).map(s=>
       <option key={s.key} value={s.key}>{s.label}</option>)}
     </select></label>
    <label>Requests
     <input value={requests} inputMode="numeric"
      onChange={e=>setRequests(e.target.value)}/></label>
    <label>Concurrency
     <input value={concurrency} inputMode="numeric"
      onChange={e=>setConcurrency(e.target.value)}/></label>
    <label>Rate cap (rps)
     <input value={rps} inputMode="numeric"
      onChange={e=>setRps(e.target.value)}/></label>
    <label>p95 threshold (ms)
     <input value={p95} inputMode="numeric"
      onChange={e=>setP95(e.target.value)}/></label>
    <label>Error rate threshold (%)
     <input value={errRate} inputMode="numeric"
      onChange={e=>setErrRate(e.target.value)}/></label>
   </div>
   {chosen&&<small><ShieldCheck size={13}/> {chosen.detail}
    {" "}Target is fixed: <code>GET {chosen.path}</code> on loopback.</small>}
   <div className="row wrap">
    <button disabled={busy||!admin} onClick={()=>act(
     {action:"run",scenario,requests:Number(requests),
      concurrency:Number(concurrency),rps:Number(rps),
      p95_ms:Number(p95),error_rate_pct:Number(errRate)},
     "Load test finished.")}>
     <Gauge size={15}/> {busy?"Running…":"Run load test"}</button>
   </div>
  </article>
  {!runs.length&&<p>No load test yet. Run a bounded local scenario above.</p>}
  {runs.map(run=>{const m=run.metrics||{};
   return <article key={run.id} className="rel-card">
    <div className="row wrap"><h3>{run.scenario}</h3>
     <span className={"an-pill "+(run.passed?"an-ok":"an-bad")}>
      {run.passed?"PASS":"FAIL"}</span>
     <span className="an-pill">p95 {m.p95_ms} ms</span>
     <span className="an-pill">{m.rps} rps</span>
     <span className="an-pill">errors {m.error_rate_pct}%</span>
     <span className="an-pill">{m.requests} requests</span>
    </div>
    <div className="load-metrics">
     {[["min",m.min_ms],["p50",m.p50_ms],["p95",m.p95_ms],
       ["p99",m.p99_ms],["max",m.max_ms],["avg",m.avg_ms]]
      .map(([k,v])=><div key={k}><small>{k} ms</small><strong>{v}</strong></div>)}
     <div><small>elapsed ms</small><strong>{m.elapsed_ms}</strong></div>
     <div><small>bytes</small><strong>{m.bytes}</strong></div>
    </div>
    <div className="row wrap">
     {(run.checks||[]).map(c=><span key={c.key}
      className={"an-pill "+(c.ok?"an-ok":"an-bad")} title={c.detail}>
      {c.ok?"✓":"✗"} {c.label}</span>)}
    </div>
    <div className="row wrap">
     <button disabled={busy} onClick={()=>download(run)}>
      <Download size={15}/> Download report</button>
     <button disabled={busy} onClick={()=>copy(run.report)}>
      <Copy size={15}/> Copy report</button>
     <button disabled={busy||!admin} onClick={()=>act(
      {action:"delete",id:run.id},"Load test report deleted.")}>
      <Trash2 size={15}/> Delete report</button>
    </div>
    <pre className="rel-pre">{run.report}</pre>
   </article>;})}
 </section>;}
