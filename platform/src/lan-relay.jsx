import { many, words } from "../text.mjs";
import { fmtDate } from "./format.js";
import React,{useEffect,useState} from "react";
import { PageIntro, StatBar, count } from "./page.jsx";
import {Radio,Play,RefreshCw,KeyRound,Power,RotateCcw} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";import "./ai-defense.css";
import "./lan-relay.css";
export function LanRelay({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false),[token,setToken]=useState("");
 async function load(){try{setData(await api("operations/lan-relay"));}
  catch(e){warn(e.message);setData({relays:[],targets:[],jobs:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/lan-relay",body);
   if(r.relays)setData(r);
   if(r.enrollment_token)setToken(r.enrollment_token);
   say(msg);return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading LAN relay…</p>;
 const s=data.summary||{};
 return <section className="stack alert-noise log-anomaly ai-defense lan-relay">
  <PageIntro note="outbound-only · real executor · live read">For branch and office LANs Virgo cannot reach directly: a small
   relay agent inside the site polls Virgo over outbound HTTPS, heartbeats,
   claims queued jobs and posts results — no inbound ports, no VPN. Jobs are
   fixed connector read profiles (SNMP, HTTPS health, banner, DNS, inventory)
   against operator-allowlisted CIDR / host / port targets only. Arbitrary
   shell, commands and proxying are refused. The bundled agent executes
   real bounded reads (SNMPv2c GET/walk, pinned-IP HTTPS health, TCP
   banner, DNS) with credentials from its own environment only;
   simulated results happen only with RELAY_EXECUTOR=stub explicitly set
   and are labelled simulated. Results land in Connector Hub as
   normalized assets and events with a live-read / simulated proof label.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  {token&&<p role="status">Enrollment token shown once: <code>{token}</code><br/>
   <small>Set RELAY_TOKEN on the relay agent. Stored hashed; rotate or revoke any time.</small></p>}
  <StatBar>
   <span className="an-pill">{count(s.relays||0, "relay(s)")}</span>
   <span className={"an-pill "+(s.online?"an-ok":"an-warn")}>{s.online||0} online</span>
   <span className={"an-pill "+(s.killed?"an-bad":"an-ok")}>{s.killed||0} killed</span>
   <span className="an-pill">{count(s.targets||0, "target(s)")}</span>
   <span className="an-pill">{count(s.queued||0, "queued job(s)")}</span>
   <span className="an-pill an-ok">{s.completed||0} completed</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   {data.admin&&<button disabled={busy} onClick={()=>act({action:"sample"},
    "Sample relay, target and queued job created.")}>
    <Play size={15}/> Sample relay</button>}
  </StatBar>
  {(data.relays||[]).map(r=><article key={r.id} className="card stack an-card">
   <div className="row wrap"><strong>{r.name}</strong>
    <span className={"an-pill "+(r.killed?"an-bad":r.online?"an-ok":"an-warn")}>
     {r.killed?"kill switch ON":r.online?"online":"offline"}</span>
    <span className="an-pill">{r.site||"site not set"}</span>
    <span className="an-pill">{r.token_configured?"token enrolled":"no token"}</span>
    <span className="an-pill">{count(r.heartbeat_count, "heartbeat(s)")}</span>
    {r.agent_version&&<span className="an-pill">agent {r.agent_version}</span>}
    <small>{r.last_heartbeat_at?
     `last heartbeat ${fmtDate(r.last_heartbeat_at)}`:
     "never heartbeated"}</small></div>
   {(data.targets||[]).filter(t=>t.relay_id===r.id).map(t=>
    <small key={t.id}>Target <strong>{t.name}</strong> · {t.host}
     {t.cidr?` · ${t.cidr}`:""} · ports {(t.ports||[]).join(", ")}
     · profiles {(t.profiles||[]).join(", ")}</small>)}
   {data.admin&&<div className="row wrap">
    <button disabled={busy||r.killed} onClick={()=>act(
     {action:"simulate",id:r.id},"Simulated heartbeat + job completed (stub).")}>
     <Play size={15}/> Simulate agent run</button>
    <button disabled={busy} onClick={()=>act(
     {action:"rotate_token",id:r.id},"Enrollment token rotated.")}>
     <KeyRound size={15}/> Rotate token</button>
    <button disabled={busy} onClick={()=>act(
     {action:"revoke_token",id:r.id},"Enrollment token revoked.")}>
     Revoke token</button>
    {r.killed?
     <button disabled={busy} onClick={()=>act(
      {action:"resume",id:r.id},"Kill switch released.")}>
      <RotateCcw size={15}/> Release kill switch</button>:
     <button disabled={busy} onClick={()=>act(
      {action:"kill",id:r.id},"Kill switch ON — queued jobs cancelled.")}>
      <Power size={15}/> Kill switch</button>}
   </div>}
  </article>)}
  {(data.jobs||[]).slice(0,20).map(j=><article key={j.id}
   className={"card stack an-card ad-actor ai-"+
    (j.status==="failed"?"high":j.status==="completed"?"low":"medium")}>
   <div className="row wrap"><strong>#{j.id} {j.profile} → {j.target_host}:{j.port}</strong>
    <span className={"an-pill "+(j.status==="completed"?"an-ok":
     j.status==="failed"||j.status==="expired"?"an-bad":"an-warn")}>{words(j.status)}</span>
    <span className="an-pill">{j.relay_name}</span>
    {j.simulated?<span className="an-pill an-warn">simulated</span>:
     j.proof==="live-read"&&<span className="an-pill an-ok">live read</span>}
    <small>{fmtDate(j.created_at)}</small></div>
   <small>{j.summary||j.error||
    `${many(j.assets_count, "asset(s)")}, ${many(j.events_count, "event(s)")} ingested into Connector Hub`}</small>
  </article>)}
  {!(data.relays||[]).length&&<p className="card empty-state">No relays enrolled yet. Create the sample
   relay to preview enrollment, allowlisted targets and the job queue, then
   install the bundled relay-agent sidecar inside the site LAN.</p>}
 </section>;
}
