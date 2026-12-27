import React,{useEffect,useState} from "react";
import {FlaskConical,Play,RefreshCw,RotateCcw,ShieldCheck,Trash2}
 from "lucide-react";
import "./ai-defense.css";import "./demo-studio.css";
const sevClass=s=>s==="critical"?"an-bad":s==="warning"?"an-warn":"an-ok";
export function DemoStudio({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false),
 [confirm,setConfirm]=useState("");
 async function load(){try{setData(await api("operations/demo-studio"));}
  catch(e){warn(e.message);setData({scenarios:[],runs:[],records:[],
   summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");setConfirm("");
  try{setData(await api("operations/demo-studio",body));say(msg);}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading demo data…</p>;
 const s=data.summary||{},admin=data.admin;
 const titles={"it-ops-day":"IT ops day",
  "security-drill":"Security drill","approval-flow":"Approval flow"};
 const bodies={
  "it-ops-day":"Connectors, uptime, an SLO, a flag and synthetic incidents for a daily-operations tour.",
  "security-drill":"Simulated vendor proof, an EDR connector and AI-attacker drill records. No vendor is contacted.",
  "approval-flow":"A pending flag rollout and synthetic approval records to practise second-administrator decisions."};
 return <section className="stack alert-noise log-anomaly ai-defense demo-studio">
  <div className="row wrap"><FlaskConical/><h2>Demo data studio</h2>
   <span className="an-badge">synthetic · labelled · cleanup-safe</span></div>
  <small>Seed deterministic demo scenarios to explore Virgo safely.
   Rows land in real feature tables with a <strong>Demo ·</strong> prefix
   (connectors paused, vendor proof simulated) and every row is tracked,
   so cleanup removes only what the studio created — never your data.</small>
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <div className="row wrap">
   <span className="an-pill an-ok">{s.active_scenarios||0} active scenario(s)</span>
   <span className="an-pill">{s.records||0} synthetic record(s)</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   <button disabled={busy||!admin||!s.active_scenarios}
    onClick={()=>confirm==="all"?act({action:"cleanup_all"},
     "All demo scenarios cleaned up."):setConfirm("all")}>
    <Trash2 size={15}/> {confirm==="all"?"Confirm cleanup all":"Cleanup all"}</button>
  </div>
  {!admin&&<small>Administrator required to seed, reset or clean up demo data.</small>}
  <div className="demo-grid">
   {(data.scenarios||[]).map(sc=><article key={sc.key}
     className="demo-card">
    <div className="row wrap"><h3>{titles[sc.key]||sc.key}</h3>
     <span className={"an-pill "+(sc.active?"an-ok":"")}>
      {sc.active?"Seeded":"Not seeded"}</span></div>
    <small>{bodies[sc.key]}</small>
    <div className="row wrap">
     {Object.entries(sc.counts||{}).filter(([k])=>k!=="total")
      .map(([k,v])=><span key={k} className="an-pill">{v} {k}</span>)}
    </div>
    <div className="row wrap">
     {!sc.active&&<button disabled={busy||!admin}
       onClick={()=>act({action:"seed",scenario:sc.key},
        "Demo scenario seeded (synthetic, labelled).")}>
       <Play size={15}/> Seed scenario</button>}
     {sc.active&&<>
      <a className="demo-open" href={sc.hash}><span>Open tour</span></a>
      <button disabled={busy||!admin}
       onClick={()=>act({action:"reset",scenario:sc.key},
        "Demo scenario reset to its seeded state.")}>
       <RotateCcw size={15}/> Reset</button>
      <button disabled={busy||!admin}
       onClick={()=>confirm===sc.key?act({action:"cleanup",
         scenario:sc.key},"Demo scenario cleaned up.")
        :setConfirm(sc.key)}>
       <Trash2 size={15}/> {confirm===sc.key?"Confirm cleanup":"Cleanup"}</button>
     </>}
    </div>
   </article>)}
  </div>
  <h3>Synthetic records</h3>
  {!(data.records||[]).length&&<p>No demo data seeded yet. Seed a scenario above to explore with labelled synthetic data.</p>}
  <div className="demo-records">
   {(data.records||[]).map(r=><article key={r.id} className="demo-record">
    <div className="row wrap">
     <span className={"an-pill "+sevClass(r.severity)}>{r.severity}</span>
     <span className="an-pill">{r.category}</span>
     <strong>{r.title}</strong>
     <span className="an-badge"><ShieldCheck size={13}/> synthetic</span>
    </div>
    {r.detail&&<small>{r.detail}</small>}
   </article>)}
  </div>
 </section>;}
