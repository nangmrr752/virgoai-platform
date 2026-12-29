import { words } from "../text.mjs";
import { fmtDate, fmtStamp } from "./format.js";
import React,{useEffect,useMemo,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {BadgeCheck,BellRing,Download,HeartPulse,Play,PlugZap,RefreshCw,
 Search,ShieldCheck,Timer,Trash2} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";
import "./ai-defense.css";import "./vendor-validation.css";
function download(name,body){
 const blob=new Blob([body],{type:"text/markdown"});
 const a=document.createElement("a");a.href=URL.createObjectURL(blob);
 a.download=name;a.click();URL.revokeObjectURL(a.href);}
const proofClass=p=>p==="live-verified"?"an-ok":
 ["live-reachable","simulated","expired"].includes(p)?"an-warn":
 ["auth-failed","failed"].includes(p)?"an-bad":"";
const alertKindLabel=k=>({expiring_soon:"proof expiring soon",
 expired:"proof expired",auth_failed:"auth failed",
 repeated_failure:"repeated failure"}[k]||words(k));
const skipLabel=r=>({simulated:"simulated — skipped, never live",
 approval_pending:"endpoint approval pending — credential not sent",
 no_credential_ref:"no credential ref — skipped",
 target_disabled:"auto-revalidate off for this target"}[r]||r);
function HealthPanel({data,admin,busy,act}){
 const policy=data.health_policy||{enabled:false,interval_hours:24,
  due_window_days:7,max_attempts:3,backoff_minutes:15,batch_size:20};
 const [form,setForm]=useState(null);
 const [overrides,setOverrides]=useState({});
 useEffect(()=>{setForm({...policy});},
  [policy.enabled,policy.interval_hours,policy.due_window_days,
   policy.max_attempts,policy.backoff_minutes,policy.batch_size]);
 if(!form)return null;
 const s=data.summary||{};
 const num=(key,label,min,max)=><label key={key}>{label}
  <input type="number" min={min} max={max} value={form[key]}
   disabled={!admin} aria-label={label}
   onChange={e=>setForm({...form,[key]:e.target.value})}/></label>;
 return <article className="card stack an-card health-panel"
  aria-label="Connector health auto-revalidation">
  <div className="row wrap">
   <strong><HeartPulse size={15}/> Connector health auto-revalidation</strong>
   <span className={"an-pill "+(policy.enabled?"an-ok":"an-warn")}>
    {policy.enabled?"schedule on":"schedule off"}</span>
   <span className="an-pill">{`${s.health_eligible||0} eligible`}</span>
   <span className={"an-pill "+(s.health_due_now?"an-warn":"")}>
    {`${s.health_due_now||0} due now`}</span>
   <span className={"an-pill "+(s.health_open_alerts?"an-bad":"")}>
    {`${s.health_open_alerts||0} open alerts`}</span>
   <span className="an-pill an-warn">
    {`${s.health_skipped_simulated||0} simulated skipped`}</span>
   {!!s.approval_pending&&<span className="an-pill an-bad">
    {`${s.approval_pending} endpoint approval pending`}</span>}
  </div>
  <small>Scheduled probes re-run the same fixed read-only check for
   targets that already name a credential ref. Simulated targets are
   always skipped and never labelled live. A scheduled probe proves
   the credential and endpoint for that read at that moment only — not
   full connector coverage, and no live vendor tenant is claimed from
   fixture proof.</small>
  <div className="row wrap vendor-form health-form">
   <label className="health-toggle">
    <input type="checkbox" checked={!!form.enabled} disabled={!admin}
     aria-label="Enable scheduled auto-revalidation"
     onChange={e=>setForm({...form,enabled:e.target.checked})}/>
    <span>Enable schedule (kill switch)</span></label>
   {num("interval_hours","Interval hours",1,720)}
   {num("due_window_days","Due window days",1,30)}
   {num("max_attempts","Max attempts",1,5)}
   {num("backoff_minutes","Backoff minutes",1,1440)}
   {num("batch_size","Batch size",1,50)}
   <button disabled={busy||!admin} onClick={()=>act(
    {action:"save_health_policy",policy:{...form,
     interval_hours:Number(form.interval_hours),
     due_window_days:Number(form.due_window_days),
     max_attempts:Number(form.max_attempts),
     backoff_minutes:Number(form.backoff_minutes),
     batch_size:Number(form.batch_size)}},
    form.enabled?"Health schedule saved and enabled.":
     "Health schedule saved and disabled — no scheduled probes will run.")}>
    Save policy</button>
   <button disabled={busy||!admin||!policy.enabled} onClick={()=>act(
    {action:"run_health_tick",force:true},
    "Health tick finished — due targets probed, alerts deduped.")}>
    <Timer size={14}/> Run tick now</button>
  </div>
  {!policy.enabled&&<small>Schedule is off: the scheduler will not
   probe or alert until an administrator enables it.</small>}
  <div className="health-table" role="table"
   aria-label="Target health">
   {(data.targets||[]).map(t=>{const h=t.health||{};
    const trend=h.trend||{};
    const override=overrides[t.id]||{
     auto_revalidate:h.auto_revalidate!==false,
     health_interval_hours:h.interval_hours||""};
    return <div key={t.id} className="health-row" role="row">
     <div className="health-cell health-name">
      <strong>{t.name}</strong>
      <span className={"an-pill "+proofClass(t.proof)}>{words(t.proof)}</span>
      {t.fixture&&<span className="an-pill an-warn">local fixture</span>}
      {!h.eligible&&<span className="an-pill an-warn">
       {skipLabel(h.skip_reason)}</span>}
      {h.due_now&&<span className="an-pill an-warn">due now</span>}
     </div>
     <small className="health-cell">
      <span>next due</span> {h.next_due_at?fmtStamp(h.next_due_at):"—"}
      {" "}· <span>last success</span>{" "}
      {h.last_success_at?fmtStamp(h.last_success_at):"never"}
      {" "}· <span>success rate</span>{" "}
      {trend.success_rate==null?"—":`${trend.success_rate}%`}
      {" "}· <span>consecutive failures</span>{" "}
      {h.consecutive_failures||0}
      {" "}· <span>every</span> {h.effective_interval_hours||24}h
     </small>
     <div className="health-cell health-trend"
      aria-label={`Recent runs for ${t.name}`}>
      {(trend.last_proofs||[]).length
       ?trend.last_proofs.map((p,i)=><span key={i} title={p}
         className={"health-dot "+proofClass(p)}/>)
       :<small>no runs yet</small>}
     </div>
     <div className="health-cell row wrap health-override">
      <label className="health-toggle">
       <input type="checkbox" checked={!!override.auto_revalidate}
        disabled={!admin} aria-label={`Auto-revalidate ${t.name}`}
        onChange={e=>setOverrides({...overrides,[t.id]:
         {...override,auto_revalidate:e.target.checked}})}/>
       <span>auto</span></label>
      <label><span>interval h</span>
       <input type="number" min="1" max="720" placeholder="policy"
        value={override.health_interval_hours} disabled={!admin}
        aria-label={`Interval hours for ${t.name}`}
        onChange={e=>setOverrides({...overrides,[t.id]:
         {...override,health_interval_hours:e.target.value}})}/></label>
      <button disabled={busy||!admin} onClick={()=>act(
       {action:"save_target_health",target_id:t.id,
        auto_revalidate:!!override.auto_revalidate,
        health_interval_hours:override.health_interval_hours===""?null:
         Number(override.health_interval_hours)},
       `Health settings saved for ${t.name}.`)}>Save</button>
     </div>
    </div>;})}
   {!(data.targets||[]).length&&<small>No targets yet — add one below,
    then enable the schedule.</small>}
  </div>
  <div className="stack health-alerts">
   <strong><BellRing size={14}/> Health alerts</strong>
   {(data.health_alerts||[]).filter(a=>a.status==="open").map(a=>
    <div key={a.id} className="row wrap health-alert">
     <span className={"an-pill "+
      (a.kind==="expiring_soon"?"an-warn":"an-bad")}>
      {alertKindLabel(a.kind)}</span>
     <span>{a.target_name}</span>
     <small><span>first seen</span> {fmtStamp(a.first_seen_at)}
      {" "}· <span>last seen</span> {fmtStamp(a.last_seen_at)}
      {" "}· {a.occurrence_count} <span>occurrences</span>
      {a.incident_id?` · incident #${a.incident_id}`:""}</small>
     <button disabled={busy||!admin} onClick={()=>act(
      {action:"resolve_health_alert",alert_id:a.id},
      "Health alert resolved. It reopens if the condition returns.")}>
      Resolve</button>
    </div>)}
   {!(data.health_alerts||[]).some(a=>a.status==="open")&&
    <small>No open health alerts. Expiry, auth and repeated-failure
     alerts are deduped — one open alert per target and kind.</small>}
  </div>
 </article>;}
const WIZARD_STEP_LABELS={vendor:"Vendor",credential:"Credential ref",
 endpoint:"Endpoint",probe:"Live probe",schedule:"Health schedule",
 review:"Review"};
const GUIDANCE_TEXT={
 proof_verified:"Live proof verified — the vendor answered with the expected shape.",
 proof_reachable:"Vendor reachable, but the expected shape was not confirmed. Check the endpoint path before trusting this proof.",
 proof_auth_failed:"The vendor refused the credential (401/403). Check the token behind the credential ref, then probe again.",
 credential_missing:"The credential ref is not set in the server environment yet. Set it on the server, then check again — never paste the value here.",
 proof_failed:"The probe did not reach a healthy vendor endpoint. Check the endpoint and network path, then probe again.",
 credential_present:"Credential ref is set in the server environment. Continue to the endpoint, then run the live probe.",
 not_probed:"No live probe yet — proof comes from the real vendor endpoint answering, never from a simulation."};
function WizardPanel({data,admin,busy,act}){
 const sessions=data.onboarding_sessions||[];
 const draft=sessions.find(s=>s.status==="draft");
 const [form,setForm]=useState(null);
 const [ackUnverified,setAckUnverified]=useState(false);
 const [scheduleOptIn,setScheduleOptIn]=useState(false);
 useEffect(()=>{setForm(draft?{...draft,
   health_interval_hours:draft.health_interval_hours||""}:null);},
  [draft?.id,draft?.updated_at]);
 const probe=(data.catalog||[]).find(c=>c.key===form?.vendor_key);
 const step=form?.step||"vendor";
 const steps=Object.keys(WIZARD_STEP_LABELS);
 const stepIndex=steps.indexOf(step);
 const body=extra=>({session_id:draft.id,...form,
  health_interval_hours:form.health_interval_hours===""?null:
   Number(form.health_interval_hours),
  revalidate_days:Number(form.revalidate_days)||30,...extra});
 const saveTo=next=>act(body({action:"wizard_save",step:next}),
  "Onboarding draft saved — you can resume it any time.");
 return <article className="card stack an-card wizard-panel"
  aria-label="Live connector onboarding wizard">
  <div className="row wrap">
   <strong><PlugZap size={15}/> Live connector onboarding</strong>
   <span className="an-pill">{`${data.summary?.onboarding_open||0} draft`}</span>
   <span className="an-pill an-ok">
    {`${data.summary?.onboarding_completed||0} completed`}</span>
   {!draft&&<button disabled={busy||!admin} onClick={()=>act(
     {action:"wizard_start",vendor_key:"slack"},
     "Onboarding started — pick a vendor to continue.")}>
     Start onboarding</button>}
  </div>
  <small>Guided setup for a real vendor connection: choose the vendor,
   name the credential reference, set the endpoint, run the live
   read-only probe for proof, then schedule health revalidation.
   Credential values are never entered here — only the server
   environment variable name.</small>
  {!draft&&<small>No onboarding draft. Start one to connect a vendor
   with live proof instead of simulated evidence.</small>}
  {draft&&form&&<>
   <ol className="wizard-steps" aria-label="Onboarding steps">
    {steps.map((s,i)=><li key={s}
     aria-current={s===step?"step":undefined}
     className={"wizard-step"+(s===step?" current":
      (draft.progress?.completed_steps||[]).includes(s)?" done":"")}>
     <button disabled={busy||!admin} onClick={()=>saveTo(s)}>
      {i+1}. {WIZARD_STEP_LABELS[s]}</button></li>)}
   </ol>
   <div className="wizard-progress" role="progressbar"
    aria-valuenow={draft.progress?.percent||0} aria-valuemin="0"
    aria-valuemax="100" aria-label="Onboarding progress">
    <span style={{width:`${draft.progress?.percent||0}%`}}/></div>
   <small>{GUIDANCE_TEXT[draft.guidance]||GUIDANCE_TEXT.not_probed}</small>
   {step==="vendor"&&<div className="row wrap vendor-form">
    <label>Vendor<select value={form.vendor_key} disabled={!admin}
     aria-label="Wizard vendor"
     onChange={e=>setForm({...form,vendor_key:e.target.value,
      endpoint:"",auth_type:""})}>
     {(data.catalog||[]).map(c=><option key={c.key} value={c.key}>
      {c.label} · {c.category}</option>)}</select></label>
    {probe&&<small>{probe.description} Probe: {probe.method}{" "}
     {probe.probe_path} · auth {probe.auth_type}</small>}
   </div>}
   {step==="credential"&&<div className="stack">
    <div className="row wrap vendor-form">
     <label>Credential ref (env name)
      <input value={form.credential_ref} disabled={!admin}
       placeholder="VENDOR_CREDENTIAL_SLACK"
       aria-label="Wizard credential ref"
       onChange={e=>setForm({...form,credential_ref:e.target.value})}/>
     </label>
     <button disabled={busy||!admin||!form.credential_ref}
      onClick={()=>act(body({action:"wizard_check_credential"}),
       "Credential ref checked — only presence is reported, never the value.")}>
      Check credential ref</button>
     {draft.credential_present===true&&
      <span className="an-pill an-ok">set in server env</span>}
     {draft.credential_present===false&&
      <span className="an-pill an-bad">not set in server env</span>}
    </div>
    <small>Set the secret on the server under this exact name, for
     example in the deployment environment. Virgo reads it only at
     probe time and never stores or shows it.</small>
   </div>}
   {step==="endpoint"&&<div className="row wrap vendor-form">
    <label>Name<input value={form.name} disabled={!admin}
     placeholder="Slack workspace prod" aria-label="Wizard name"
     onChange={e=>setForm({...form,name:e.target.value})}/></label>
    <label>Endpoint<input value={form.endpoint} disabled={!admin}
     placeholder={probe?.default_endpoint||"https://…"}
     aria-label="Wizard endpoint"
     onChange={e=>setForm({...form,endpoint:e.target.value})}/></label>
    <label>Scope<input value={form.scope_ref} disabled={!admin}
     placeholder={probe?.scope_hint||"tenant"} aria-label="Wizard scope"
     onChange={e=>setForm({...form,scope_ref:e.target.value})}/></label>
    <label>Revalidate days<input type="number" min="1" max="365"
     value={form.revalidate_days} disabled={!admin}
     aria-label="Wizard revalidate days"
     onChange={e=>setForm({...form,revalidate_days:e.target.value})}/>
    </label>
   </div>}
   {step==="probe"&&<div className="stack">
    <div className="row wrap">
     <span>{form.name||"Unnamed target"}</span>
     <span className="an-pill">{probe?.label||form.vendor_key}</span>
     {draft.proof&&<span className={"an-pill "+proofClass(draft.proof)}>
      {words(draft.proof)}</span>}
     {draft.last_http_status!=null&&
      <span className="an-pill">http {draft.last_http_status}</span>}
     <button disabled={busy||!admin} onClick={()=>act(
       body({action:"wizard_probe"}),
       "Live probe finished — proof label recorded honestly.")}>
      <BadgeCheck size={14}/> Run live probe</button>
    </div>
    <small>The probe is the fixed read-only identity/health call for
     this vendor. Simulated evidence is never used in onboarding.</small>
   </div>}
   {step==="schedule"&&<div className="row wrap vendor-form">
    <label className="health-toggle">
     <input type="checkbox" checked={!!form.auto_revalidate}
      disabled={!admin} aria-label="Wizard auto-revalidate"
      onChange={e=>setForm({...form,auto_revalidate:e.target.checked})}/>
     <span>Auto-revalidate this connector</span></label>
    <label>Interval hours<input type="number" min="1" max="720"
     placeholder="24" value={form.health_interval_hours}
     disabled={!admin} aria-label="Wizard interval hours"
     onChange={e=>setForm({...form,
      health_interval_hours:e.target.value})}/></label>
    <label className="health-toggle">
     <input type="checkbox" checked={!!form.enable_schedule}
      disabled={!admin} aria-label="Wizard enable schedule"
      onChange={e=>setForm({...form,enable_schedule:e.target.checked})}/>
     <span>Enable workspace health schedule</span></label>
   </div>}
   {step==="review"&&<div className="stack">
    <div className="vendor-grid">
     <span>Vendor<strong>{probe?.label||form.vendor_key}</strong></span>
     <span>Name<strong>{form.name||"—"}</strong></span>
     <span>Endpoint<strong>{form.endpoint||probe?.default_endpoint}</strong></span>
     <span>Credential ref<strong>{form.credential_ref||"none"}</strong></span>
     <span>Proof<strong>{draft.proof?words(draft.proof):"not probed"}</strong></span>
     <span>Health<strong>{form.auto_revalidate?
      `auto every ${form.health_interval_hours||24}h`:"manual only"}</strong></span>
    </div>
    {!draft.proof&&<small>Run the live probe before finishing —
     onboarding completes with recorded proof, honest either way.</small>}
    {draft.proof&&!["live-verified","live-reachable"].includes(draft.proof)&&
     <label className="health-toggle">
      <input type="checkbox" checked={ackUnverified} disabled={!admin}
       aria-label="Acknowledge unverified proof"
       onChange={e=>setAckUnverified(e.target.checked)}/>
      <span>I understand this connector has no live proof
       ({words(draft.proof)}) and finish anyway</span></label>}
    {form.enable_schedule&&!data.health_policy?.enabled&&
     <label className="health-toggle">
      <input type="checkbox" checked={scheduleOptIn} disabled={!admin}
       aria-label="Enable workspace health schedule on finish"
       onChange={e=>setScheduleOptIn(e.target.checked)}/>
      <span>Also enable the workspace-wide health schedule for all
       eligible connectors (team-wide change)</span></label>}
   </div>}
   <div className="row wrap wizard-actions">
    <button disabled={busy||!admin||stepIndex===0}
     onClick={()=>saveTo(steps[stepIndex-1])}>Back</button>
    {stepIndex<steps.length-1&&<button disabled={busy||!admin}
     onClick={()=>saveTo(steps[stepIndex+1])}>Save and continue</button>}
    {step==="review"&&<button disabled={busy||!admin||!draft.proof||
      (draft.proof&&!["live-verified","live-reachable"].includes(draft.proof)&&!ackUnverified)}
     onClick={()=>act(body({action:"wizard_finish",
       acknowledge_unverified:ackUnverified,
       enable_workspace_schedule:!!form.enable_schedule&&scheduleOptIn}),
      "Connector onboarding completed.")}>
     Finish onboarding</button>}
    <button disabled={busy||!admin} onClick={()=>act(
      {action:"wizard_abandon",session_id:draft.id},
      "Onboarding draft abandoned.")}>Abandon draft</button>
   </div>
  </>}
  {sessions.filter(s=>s.status==="completed").slice(0,3).map(s=>
   <small key={s.id}>Completed: {s.label} “{s.name}” —{" "}
    {s.proof?words(s.proof):"no proof"}</small>)}
 </article>;}
export function VendorValidation({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false),
 [query,setQuery]=useState(""),[category,setCategory]=useState("all"),
 [form,setForm]=useState({vendor_key:"slack",name:"",endpoint:"",
  credential_ref:"",auth_type:"",scope_ref:"",revalidate_days:30});
 async function load(){try{setData(await api("operations/vendor-validation"));}
  catch(e){warn(e.message);setData({catalog:[],targets:[],runs:[],
   events:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/vendor-validation",body);
   if(r.targets)setData(r);
   if(r.evidence_markdown)download("vendor-validation-evidence.md",
    r.evidence_markdown);
   say(msg);return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 const targets=useMemo(()=>(data?.targets||[]).filter(t=>
  (category==="all"||t.category===category)&&
  (!query||`${t.name} ${t.label} ${t.vendor_key} ${t.proof}`
   .toLowerCase().includes(query.toLowerCase()))),[data,query,category]);
 if(!data)return <p>Loading vendor validation…</p>;
 const s=data.summary||{},admin=data.admin;
 const probe=(data.catalog||[]).find(c=>c.key===form.vendor_key);
 return <section className="stack alert-noise log-anomaly ai-defense vendor-validation">
  <PageIntro note="credential-ref · proof expiry">Read-only identity/health probes for Slack, Jira, ServiceNow,
   Splunk and cloud/network/security vendors. Credentials are named
   server environment references only — values are never stored or shown.
   <strong> live-verified</strong> means the real vendor endpoint answered
   2xx with the expected shape; simulated evidence never counts as live
   proof, and proof expires until revalidated.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="an-pill an-ok">{s.live_verified||0} live-verified</span>
   <span className="an-pill">{count(s.targets||0, "target(s)")}</span>
   <span className="an-pill">{s.categories||0} categories</span>
   <span className={"an-pill "+(s.due?"an-warn":"")}>{s.due||0} due</span>
   <span className="an-pill an-warn">{s.simulated||0} simulated</span>
   {(s.auth_failed||s.failed)>0&&<span className="an-pill an-bad">
    {(s.auth_failed||0)+(s.failed||0)} failed/auth</span>}
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   <button disabled={busy||!admin} onClick={()=>act({action:"sample"},
    "Sample targets created with simulated proof only — no vendor contacted.")}>
    <Play size={15}/> Sample targets</button>
   <button disabled={busy||!admin} onClick={()=>act({action:"revalidate_due"},
    "Due targets revalidated against their real endpoints.")}>
    <BadgeCheck size={15}/> Revalidate due</button>
   <button disabled={busy} onClick={()=>act({action:"export_evidence"},
    "Evidence pack downloaded.")}><Download size={14}/> Evidence</button>
  </StatBar>
  {!admin&&<small>Administrator required to add targets or run probes.
   You can inspect proof labels and evidence.</small>}
  <article className="card stack an-card">
   <strong><ShieldCheck size={15}/> Proof contract</strong>
   <div className="vendor-grid">
    <span>live-verified<strong>2xx + expected vendor shape</strong></span>
    <span>live-reachable<strong>2xx, shape not confirmed</strong></span>
    <span>auth-failed<strong>401 / 403 from vendor</strong></span>
    <span>simulated<strong>no endpoint contacted</strong></span>
    <span>expired<strong>proof older than revalidate window</strong></span>
    <span>Secrets<strong>env refs only, never stored</strong></span>
   </div>
  </article>
  <WizardPanel data={data} admin={admin} busy={busy} act={act}/>
  <HealthPanel data={data} admin={admin} busy={busy} act={act}/>
  <FormCard title="Add validation target" open={!(data.targets||[]).length}>
   
   <div className="row wrap vendor-form">
    <label>Vendor<select value={form.vendor_key} disabled={!admin}
     onChange={e=>setForm({...form,vendor_key:e.target.value,endpoint:"",
      auth_type:""})}>
     {(data.catalog||[]).map(c=><option key={c.key} value={c.key}>
      {c.label} · {c.category}</option>)}</select></label>
    <label>Name<input value={form.name} disabled={!admin}
     placeholder="Slack workspace prod"
     onChange={e=>setForm({...form,name:e.target.value})}/></label>
    <label>Endpoint<input value={form.endpoint} disabled={!admin}
     placeholder={probe?.default_endpoint||"https://…"}
     onChange={e=>setForm({...form,endpoint:e.target.value})}/></label>
    <label>Credential ref (env name)<input value={form.credential_ref}
     disabled={!admin} placeholder="VENDOR_CREDENTIAL_SLACK"
     onChange={e=>setForm({...form,credential_ref:e.target.value})}/></label>
    <label>Scope<input value={form.scope_ref} disabled={!admin}
     placeholder={probe?.scope_hint||"tenant"}
     onChange={e=>setForm({...form,scope_ref:e.target.value})}/></label>
    <label>Revalidate days<input type="number" min="1" max="365"
     value={form.revalidate_days} disabled={!admin}
     onChange={e=>setForm({...form,revalidate_days:e.target.value})}/></label>
    <button disabled={busy||!admin||!form.name} onClick={()=>act(
     {action:"create_target",...form},"Target saved. Run Validate for live proof.")}>
     Save target</button>
   </div>
   {probe&&<small>{probe.description} Probe: {probe.method} {probe.probe_path}
    {" "}· auth {probe.auth_type} · expects {probe.expect_keys.join(", ")||"2xx"}</small>}
  </FormCard>
  <div className="row wrap vendor-tools">
   <label className="vendor-search"><Search size={15}/>
    <input value={query} placeholder="Search targets…" aria-label="Search targets"
     onChange={e=>setQuery(e.target.value)}/></label>
   <select value={category} aria-label="Category filter" onChange={e=>setCategory(e.target.value)}>
    <option value="all">All categories</option>
    {["application","cloud","network","security","server","devops"]
     .map(c=><option key={c} value={c}>{c}</option>)}
   </select>
  </div>
  <div className="vendor-list">
   {targets.map(t=><article key={t.id} className="card stack an-card">
    <div className="row wrap"><strong>{t.label}</strong><span>{t.name}</span>
     <span className={"an-pill "+proofClass(t.proof)}>{words(t.proof)}</span>
     <span className="an-pill">{t.category}</span>
     {t.due&&<span className="an-pill an-warn">revalidation due</span>}
     {t.fixture&&<span className="an-pill an-warn">local fixture</span>}
     {t.approval_required&&t.approval_status!=="approved"&&
      <span className="an-pill an-bad">endpoint approval pending</span>}
     {t.host_binding==="bound"&&
      <span className="an-pill an-ok">vendor host bound</span>}</div>
    <small>{t.endpoint} · credential {t.credential_ref||(admin?"none":"hidden (admin only)")}
     {t.credential_present!=null&&<>{" "}({t.credential_present?"set in server env":"not set"})</>}
     {" "}· scope {t.scope_ref||"—"} · last http {t.last_status??"—"}
     {" "}· {t.last_latency_ms??"—"} ms · checked {t.last_checked_at?fmtDate(t.last_checked_at):"never"}
     {" "}· expires {t.proof_expires_at?fmtDate(t.proof_expires_at):"n/a"}</small>
    <div className="row wrap">
     <button disabled={busy||!admin||
      (t.approval_required&&t.approval_status!=="approved")}
      onClick={()=>act(
      {action:"validate",target_id:t.id},
      `Live probe finished for ${t.name}.`)}>
      <BadgeCheck size={14}/> Validate live</button>
     {t.approval_required&&t.approval_status!=="approved"&&
      <button disabled={busy||!admin} onClick={()=>act(
       {action:"approve_target",target_id:t.id},
       "Endpoint approved by a different administrator.")}>
       Approve endpoint</button>}
     <button disabled={busy||!admin} onClick={()=>act(
      {action:"simulate",target_id:t.id},
      "Simulated evidence recorded — not live proof.")}>Simulate</button>
     <button disabled={busy||!admin} onClick={()=>act(
      {action:"delete_target",target_id:t.id},"Target deleted.")}>
      <Trash2 size={14}/> Delete</button>
    </div>
   </article>)}
   {!targets.length&&<p>No validation targets yet. Add one above or load
    sample targets (simulated proof only).</p>}
  </div>
  <article className="card stack an-card">
   <strong>Recent evidence runs</strong>
   {(data.runs||[]).slice(0,12).map(r=><small key={r.id}>
    {fmtStamp(r.checked_at)} · {r.vendor_key} · <span className={"an-pill "+
     proofClass(r.proof)}>{words(r.proof)}</span> http {r.http_status??"—"}
    {" "}· {r.latency_ms??"—"} ms · {r.trigger||"manual"}
    {" "}· attempt {r.attempt||1}
    {" "}· digest {String(r.evidence_digest).slice(0,12)}…
    {r.evidence?.note?` · ${r.evidence.note}`:""}
    {r.evidence?.reason?` · ${r.evidence.reason}`:""}</small>)}
   {!(data.runs||[]).length&&<small>No runs yet.</small>}
  </article>
 </section>;}
