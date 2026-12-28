import { many, words } from "../text.mjs";
import { fmtDate } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar } from "./page.jsx";
import {KeyRound,Plus,ShieldCheck,RefreshCw,Archive,RotateCcw,AlertTriangle} from "lucide-react";
import "./secrets.css";
const KINDS=["api-key","password","token","database","ssh-key","signing-key","webhook","certificate-key","other"];
const ENVS=["production","staging","development","shared"];
const CRIT=["low","medium","high","critical"];
const levelClass=l=>({ok:"sec-ok","due-soon":"sec-due",overdue:"sec-overdue",
  critical:"sec-critical",unknown:"sec-unknown"}[l]||"");
const daysAgo=n=>new Date(Date.now()-n*86400000).toISOString().slice(0,10);
export function Secrets({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),[evidence,setEvidence]=useState({}),
  [form,setForm]=useState({name:"",kind:"api-key",system:"",environment:"production",
   owner:"",location:"",consumers:"",criticality:"medium",last_rotated:daysAgo(30),
   policy_days:90,warn_days:14});
 async function load(){try{setData(await api("operations/secrets"));}
  catch(e){warn(e.message);setData({secrets:[],steps:[]});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/secrets",body);
   if(r.secrets&&r.summary)setData(r);
   if(r.pending_approval)say("Rotation done — a different administrator must approve before the date updates.");
   else if(r.sweep)say(`Sweep: ${r.sweep.checked} checked, ${r.sweep.overdue} overdue, ${many(r.sweep.incidents, "incident(s)")} raised.`);
   else say(msg);return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading secrets registry…</p>;
 const secrets=data.secrets||[],s=data.summary||{},steps=data.steps||[];
 const f=(k,v)=>setForm({...form,[k]:v});
 return <section className="stack secrets">
  <PageIntro note="Metadata only — never paste a secret value">Track every credential your organisation depends on: owner, vault
   location, consumers, age policy and last rotation. Virgo never receives
   or stores secret values — secret-looking input is rejected. Overdue
   secrets raise deduped incidents; rotation runs through a checklist, and
   critical production rotations need a second administrator's approval.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="sec-pill">{s.total||0} secrets</span>
   <span className="sec-pill sec-ok">{s.ok||0} ok</span>
   <span className="sec-pill sec-due">{s.due_soon||0} due soon</span>
   <span className="sec-pill sec-overdue">{s.overdue||0} overdue</span>
   <span className="sec-pill sec-critical">{s.critical||0} critical</span>
   <span className="sec-pill sec-unknown">{s.unknown||0} unknown date</span>
   <span className="sec-pill">{s.rotating||0} rotating</span>
   <span className="sec-pill sec-due">{s.pending||0} pending approval</span>
   {data.admin&&<button disabled={busy} onClick={()=>act({action:"sweep"},"Sweep done.")}>
    <AlertTriangle size={15}/> Overdue sweep</button>}
  </StatBar>
  <FormCard title="Register a secret" note="metadata only" open={!secrets.length}>
   
   <div className="fields">
    <label className="field"><span>Secret name</span><input value={form.name} placeholder="Name e.g. Payments API key" style={{flex:1,minWidth:180}} onChange={e=>f("name",e.target.value)}/></label>
    <label className="field"><span>Kind</span><select value={form.kind} onChange={e=>f("kind",e.target.value)}>
     {KINDS.map(k=><option key={k} value={k}>{k}</option>)}</select></label>
    <label className="field"><span>Environment</span><select value={form.environment} onChange={e=>f("environment",e.target.value)}>
     {ENVS.map(k=><option key={k} value={k}>{k}</option>)}</select></label>
    <label className="field"><span>Criticality</span><select value={form.criticality} onChange={e=>f("criticality",e.target.value)}>
     {CRIT.map(k=><option key={k} value={k}>{k}</option>)}</select></label>
   </div>
   <div className="fields">
    <label className="field"><span>System</span><input value={form.system} placeholder="System / provider" onChange={e=>f("system",e.target.value)}/></label>
    <label className="field"><span>Owner</span><input value={form.owner} placeholder="Owner" onChange={e=>f("owner",e.target.value)}/></label>
    <label className="field"><span>Vault location</span><input value={form.location} placeholder="Vault location e.g. vault:prod/payments" style={{flex:1,minWidth:200}}
     onChange={e=>f("location",e.target.value)}/></label>
    <label className="field"><span>Consumers</span><input value={form.consumers} placeholder="Consumers (comma list)" style={{flex:1,minWidth:160}} onChange={e=>f("consumers",e.target.value)}/></label>
   </div>
   <div className="row wrap">
    <label>Last rotated <input type="date" value={form.last_rotated} aria-label="Last rotated"
     onChange={e=>f("last_rotated",e.target.value)}/></label>
    <label>Policy days <input type="number" min="1" max="3650" value={form.policy_days}
     aria-label="Policy days" style={{width:80}}
     onChange={e=>f("policy_days",Number(e.target.value))}/></label>
    <label>Warn days <input type="number" min="0" max="365" value={form.warn_days}
     aria-label="Warn days" style={{width:70}}
     onChange={e=>f("warn_days",Number(e.target.value))}/></label>
    <button disabled={busy||!form.name}
     onClick={async()=>{await act({action:"create",secret:form},"Secret registered.");
      setForm({...form,name:"",system:"",location:"",consumers:""});}}>
     <Plus size={15}/> Register</button>
    <button disabled={busy} onClick={()=>act({action:"create",secret:{
      name:"Payments API key",kind:"api-key",system:"Payments provider",
      environment:"production",owner:"platform",location:"vault:prod/payments",
      consumers:["checkout-api","billing-worker"],criticality:"high",
      last_rotated:daysAgo(120),policy_days:90,warn_days:14}},
      "Sample registered — overdue, incident raised.")}>Sample (overdue)</button>
   </div>
  </FormCard>
  {!secrets.length&&<article className="card empty-state"><strong>No secrets registered yet.</strong>
   <p>Register metadata above, or load the sample. Never enter a secret value.</p></article>}
  {secrets.map(x=>{const a=x.assessment,d=x.detail,r=x.rotation;
   const pct=a.age_days==null?0:Math.min(100,Math.round(a.age_days/a.policy_days*100));
   return <article className="card stack sec-card" key={x.id}>
   <div className="row wrap"><strong>{x.name}</strong>
    <span className={"sec-pill "+levelClass(a.level)}>{a.level} · {a.label}</span>
    <span className="sec-pill">{words(d.kind)}</span>
    <span className="sec-pill">{d.environment}</span>
    <span className="sec-pill">{d.criticality}</span>
    {d.owner?<span className="sec-pill">owner {d.owner}</span>
     :<span className="sec-pill sec-due">no owner</span>}
    {x.status==="archived"&&<span className="sec-pill sec-unknown">archived</span>}
    {r?.status==="in-progress"&&<span className="sec-pill sec-due">rotating · {r.started_by}</span>}
    {r?.status==="pending-approval"&&<span className="sec-pill sec-due">
     pending approval · rotated by {r.completed_by}</span>}
   </div>
   <div className="row wrap">
    <span className="sec-bar"><i className={a.alert?"over":""} style={{width:pct+"%"}}/></span>
    <small>{a.age_days==null?"age unknown":`age ${a.age_days}d / policy ${a.policy_days}d`}
     {a.due_date?` · due ${a.due_date}`:""}
     {d.last_rotated?` · last rotated ${d.last_rotated}`:""}</small>
   </div>
   <small>{[d.system,d.location,(d.consumers||[]).length?
     "consumers: "+d.consumers.join(", "):"",d.auto_rotate?"auto-rotate on":""]
     .filter(Boolean).join(" · ")}</small>
   {r?.status==="in-progress"&&<div className="stack">
    <strong>Rotation checklist</strong>
    {steps.map((step,i)=><label className="sec-step" key={i}>
     <input type="checkbox" checked={!!r.checklist[i]}
      onChange={()=>act({action:"toggle",id:x.id,step:i},"Step updated.")}/>
     <span>{step}</span></label>)}
    <div className="row wrap">
     <input value={evidence[x.id]||""} placeholder="Evidence ref (ticket / change id)"
      aria-label="Evidence reference" style={{flex:1,minWidth:200}}
      onChange={e=>setEvidence({...evidence,[x.id]:e.target.value})}/>
     <button disabled={busy||!r.checklist.every(Boolean)||!(evidence[x.id]||"").trim()}
      onClick={()=>act({action:"complete",id:x.id,evidence:evidence[x.id]},
       "Rotation completed — date updated.")}>
      <ShieldCheck size={15}/> Complete rotation</button>
    </div>
    {d.criticality==="critical"&&d.environment==="production"&&
     <small>Critical production secret: completion needs a different
      administrator's approval before the date updates.</small>}
   </div>}
   <div className="row wrap">
    {x.status==="active"&&(!r||r.status==="completed"||r.status==="rejected")&&
     <button disabled={busy} onClick={()=>act({action:"start",id:x.id},
      "Rotation started — work the checklist.")}>
      <RefreshCw size={15}/> Start rotation</button>}
    {data.admin&&r?.status==="pending-approval"&&<>
     <button disabled={busy} onClick={()=>act({action:"approve",id:x.id},
      "Approved — rotation date updated.")}>Approve rotation</button>
     <button disabled={busy} onClick={()=>act({action:"reject",id:x.id,
      note:"Rejected in Operations — evidence insufficient"},"Rejected.")}>Reject</button></>}
    {data.admin&&<button disabled={busy} onClick={()=>act(
      {action:x.status==="archived"?"restore":"archive",id:x.id},"Done.")}>
     {x.status==="archived"?<><RotateCcw size={14}/> Restore</>
      :<><Archive size={14}/> Archive</>}</button>}
   </div>
   {(x.history||[]).length>0&&<small>History: {x.history.slice(-4)
     .map(h=>`${h.action} by ${h.actor} ${fmtDate(h.at||"")}`)
     .join(" · ")}</small>}
  </article>;})}
 </section>;
}
