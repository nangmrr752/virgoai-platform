import React,{useEffect,useRef,useState} from "react";
import {Bell,BellOff,Check,Download,Fingerprint,Play,RefreshCw,
 ShieldCheck,Smartphone,X} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";
import "./ai-defense.css";import "./mobile-pwa.css";
const SOURCE_LABEL={incident:"Incident triage",
 remediation:"Remediation",pentest:"Pentest",computer:"Computer call",
 retention:"Retention purge"};
const b64uToBuf=s=>{const pad="=".repeat((4-s.length%4)%4);
 const raw=atob((s+pad).replace(/-/g,"+").replace(/_/g,"/"));
 return Uint8Array.from(raw,c=>c.charCodeAt(0)).buffer;};
const bufToB64u=b=>btoa(String.fromCharCode(...new Uint8Array(b)))
 .replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
export function MobilePwa({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
  [note,say]=useState(""),[busy,lock]=useState(false),
  [filter,setFilter]=useState("all"),[installEvt,setInstall]=useState(null),
  [stepUp,setStepUp]=useState(null),[confirmKey,setConfirm]=useState("");
 const installRef=useRef(null);
 async function load(){try{setData(await api("operations/mobile-pwa"));}
  catch(e){warn(e.message);setData({items:[],summary:{by_source:{}},
   push:{subscriptions:[]},webauthn:{credentials:[]},policy:{}});}}
 useEffect(()=>{load();
  const onPrompt=e=>{e.preventDefault();installRef.current=e;
   setInstall(e);};
  window.addEventListener("beforeinstallprompt",onPrompt);
  return ()=>window.removeEventListener("beforeinstallprompt",onPrompt);},
  []);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/mobile-pwa",body);
   if(r.items)setData(r);if(msg)say(msg);return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 async function ensureStepUp(){
  if(stepUp&&stepUp.expires>Date.now())return stepUp.token;
  if(!data.webauthn.step_up_enforced)return null;
  if(!data.webauthn.credentials.length)
   throw Error("Policy requires passkey step-up: register a passkey below first");
  const {options}=await api("operations/mobile-pwa",
   {action:"webauthn_assert_options"});
  const cred=await navigator.credentials.get({publicKey:{
   ...options,challenge:b64uToBuf(options.challenge),
   allowCredentials:options.allowCredentials.map(c=>
    ({...c,id:b64uToBuf(c.id)}))}});
  const r=await api("operations/mobile-pwa",{action:"webauthn_assert",
   response:{id:cred.id,
    clientDataJSON:bufToB64u(cred.response.clientDataJSON),
    authenticatorData:bufToB64u(cred.response.authenticatorData),
    signature:bufToB64u(cred.response.signature)}});
  setStepUp({token:r.step_up_token,expires:Date.now()+290000});
  return r.step_up_token;}
 async function decide(item,approve){
  if(confirmKey!==item.key+(approve?":yes":":no")){
   setConfirm(item.key+(approve?":yes":":no"));return;}
  setConfirm("");lock(true);warn("");say("");
  try{const token=await ensureStepUp();
   const r=await api("operations/mobile-pwa",{action:"decide",
    source:item.source,id:item.id,approve,step_up_token:token});
   if(r.items)setData(r);
   say(r.decided?.message||"Decision recorded");}
  catch(e){warn(e.message);}finally{lock(false);}}
 async function registerPasskey(){
  lock(true);warn("");say("");
  try{
   if(!window.PublicKeyCredential)
    throw Error("Passkeys need a secure context (https or localhost) and a supported browser");
   const {options}=await api("operations/mobile-pwa",
    {action:"webauthn_register_options"});
   const cred=await navigator.credentials.create({publicKey:{
    ...options,challenge:b64uToBuf(options.challenge),
    user:{...options.user,id:b64uToBuf(options.user.id)},
    excludeCredentials:options.excludeCredentials.map(c=>
     ({...c,id:b64uToBuf(c.id)}))}});
   const r=await api("operations/mobile-pwa",
    {action:"webauthn_register",label:navigator.platform||"This device",
     response:{id:cred.id,
      clientDataJSON:bufToB64u(cred.response.clientDataJSON),
      attestationObject:bufToB64u(cred.response.attestationObject)}});
   if(r.items)setData(r);
   say("Passkey registered — decisions now need biometric step-up");}
  catch(e){warn(e.message);}finally{lock(false);}}
 async function enablePush(){
  lock(true);warn("");say("");
  try{
   if(!("serviceWorker" in navigator)||!("PushManager" in window))
    throw Error("Web Push needs an installed PWA / supported browser over https");
   const permission=await Notification.requestPermission();
   if(permission!=="granted")
    throw Error("Notification permission was not granted");
   const reg=await navigator.serviceWorker.ready;
   const sub=await reg.pushManager.subscribe({userVisibleOnly:true,
    applicationServerKey:b64uToBuf(data.push.vapid_public_key)});
   const r=await api("operations/mobile-pwa",
    {action:"push_subscribe",subscription:sub.toJSON(),
     user_agent:navigator.userAgent});
   if(r.items)setData(r);
   say("Push alerts on for this device");}
  catch(e){warn(e.message);}finally{lock(false);}}
 async function disablePush(){
  lock(true);warn("");say("");
  try{const reg=await navigator.serviceWorker.ready;
   const sub=await reg.pushManager.getSubscription();
   if(sub){await api("operations/mobile-pwa",
     {action:"push_unsubscribe",endpoint:sub.endpoint});
    await sub.unsubscribe();}
   await load();say("Push alerts off for this device");}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading mobile approvals…</p>;
 const s=data.summary||{},items=(data.items||[])
  .filter(i=>filter==="all"||i.source===filter);
 const installed=window.matchMedia?.("(display-mode: standalone)")
  .matches;
 return <section className="stack alert-noise log-anomaly ai-defense mobile-pwa">
  <div className="row wrap"><Smartphone/><h2>Mobile approvals</h2>
   <span className="an-badge">respond · pwa</span></div>
  <small>One phone inbox for incident triage, remediation plans,
   pentest intents, computer exact-calls and retention purges.
   Deciding here reuses each queue's own guards — administrator,
   independent review, different operator, expiry — and approval
   still does not execute anything by itself. Install Virgo, turn
   on push, and register a passkey so decisions need biometric
   step-up.</small>
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <div className="row wrap">
   <span className={"an-pill "+(s.total?"an-bad":"an-ok")}>
    {s.total||0} waiting</span>
   <span className="an-pill">{s.decidable||0} you can decide</span>
   {Object.entries(SOURCE_LABEL).map(([key,label])=>
    <span key={key} className="an-pill">{label} {s.by_source?.[key]||0}
    </span>)}
   <button disabled={busy} onClick={load}><RefreshCw size={15}/>
    Refresh</button>
   {data.admin&&<button disabled={busy}
    onClick={()=>act({action:"sample"},
     "Sample approval items registered (synthetic).")}>
    <Play size={15}/> Sample items</button>}
  </div>
  <div className="mpwa-cards">
   <article className="mpwa-card">
    <h3><Download size={16}/> Install app</h3>
    <p>{installed?"Running as an installed app.":
     installEvt?"Add Virgo to your home screen for the full-screen approval inbox and offline shell.":
     "Use your browser menu → Add to Home Screen. The offline shell caches only static files; approvals always load live."}
    </p>
    {installEvt&&!installed&&<button disabled={busy}
     onClick={async()=>{installRef.current?.prompt();
      const choice=await installRef.current?.userChoice;
      if(choice?.outcome==="accepted")say("Virgo installed");
      setInstall(null);}}>Install Virgo</button>}
    <span className="an-pill">manifest + service worker</span>
   </article>
   <article className="mpwa-card">
    <h3><Bell size={16}/> Push alerts</h3>
    <p>{data.push.subscriptions.length} device(s) subscribed ·
     VAPID {data.push.source}{data.push.persistent?"":" (ephemeral — set SETTINGS_KEY or VAPID keys to persist)"}.
     {data.policy.push_enabled?"":" Push is off by policy."}</p>
    <div className="row wrap">
     <button disabled={busy||!data.push.vapid_public_key}
      onClick={enablePush}><Bell size={15}/> Enable on this device</button>
     <button disabled={busy} onClick={disablePush}>
      <BellOff size={15}/> Disable</button>
     <button disabled={busy||!data.push.subscriptions.length}
      onClick={()=>act({action:"push_test"},"Test push sent.")}>
      Send test</button>
    </div>
    {data.push.subscriptions.map(sub=><small key={sub.id}>
     {sub.endpoint_host} · failures {sub.failures}
     {sub.last_ok_at?` · last ok ${new Date(sub.last_ok_at)
      .toLocaleString()}`:""}</small>)}
   </article>
   <article className="mpwa-card">
    <h3><Fingerprint size={16}/> Passkey step-up</h3>
    <p>{data.webauthn.credentials.length?
     `${data.webauthn.credentials.length} passkey(s) registered — decisions need biometric step-up (5-minute window).`:
     data.policy.require_step_up?
      "Policy requires step-up for everyone: register a passkey to decide.":
      "No passkey yet. Register one and decisions from this account will need biometric step-up."}
    </p>
    <div className="row wrap">
     <button disabled={busy} onClick={registerPasskey}>
      <Fingerprint size={15}/> Register passkey</button>
     {data.webauthn.credentials.map(c=><span key={c.id}
      className="an-pill">{c.label}
      <button aria-label={`Remove ${c.label}`} disabled={busy}
       onClick={()=>act({action:"credential_delete",
        credential_id:c.id},"Passkey removed.")}>
       <X size={13}/></button></span>)}
    </div>
    <small>RP ID {data.webauthn.rp_id} · attestation none ·
     ES256/RS256</small>
   </article>
   {data.admin&&<article className="mpwa-card">
    <h3><ShieldCheck size={16}/> Policy</h3>
    <label><input type="checkbox" disabled={busy}
     checked={Boolean(data.policy.require_step_up)}
     onChange={e=>act({action:"policy",
      require_step_up:e.target.checked,
      push_enabled:data.policy.push_enabled},"Policy saved.")}/>
     Require passkey step-up for everyone</label>
    <label><input type="checkbox" disabled={busy}
     checked={data.policy.push_enabled!==false}
     onChange={e=>act({action:"policy",
      require_step_up:data.policy.require_step_up,
      push_enabled:e.target.checked},"Policy saved.")}/>
     Web Push enabled</label>
   </article>}
  </div>
  <div className="row wrap" role="tablist" aria-label="Approval source">
   {["all",...Object.keys(SOURCE_LABEL)].map(key=>
    <button key={key} aria-pressed={filter===key}
     onClick={()=>setFilter(key)}>
     {key==="all"?"All":SOURCE_LABEL[key]}</button>)}
  </div>
  {!items.length&&<p className="mpwa-empty">
   <ShieldCheck size={18}/> Nothing waiting
   {filter!=="all"?` in ${SOURCE_LABEL[filter]}`:""}. New approvals
   land here and by push.</p>}
  <div className="mpwa-list">
   {items.map(item=><article key={item.key}
     className={"mpwa-item "+(item.severity||"")}>
    <div className="row wrap">
     <span className="an-badge">{SOURCE_LABEL[item.source]}</span>
     <span className="an-pill">{item.severity}</span>
     <small>{new Date(item.created_at).toLocaleString()}
      {item.expires_at?` · expires ${new Date(item.expires_at)
       .toLocaleString()}`:""}</small>
    </div>
    <h3>{item.title}</h3>
    <p>{item.detail}</p>
    {item.blocked_reason&&<small className="mpwa-blocked">
     {item.blocked_reason}</small>}
    <div className="row wrap mpwa-actions">
     <button className="mpwa-approve"
      disabled={busy||!item.can_decide}
      onClick={()=>decide(item,true)}>
      <Check size={16}/> {confirmKey===item.key+":yes"?
       "Tap again to approve":"Approve"}</button>
     <button className="mpwa-reject"
      disabled={busy||!item.can_decide}
      onClick={()=>decide(item,false)}>
      <X size={16}/> {confirmKey===item.key+":no"?
       "Tap again to reject":"Reject"}</button>
     <a href={item.link}>Open full view</a>
    </div>
   </article>)}
  </div>
 </section>;}
