import { words } from "../text.mjs";
import { fmtDate } from "./format.js";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import React,{useEffect,useState} from "react";
import {Flag,OctagonX,Play,Plus,ShieldCheck,KeyRound,Copy} from "lucide-react";
import "./flags.css";
const ENVS=["production","staging","development"];
const blankEnv=()=>({enabled:false,rollout_percent:0,allow_users:"",deny_users:"",allow_groups:""});
const envOf=f=>Object.fromEntries(ENVS.map(e=>{const v=f.detail.environments?.[e]||{};
 return[e,{enabled:!!v.enabled,rollout_percent:v.rollout_percent||0,
  allow_users:(v.allow_users||[]).join(", "),deny_users:(v.deny_users||[]).join(", "),
  allow_groups:(v.allow_groups||[]).join(", ")}];}));
export function Flags({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),[token,setToken]=useState(""),
  [form,setForm]=useState({key:"",name:"",kind:"release",owner:"",description:""}),
  [edits,setEdits]=useState({}),
  [test,setTest]=useState({environment:"production",subject:"user-1",groups:""}),
  [result,setResult]=useState(null);
 async function load(){try{setData(await api("operations/flags"));}
  catch(e){warn(e.message);setData({flags:[]});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/flags",body);
   if(r.flags&&r.summary)setData(r);
   if(r.token)setToken(r.token);
   if(r.pending_approval)say("Production increase requested — another administrator must approve it.");
   else say(msg);return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading feature flags…</p>;
 const flags=data.flags||[],s=data.summary||{};
 const edit=f=>edits[f.id]||envOf(f);
 const setEnv=(f,env,patch)=>setEdits({...edits,[f.id]:{...edit(f),
  [env]:{...edit(f)[env],...patch}}});
 return <section className="stack flags">
  <PageIntro note="Deterministic rollout · approval-gated production">Per-environment enablement, percentage rollout (same subject always
   lands in the same bucket — raising % only adds people), user/group
   targeting, and an emergency kill switch that overrides everything.
   Production exposure increases need a second administrator's approval;
   disabling, lowering rollout and killing apply instantly.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="ff-pill">{count(s.total||0,"flag(s)")}</span>
   <span className={"ff-pill"+(s.production_on?" ff-on":"")}>{s.production_on||0} on in production</span>
   <span className={"ff-pill"+(s.killed?" ff-killed":"")}>{s.killed||0} killed</span>
   <span className={"ff-pill"+(s.pending?" ff-pending":"")}>{s.pending||0} pending approval</span>
   <span className={"ff-pill"+(s.stale?" ff-stale":"")}>{s.stale||0} stale</span>
  </StatBar>
  <FormCard title="New flag" open={!flags.length}>
   
   <div className="field-grid">
    <label>Key<input value={form.key} placeholder="new-checkout"
     onChange={e=>setForm({...form,key:e.target.value})}/></label>
    <label>Name<input value={form.name} placeholder="New checkout flow"
     onChange={e=>setForm({...form,name:e.target.value})}/></label>
    <label>Kind<select value={form.kind} onChange={e=>setForm({...form,kind:e.target.value})}>
     <option value="release">Release</option><option value="experiment">Experiment</option>
     <option value="ops">Ops</option><option value="kill-switch">Kill switch</option></select></label>
    <label>Owner<input value={form.owner} placeholder="platform-team"
     onChange={e=>setForm({...form,owner:e.target.value})}/></label>
   </div>
   <label>Description<input value={form.description} placeholder="What does this flag control?"
     onChange={e=>setForm({...form,description:e.target.value})}/></label>
   <div className="row wrap">
    <button className="primary" disabled={busy||!form.key||!form.name}
     onClick={async()=>{await act({action:"create",flag:{...form,environments:{
       production:{enabled:true,rollout_percent:10},
       staging:{enabled:true,rollout_percent:100},
       development:{enabled:true,rollout_percent:100}}}},
       "Flag created — production 10% pending approval, staging/dev on.");
      setForm({key:"",name:"",kind:"release",owner:"",description:""});}}>
     <Plus size={15}/> Create flag</button>
    <button disabled={busy} onClick={()=>act({action:"create",flag:{
      key:"new-checkout",name:"New checkout flow",kind:"release",owner:"platform",
      description:"Gradual rollout of the redesigned checkout",
      environments:{production:{enabled:true,rollout_percent:25,allow_groups:["beta"]},
       staging:{enabled:true,rollout_percent:100},
       development:{enabled:true,rollout_percent:100}}}},
      "Sample flag created — production pending approval.")}>Sample flag</button>
   </div>
  </FormCard>
  {!flags.length&&<article className="card empty-state"><strong>No flags yet.</strong>
   <p>Create one above, or load the sample.</p></article>}
  {flags.map(f=>{const e=edit(f);return <article className="card stack ff-card" key={f.id}>
   <div className="row wrap"><strong>{f.name}</strong><code>{f.key}</code>
    <span className="ff-pill">{words(f.detail.kind)}</span>
    {f.detail.owner&&<span className="ff-pill">owner {f.detail.owner}</span>}
    {f.detail.killed&&<span className="ff-pill ff-killed">KILLED — {f.detail.kill_reason}</span>}
    {f.pending&&<span className="ff-pill ff-pending">pending approval · {f.pending.requested_by}</span>}
    {f.stale?.stale&&<span className="ff-pill ff-stale">stale {f.stale.age_days}d — clean up?</span>}
    {f.status==="archived"&&<span className="ff-pill ff-off">archived</span>}
   </div>
   {f.detail.description&&<small>{f.detail.description}</small>}
   {ENVS.map(env=><div className="ff-env" key={env}>
    <span className={"ff-pill "+(f.detail.environments?.[env]?.enabled&&!f.detail.killed?"ff-on":"ff-off")}>
     {env}</span>
    <label className="check"><input type="checkbox" checked={e[env].enabled}
     onChange={ev=>setEnv(f,env,{enabled:ev.target.checked})}/> on</label>
    <span className="row wrap">
     <input type="range" min="0" max="100" value={e[env].rollout_percent}
      aria-label={env+" rollout percent"}
      onChange={ev=>setEnv(f,env,{rollout_percent:Number(ev.target.value)})}/>
     <strong>{e[env].rollout_percent}%</strong>
    </span>
    <details className="ff-more" open={!!(e[env].allow_users||e[env].allow_groups||e[env].deny_users)||undefined}>
     <summary>Allow or deny specific users</summary>
     <span className="row wrap ff-targets">
     <input value={e[env].allow_users} placeholder="Allow users"
      aria-label={env+" allow users"} style={{flex:1,minWidth:140}}
      onChange={ev=>setEnv(f,env,{allow_users:ev.target.value})}/>
     <input value={e[env].allow_groups} placeholder="Allow groups"
      aria-label={env+" allow groups"} style={{flex:1,minWidth:120}}
      onChange={ev=>setEnv(f,env,{allow_groups:ev.target.value})}/>
     <input value={e[env].deny_users} placeholder="Deny users"
      aria-label={env+" deny users"} style={{flex:1,minWidth:120}}
      onChange={ev=>setEnv(f,env,{deny_users:ev.target.value})}/>
     </span>
     <small>Separate several users or groups with commas.</small>
    </details>
   </div>)}
   <div className="row wrap">
    <button className="primary" disabled={busy} onClick={()=>act({action:"update",id:f.id,
      flag:{name:f.name,kind:f.detail.kind,owner:f.detail.owner,
       description:f.detail.description,environments:e}},"Flag updated.")}>
     <ShieldCheck size={15}/> Save environments</button>
    {data.admin&&!f.detail.killed&&<button disabled={busy}
     onClick={()=>act({action:"kill",id:f.id,note:"Killed from Operations"},
      "Kill switch pulled — flag is OFF everywhere.")}>
     <OctagonX size={15}/> Kill switch</button>}
    {f.detail.killed&&<button disabled={busy}
     onClick={()=>act({action:"unkill",id:f.id},"Un-kill requested.")}>
     <Play size={15}/> Request un-kill</button>}
    {data.admin&&f.pending&&<>
     <button disabled={busy} onClick={()=>act({action:"approve",id:f.id},"Approved and applied.")}>
      Approve production change</button>
     <button disabled={busy} onClick={()=>act({action:"reject",id:f.id,
      note:"Rejected in Operations — needs more bake time"},"Rejected.")}>Reject</button></>}
    {data.admin&&<button disabled={busy} onClick={()=>act(
      {action:f.status==="archived"?"restore":"archive",id:f.id},"Done.")}>
     {f.status==="archived"?"Restore":"Archive"}</button>}
   </div>
   {(f.history||[]).length>0&&<small>History: {f.history.slice(-4)
     .map(h=>[h.action.replaceAll("_"," "),h.actor&&"by "+h.actor,h.at&&fmtDate(h.at)].filter(Boolean).join(" "))
     .join(" · ")}</small>}
  </article>;})}
  <FormCard title="Test a flag">
   
   <div className="field-grid">
    <label>Environment<select value={test.environment}
     onChange={e=>setTest({...test,environment:e.target.value})}>
     {ENVS.map(e=><option key={e} value={e}>{e}</option>)}</select></label>
    <label>User<input value={test.subject}
     onChange={e=>setTest({...test,subject:e.target.value})}/></label>
    <label>Groups<input value={test.groups} placeholder="Comma-separated"
     onChange={e=>setTest({...test,groups:e.target.value})}/></label>
   </div>
   <div className="row">
    <button disabled={busy} onClick={async()=>{
      const r=await act({action:"evaluate",...test},"Evaluated.");
      if(r)setResult(r.flags);}}>Evaluate</button>
   </div>
   {result&&Object.values(result).map(r=><div className="row wrap" key={r.key}>
    <code>{r.key}</code>
    <span className={"ff-pill "+(r.value?"ff-on":"ff-off")}>{r.value?"ON":"OFF"}</span>
    <small>{r.reason}{r.bucket!=null?` · bucket ${r.bucket}`:""}</small></div>)}
  </FormCard>
  <article className="card stack ff-card">
   <strong>SDK evaluate API</strong>
   <small>Server-side token for your apps. Shown once when generated;
    stored only as a hash. Cache evaluations for ~15s in your app.</small>
   <div className="row wrap">
    <span className="ff-pill">{data.token_configured?"token configured":"no token yet"}</span>
    {data.admin&&<button disabled={busy} onClick={()=>act({action:"token"},
      "Token generated — copy it now, it will not be shown again.")}>
     <KeyRound size={15}/> Generate / rotate token</button>}
    <button onClick={()=>navigator.clipboard?.writeText(data.sdk||"")}>
     <Copy size={14}/> Copy snippet</button>
   </div>
   {token&&<code className="ff-code">{token}</code>}
   <code className="ff-code" tabIndex={0}>{data.sdk}</code>
  </article>
 </section>;
}
