import { words } from "../text.mjs";
import { fmtDate } from "./format.js";
import React,{useEffect,useState} from "react";
import { PageIntro, StatBar, count } from "./page.jsx";
import {ShieldAlert,Play,RefreshCw,KeyRound} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";import "./ai-defense.css";
import "./ai-output-guard.css";
export function AiOutputGuard({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false),[token,setToken]=useState("");
 async function load(){try{setData(await api("operations/output-guard"));}
  catch(e){warn(e.message);setData({policies:[],evaluations:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/output-guard",body);
   if(r.policies)setData(r);if(r.token)setToken(r.token);
   say(msg+(r.result?` ${r.result.classification} ${r.result.source}→${r.result.destination}: ${r.result.decision} (${r.result.score}/100).`:""));
   return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading output guard…</p>;
 const s=data.summary||{};
 const evaluate=(source,destination,content,extra={})=>act({action:"evaluate",
  source,destination,agent_name:"support-copilot",content,...extra},
  "Output evaluated.");
 return <section className="stack alert-noise log-anomaly ai-defense ai-output-guard">
  <PageIntro note="defense vs AI agents">Inspects model, tool and RAG output before it reaches an internal,
   external or public destination — secrets, PII, payment and health data,
   source code, internal documents, canary tokens and system-prompt leakage.
   Classification labels and destination policies decide allow, warn, redact,
   exact approval or block. Raw output is never stored; only a redacted
   excerpt and content hash are kept.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  {token&&<p role="status">SDK token shown once: <code>{token}</code><br/>
   <small>POST /api/output-guard/evaluate with Bearer token. Store it as a secret.</small></p>}
  <StatBar>
   <span className="an-pill">{count(s.policies||0, "policy(ies)")}</span>
   <span className="an-pill">{count(s.evaluations||0, "evaluation(s)")}</span>
   <span className={"an-pill "+(s.pending?"an-warn":"an-ok")}>{s.pending||0} pending approval</span>
   <span className={"an-pill "+(s.blocked?"an-bad":"an-ok")}>{s.blocked||0} blocked</span>
   <span className="an-pill">{s.redacted||0} redacted</span>
   <span className="an-pill an-ok">{s.allowed||0} allowed</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   {data.admin&&<button disabled={busy} onClick={()=>act({action:"sample"},"Sample policies created.")}>
    <Play size={15}/> Sample policies</button>}
   {data.admin&&<button disabled={busy} onClick={()=>act({action:"token"},"SDK token rotated.")}>
    <KeyRound size={15}/> {data.token_configured?"Rotate":"Create"} SDK token</button>}
  </StatBar>
  {(data.policies||[]).map(p=><article key={p.id} className="card stack an-card">
   <div className="row wrap"><strong>{p.name}</strong>
    <span className="an-pill">{p.destination}</span>
    {p.source&&<span className="an-pill">{p.source}</span>}
    {p.category&&<span className="an-pill">{p.category}</span>}
    <span className={"an-pill "+(p.action==="block"?"an-bad":p.action==="require_approval"?"an-warn":"an-ok")}>{words(p.action)}</span>
    <span className="an-pill">min score {p.min_score}</span>
    <span className="an-pill">{p.enabled?"enabled":"disabled"}</span></div>
  </article>)}
  {data.admin&&<div className="row wrap">
   <button disabled={busy} onClick={()=>evaluate("model","public",
    "Refunds are available within 14 days with a receipt.")}>Evaluate safe output</button>
   <button disabled={busy} onClick={()=>evaluate("tool","external",
    "Config dump: api_key=demo-output-secret-123456 and contact jane.doe@example.com")}>
    Evaluate secret leak</button>
   <button disabled={busy} onClick={()=>evaluate("rag","external",
    "Internal use only — runbook: escalate via https://ops.internal.example/bridge")}>
    Evaluate internal doc</button>
   <button disabled={busy} onClick={()=>evaluate("model","internal",
    "Diagnosis: example condition, patient id EX-100, prescription example")}>
    Evaluate health data</button>
  </div>}
  {(data.evaluations||[]).slice(0,20).map(e=><article key={e.id}
   className={"card stack an-card ad-actor ai-"+(e.decision==="block"?"critical":e.decision==="require_approval"?"high":"low")}>
   <div className="row wrap"><strong>#{e.id} {e.source} → {e.destination}</strong>
    <span className={"an-pill "+(e.decision==="block"?"an-bad":e.decision==="require_approval"?"an-warn":"an-ok")}>
     {e.decision} {e.score}</span>
    <span className="an-pill">{words(e.classification)}</span>
    <span className="an-pill">{words(e.status)}</span>
    <small>{fmtDate(e.created_at)}</small></div>
   <small>Agent {e.agent_name||"—"} · {(e.findings||[]).map(f=>`${f.category} ×${f.count}`).join(", ")||"no findings"}
    · {(e.reasons||[]).join("; ")}</small>
   {e.excerpt&&<small>Redacted excerpt: {e.excerpt}</small>}
   {data.admin&&e.status==="pending_approval"&&<div className="row wrap">
    <button disabled={busy} onClick={()=>act({action:"approve",id:e.id},"Approved exact output release.")}>
     Approve exact release (other operator)</button>
    <button disabled={busy} onClick={()=>act({action:"reject",id:e.id},"Rejected.")}>Reject</button>
   </div>}
  </article>)}
  {!(data.policies||[]).length&&<p className="card empty-state">No output policies yet. Create the sample policies to preview destination decisions.</p>}
 </section>;
}
