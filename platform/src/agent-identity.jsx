import { words } from "../text.mjs";
import { fmtDate, fmtDay } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {Bot,Play,RefreshCw,ShieldCheck,KeyRound,OctagonX,Pause,RotateCcw} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";import "./ai-defense.css";
import "./prompt-firewall.css";import "./agent-identity.css";
export function AgentIdentity({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
  [note,say]=useState(""),[busy,lock]=useState(false),
  [form,setForm]=useState({name:"support-copilot",owner:"IT Support Lead",
   purpose:"Read tickets and knowledge, draft replies for humans",
   tools:"search_docs:read, read_ticket:read, draft_reply:write",
   data_scopes:"tickets/support, kb/public",budget_daily:500,
   sensitive_approval:true,anomaly_actor:""}),
  [test,setTest]=useState({id:"",tool_name:"search_docs",mode:"read",
   data_scope:"kb/public",cost:1});
 async function load(){try{setData(await api("operations/agent-identity"));}
  catch(e){warn(e.message);setData({identities:[],evaluations:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/agent-identity",body);
   if(r.identities)setData(r);
   say(msg+(r.result?` Decision: ${r.result.decision}.`:"")
     +(r.token?` Token shown once: ${r.token}`:""));return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading agent identity…</p>;
 const s=data.summary||{},ids=data.identities||[],evals=data.evaluations||[];
 const sf=(k,v)=>setForm({...form,[k]:v});
 const firstId=test.id||ids[0]?.id||"";
 return <section className="stack alert-noise log-anomaly ai-defense prompt-firewall agent-identity">
  <PageIntro note="defense vs AI agents">Every AI agent gets its own identity — owner, purpose, allowed
   tools, data scope, daily budget, expiry and a computed risk score. No
   shared admin token: short-lived tokens are shown once, stored hashed,
   rotatable and revocable, and the kill switch revokes them all
   instantly. Before each action the app evaluates tool + mode + data
   scope + budget; sensitive actions need a different operator's
   exact-call approval. Identities can link to an AI-defense anomaly
   actor so a compromised agent is visible in both places.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="an-pill">{count(s.identities||0, "identity(ies)")}</span>
   <span className="an-pill an-ok">{s.active||0} active</span>
   <span className={"an-pill "+(s.high_risk?"an-bad":"an-ok")}>{s.high_risk||0} high risk</span>
   <span className="an-pill">{count(s.active_tokens||0, "active token(s)")}</span>
   <span className="an-pill an-warn">{s.pending||0} pending approval</span>
   <span className={"an-pill "+(s.blocked?"an-bad":"")}>{s.blocked||0} blocked</span>
   <span className="an-pill">{s.anomaly_linked||0} anomaly-linked</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   {data.admin&&<button disabled={busy}
     onClick={()=>act({action:"sample"},"Sample identities registered.")}>
     <Play size={15}/> Sample identities</button>}
  </StatBar>
  {data.admin&&<FormCard title="Register agent identity" note="least privilege by default" open={!ids.length}>
   
   <div className="fields">
    <label className="field"><span>Agent name</span><input value={form.name}
     onChange={e=>sf("name",e.target.value)}/></label>
    <label className="field"><span>Owner</span><input placeholder="owner" value={form.owner}
     onChange={e=>sf("owner",e.target.value)}/></label>
    <label className="field"><span>Purpose</span><input placeholder="purpose" value={form.purpose}
     onChange={e=>sf("purpose",e.target.value)}/></label>
    <label>Daily budget <input type="number" min="1" value={form.budget_daily}
     onChange={e=>sf("budget_daily",Number(e.target.value))}/></label>
    <label className="field"><span>Anomaly actor</span><input placeholder="anomaly actor (ip/user, optional)"
     value={form.anomaly_actor} onChange={e=>sf("anomaly_actor",e.target.value)}/></label>
    <label><input type="checkbox" checked={form.sensitive_approval}
     onChange={e=>sf("sensitive_approval",e.target.checked)}/>
     Sensitive approval</label>
   </div>
   <label className="field"><span>Allowed tools</span><input value={form.tools}
    onChange={e=>sf("tools",e.target.value)}/></label>
   <small>Tools as name:mode — read, write or sensitive. Wildcard * is
    allowed but scores critical risk.</small>
   <label className="field"><span>Data scopes</span><input value={form.data_scopes}
    onChange={e=>sf("data_scopes",e.target.value)}/></label>
   <div className="row wrap"><button disabled={busy}
     onClick={()=>act({action:"create",...form,
      expires_at:new Date(Date.now()+30*864e5).toISOString()},
      "Identity registered (30-day expiry).")}>
     Register identity</button></div>
  </FormCard>}
  <FormCard title="Evaluate action" note="POST /api/agent-identity/evaluate">
   
   <div className="fields">
    <label className="field"><span>Identity</span><select value={firstId}
     onChange={e=>setTest({...test,id:e.target.value})}>
     {ids.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
    <label className="field"><span>Tool name</span><input value={test.tool_name}
     onChange={e=>setTest({...test,tool_name:e.target.value})}/></label>
    <label className="field"><span>Mode</span><select value={test.mode}
     onChange={e=>setTest({...test,mode:e.target.value})}>
     <option value="read">read</option><option value="write">write</option>
     <option value="sensitive">sensitive</option></select></label>
    <label className="field"><span>Data scope</span><input value={test.data_scope}
     onChange={e=>setTest({...test,data_scope:e.target.value})}/></label>
    <label>Cost <input type="number" min="1" value={test.cost}
     onChange={e=>setTest({...test,cost:Number(e.target.value)})}/></label>
    <button disabled={busy||!firstId}
     onClick={()=>act({action:"evaluate",id:Number(firstId),...test},
      "Evaluated.")}><ShieldCheck size={15}/> Evaluate</button>
   </div>
  </FormCard>
  {ids.map(i=><article key={i.id}
    className={"card stack an-card ad-actor ai-"+
     (i.status==="killed"||i.expired?"block":
      ["high","critical"].includes(i.risk_level)?"require_approval":"allow")}>
   <div className="row wrap"><strong>{i.name}</strong>
    <span className="an-pill">{i.status}{i.expired?" · expired":""}</span>
    <span className={"an-pill "+(["high","critical"].includes(i.risk_level)?"an-bad":"an-ok")}>
     risk {i.risk_level} {i.risk_score}/100</span>
    <span className="an-pill">budget {i.budget_used}/{i.budget_daily}</span>
    {i.owner&&<span className="an-pill">owner {i.owner}</span>}
    {i.anomaly_linked&&<span className="an-pill an-bad">
     anomaly actor {i.anomaly_linked.actor} · {words(i.anomaly_linked.classification)}
     {" "}{i.anomaly_linked.confidence}/100</span>}
    <span className="ad-meter"><i style={{width:i.risk_score+"%"}}/></span></div>
   {i.purpose&&<small>{i.purpose}</small>}
   <div className="row wrap">
    {i.tools.map(t=><span key={t.name} className="an-pill">{t.name}:{t.mode}</span>)}
    {i.data_scopes.map(d=><span key={d} className="an-pill">data {d}</span>)}
    <span className="an-pill">expires {i.expires_at?
     fmtDay(i.expires_at):"never"}</span>
   </div>
   {i.tokens.filter(t=>t.active).map(t=><div key={t.id} className="row wrap">
    <span className="an-pill">token #{t.id} {t.label} · expires{" "}
     {fmtDate(t.expires_at)}</span>
    {data.admin&&<button disabled={busy}
      onClick={()=>act({action:"revoke_token",id:t.id},"Token revoked.")}>
      Revoke</button>}</div>)}
   {data.admin&&<div className="row wrap">
    <button disabled={busy||i.status!=="active"}
     onClick={()=>act({action:"token",id:i.id,ttl_minutes:60},
      "Token issued (60 minutes).")}><KeyRound size={15}/> Issue 60m token</button>
    <button disabled={busy||i.status!=="active"}
     onClick={()=>act({action:"token",id:i.id,ttl_minutes:60,rotate:true},
      "Token rotated; old tokens revoked.")}>
     <RotateCcw size={15}/> Rotate token</button>
    {i.status==="active"&&<button disabled={busy}
      onClick={()=>act({action:"pause",id:i.id},"Identity paused.")}>
      <Pause size={15}/> Pause</button>}
    {i.status==="paused"&&<button disabled={busy}
      onClick={()=>act({action:"resume",id:i.id},"Identity resumed.")}>
      Resume</button>}
    <button disabled={busy}
     onClick={()=>act({action:"budget_reset",id:i.id},"Budget reset.")}>
     Reset budget</button>
    {i.status!=="killed"&&<button disabled={busy}
      onClick={()=>act({action:"kill",id:i.id},
       "Identity killed — all tokens revoked.")}>
      <OctagonX size={15}/> Kill switch</button>}
   </div>}
  </article>)}
  {evals.map(e=><article key={e.id}
    className={"card stack an-card ad-actor ai-"+e.decision}>
   <div className="row wrap"><strong>{e.decision.replaceAll("_"," ")}</strong>
    <span className="an-pill">{e.agent||"agent"}</span>
    <span className="an-pill">{e.tool_name} ({e.mode})</span>
    {e.data_scope&&<span className="an-pill">data {e.data_scope}</span>}
    <span className="an-pill">cost {e.cost}</span>
    <span className="an-pill">{e.status.replaceAll("_"," ")}</span>
    {e.incident_id&&<span className="an-pill an-bad">incident #{e.incident_id}</span>}
   </div>
   <div className="row wrap">{(e.reasons||[]).map((r,j)=>
    <span key={j} className="an-pill an-warn">{r}</span>)}</div>
   {e.status==="pending_approval"&&<div className="row wrap">
    <small>Exact call approval — a different operator must decide;
     expires {e.expires_at?fmtDate(e.expires_at):""}.</small>
    <button disabled={busy}
     onClick={()=>act({action:"approve",id:e.id},"Exact call approved.")}>
     Approve exact call</button>
    <button disabled={busy}
     onClick={()=>act({action:"reject",id:e.id},"Exact call rejected.")}>
     Reject</button></div>}
  </article>)}
  {!ids.length&&<article className="card empty-state">
   <strong>No agent identities yet</strong>
   <small>Register each AI agent with least-privilege tools and data
    scope, issue it a short-lived token, and wire the app to
    POST /api/agent-identity/evaluate before every tool or data action.</small>
  </article>}
 </section>;
}
