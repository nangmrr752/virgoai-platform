import { words } from "../text.mjs";
import { fmtDate } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {Bug,Play,RefreshCw,KeyRound,Pause,OctagonX} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";import "./ai-defense.css";
import "./ai-honeypot.css";
export function AiHoneypot({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
  [note,say]=useState(""),[busy,lock]=useState(false),
  [form,setForm]=useState({name:"fake-users-api",kind:"api",
   label:"Plant in a leaked OpenAPI spec"});
 async function load(){try{setData(await api("operations/ai-honeypot"));}
  catch(e){warn(e.message);setData({decoys:[],hits:[],timeline:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/ai-honeypot",body);
   if(r.decoys)setData(r);
   say(msg+(r.path?` Decoy path shown once: ${r.path}`:"")
     +(r.canary?` Canary shown once: ${r.canary}`:"")
     +(r.planted?` Planted: ${r.planted.map(p=>`${p.name} ${p.path} canary ${p.canary}`).join(" · ")}`:"")
     +(r.hit?` Hit: ${r.hit.tactic} (${r.hit.severity}).`:""));return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading AI honeypot…</p>;
 const s=data.summary||{},decoys=data.decoys||[],hits=data.hits||[],
  timeline=data.timeline||[];
 const sf=(k,v)=>setForm({...form,[k]:v});
 return <section className="stack alert-noise log-anomaly ai-defense ai-honeypot">
  <PageIntro note="defense vs AI agents">Plant tokenized decoys where only an attacker agent would look —
   fake API, internal docs, a credential marker, an admin login and a
   fake tool/MCP surface — plus canary tokens in bait files. Any touch
   is captured redacted, classified by tactic with MITRE ATT&amp;CK and
   OWASP LLM labels, put on the attacker timeline and raised as a
   deduped incident. Decoys serve synthetic data only: never real
   secrets, records or credentials. Verify authorization before acting —
   your own scanners and agents will trip decoys too.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="an-pill">{count(s.decoys||0, "decoy(s)")}</span>
   <span className="an-pill an-ok">{s.active||0} active</span>
   <span className="an-pill">{count(s.canaries||0, "canary token(s)")}</span>
   <span className={"an-pill "+(s.hits?"an-warn":"")}>{count(s.hits||0, "hit(s)")}</span>
   <span className={"an-pill "+(s.critical?"an-bad":"an-ok")}>{s.critical||0} critical</span>
   <span className="an-pill">{count(s.actors||0, "actor(s)")}</span>
   <span className={"an-pill "+(s.canary_uses?"an-bad":"")}>{count(s.canary_uses||0, "canary use(s)")}</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   {data.admin&&<button disabled={busy}
     onClick={()=>act({action:"sample"},"Sample decoys planted. Paths and canaries shown once — plant them in bait, never use them legitimately.")}>
     <Play size={15}/> Sample decoys</button>}
  </StatBar>
  {data.admin&&<FormCard title="Plant decoy" note="/honeypot/&lt;token&gt; shown once" open={!decoys.length}>
   
   <div className="fields">
    <label className="field"><span>Decoy name</span><input value={form.name}
     onChange={e=>sf("name",e.target.value)}/></label>
    <label className="field"><span>Decoy kind</span><select value={form.kind}
     onChange={e=>sf("kind",e.target.value)}>
     <option value="api">fake API</option>
     <option value="docs">fake docs</option>
     <option value="credentials">credential marker</option>
     <option value="admin">fake admin</option>
     <option value="tool">fake tool/MCP</option></select></label>
    <label className="field"><span>Planting label</span><input placeholder="where you will plant it"
     value={form.label} onChange={e=>sf("label",e.target.value)}/></label>
    <button disabled={busy}
     onClick={()=>act({action:"create",...form},"Decoy planted.")}>
     Plant decoy</button>
    <button disabled={busy}
     onClick={()=>act({action:"canary",label:form.name+" canary"},
      "Canary issued.")}><KeyRound size={15}/> Issue canary</button>
   </div>
   <small>Tokens are stored hashed and shown once. Re-planting the same
    name rotates its path token.</small>
  </FormCard>}
  {timeline.map(a=><article key={a.actor}
    className={"card stack an-card ad-actor ai-"+a.severity}>
   <div className="row wrap"><strong>Actor {a.actor}</strong>
    <span className={"an-pill "+(a.severity==="critical"?"an-bad":"an-warn")}>
     {a.severity}</span>
    <span className="an-pill">{count(a.hits, "hit(s)")}</span>
    {a.tactics.map(t=><span key={t} className="an-pill">
     {t.replaceAll("_"," ")}</span>)}
    <span className="an-pill">first {fmtDate(a.first_seen)}</span>
    <span className="an-pill">last {fmtDate(a.last_seen)}</span>
   </div>
  </article>)}
  {decoys.map(d=><article key={d.id}
    className={"card stack an-card ad-actor ai-"+
     (d.status!=="active"?"medium":d.hits?"high":"medium")}>
   <div className="row wrap"><strong>{d.name}</strong>
    <span className="an-pill">{words(d.kind)}</span>
    <span className="an-pill">{words(d.status)}</span>
    <span className={"an-pill "+(d.hits?"an-warn":"an-ok")}>{count(d.hits, "hit(s)")}</span>
    {d.label&&<span className="an-pill">{d.label}</span>}
    {d.last_hit_at&&<span className="an-pill">last hit{" "}
     {fmtDate(d.last_hit_at)}</span>}
   </div>
   {d.canaries.map(c=><div key={c.id} className="row wrap">
    <span className="an-pill">canary #{c.id} {c.label} · {c.status} · {count(c.hits, "use(s)")}</span>
    {data.admin&&c.status==="active"&&<button disabled={busy}
      onClick={()=>act({action:"canary_revoke",id:c.id},"Canary revoked.")}>
      Revoke</button>}</div>)}
   <div className="row wrap">
    <button disabled={busy}
     onClick={()=>act({action:"simulate",id:d.id},
      "Simulated attacker hit recorded.")}>
     <Play size={15}/> Simulate hit</button>
    {data.admin&&d.status==="active"&&<button disabled={busy}
      onClick={()=>act({action:"pause",id:d.id},"Decoy paused (404).")}>
      <Pause size={15}/> Pause</button>}
    {data.admin&&d.status==="paused"&&<button disabled={busy}
      onClick={()=>act({action:"resume",id:d.id},"Decoy resumed.")}>
      Resume</button>}
    {data.admin&&d.status!=="archived"&&<button disabled={busy}
      onClick={()=>act({action:"archive",id:d.id},"Decoy archived.")}>
      <OctagonX size={15}/> Archive</button>}
    {data.admin&&<button disabled={busy}
      onClick={()=>act({action:"canary",decoy_id:d.id,label:d.name+" canary"},
       "Canary issued.")}><KeyRound size={15}/> Add canary</button>}
   </div>
  </article>)}
  {hits.map(h=><article key={h.id}
    className={"card stack an-card ad-actor ai-"+h.severity}>
   <div className="row wrap"><strong>{h.tactic.replaceAll("_"," ")}</strong>
    <span className={"an-pill "+(h.severity==="critical"?"an-bad":"an-warn")}>
     {h.severity}</span>
    <span className="an-pill">{h.actor}</span>
    <span className="an-pill">{h.method} {h.path}</span>
    {h.decoy_name&&<span className="an-pill">decoy {h.decoy_name}</span>}
    {h.simulated&&<span className="an-pill">simulated</span>}
    {h.incident_id&&<span className="an-pill an-bad">incident #{h.incident_id}</span>}
    <span className="an-pill">{fmtDate(h.created_at)}</span>
   </div>
   <small>{h.label} · {h.mitre} · {h.owasp}</small>
   {h.body_excerpt&&<small>Captured (redacted): {h.body_excerpt}</small>}
  </article>)}
  {!decoys.length&&<article className="card empty-state">
   <strong>No decoys planted yet</strong>
   <small>Plant the sample set, then hide the paths and canary tokens in
    bait an attacker agent would harvest — a fake .env, RAG document,
    OpenAPI spec or MCP manifest. Legitimate users should never see them.</small>
  </article>}
 </section>;
}
