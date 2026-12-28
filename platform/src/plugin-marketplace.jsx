import { words } from "../text.mjs";
import { fmtDate } from "./format.js";
import React,{useEffect,useMemo,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {Blocks,Check,Download,FileJson,Play,RefreshCw,Search,
 ShieldCheck,ShieldX,Trash2,Upload,X} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";
import "./ai-defense.css";import "./plugin-marketplace.css";
function download(name,body){
 const blob=new Blob([body],{type:"application/json"});
 const a=document.createElement("a");a.href=URL.createObjectURL(blob);
 a.download=name;a.click();URL.revokeObjectURL(a.href);}
const riskClass=b=>b==="high"?"an-bad":b==="medium"?"an-warn":"an-ok";
export function PluginMarketplace({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false),
 [query,setQuery]=useState(""),[type,setType]=useState("all"),
 [publisher,setPublisher]=useState({publisher_id:"",name:"",
  public_key_pem:""}),
 [manifestText,setManifestText]=useState(""),[signature,setSignature]=useState(""),
 [evaluate,setEvaluate]=useState({plugin_id:"example-device-health",
  permission:"connectors.read",operation:"list-devices",
  egress_host:"api.example.com"}),[result,setResult]=useState(null);
 async function load(){try{setData(await api("operations/plugins"));}
  catch(e){warn(e.message);setData({publishers:[],catalog:[],
   installs:[],events:[],summary:{},permission_catalog:[]});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/plugins",body);
   if(r.catalog)setData(r);
   if(r.result)setResult(r.result);
   say(msg);return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 const catalog=useMemo(()=>(data?.catalog||[]).filter(c=>
  (type==="all"||c.type===type)&&
  (!query||`${c.name} ${c.plugin_id} ${c.publisher_id} ${c.description}`
   .toLowerCase().includes(query.toLowerCase()))),[data,query,type]);
 if(!data)return <p>Loading plugin marketplace…</p>;
 const s=data.summary||{},admin=data.admin;
 const installByPlugin=new Map((data.installs||[]).map(i=>[i.plugin_id,i]));
 return <section className="stack alert-noise log-anomaly ai-defense plugin-market">
  <PageIntro note="signed · approval-gated">Connector, runbook and widget plugins are signed declarative
   or external contracts. Virgo verifies publisher signature,
   permissions and sandbox limits, and a second administrator approves
   install/update. Plugin code is never uploaded to or executed inside
   Virgo; external connectors run only in their own container/VM sandbox.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="an-pill an-ok">{s.verified||0} verified</span>
   <span className="an-pill">{count(s.catalog||0, "catalog version(s)")}</span>
   <span className="an-pill">{s.installed||0} installed</span>
   <span className={"an-pill "+(s.pending?"an-warn":"")}>
    {s.pending||0} pending approval</span>
   <span className="an-pill">{count(s.publishers||0, "publisher(s)")}</span>
   {s.revoked>0&&<span className="an-pill an-bad">{s.revoked} revoked</span>}
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   <button disabled={busy||!admin} onClick={()=>act({action:"sample"},
    "Sample publisher and three signed plugins imported; install awaits a second administrator.")}>
    <Play size={15}/> Sample catalog</button>
   <button disabled={!data.example_manifest} onClick={()=>download(
    "virgo.plugin.json",JSON.stringify(data.example_manifest,null,2))}>
    <Download size={14}/> Example manifest</button>
  </StatBar>
  {!admin&&<small>Administrator required to register publishers, import,
   install, approve or revoke. You can inspect the catalog and evaluate
   sandbox decisions.</small>}
  <article className="card stack an-card">
   <strong><ShieldCheck size={15}/> Sandbox contract</strong>
   <div className="plugin-grid">
    <span>Execution<strong>external or declarative only</strong></span>
    <span>Isolation<strong>container / VM / none</strong></span>
    <span>Network<strong>deny-by-default egress allowlist</strong></span>
    <span>Filesystem<strong>none or read-only artifact</strong></span>
    <span>Secrets<strong>named references, values never exposed</strong></span>
    <span>Platform code<strong>never executed</strong></span>
   </div>
   <small>Permissions: {(data.permission_catalog||[])
    .map(p=>p.id).join(" · ")}</small>
  </article>
  <div className="row wrap plugin-tools">
   <label className="plugin-search"><Search size={15}/>
    <input aria-label="Search plugins" placeholder="Search catalog"
     value={query} onChange={e=>setQuery(e.target.value)}/></label>
   {["all","connector","runbook","widget"].map(t=>
    <button key={t} aria-pressed={type===t} onClick={()=>setType(t)}>
     {t}</button>)}
  </div>
  <h2>Marketplace catalog</h2>
  {!catalog.length&&<article className="card empty-state">
   <strong>No plugins in this view</strong>
   <small>Load the sample catalog or import a signed manifest.</small>
  </article>}
  {catalog.map(c=>{const install=installByPlugin.get(c.plugin_id);
   const canUpdate=install?.status==="active"&&install.version!==c.version;
   return <article key={c.id} className={"card stack an-card ad-actor ai-"+
    (c.risk_band==="high"?"critical":c.risk_band==="medium"?"medium":"low")}>
    <div className="row wrap"><Blocks size={16}/><strong>{c.name}</strong>
     <span className="an-pill">{c.type}</span>
     <span className="an-pill">v{c.version}</span>
     <span className={"an-pill "+riskClass(c.risk_band)}>
      risk {c.risk_score} · {c.risk_band}</span>
     <span className={"an-pill "+(c.verified?"an-ok":"an-bad")}>
      {c.verified?"signature verified":words(c.status)}</span>
     {install&&<span className="an-pill">{words(install.status)}</span>}
     <small>{c.plugin_id} · {c.publisher_id} · {c.license}</small></div>
    <small>{c.description}</small>
    <div className="row wrap">{c.permissions.map(p=>
     <span key={p} className="an-pill">{p}</span>)}</div>
    <small>Sandbox: {c.sandbox.execution} · {c.sandbox.isolation} ·
     egress {c.sandbox.egress_hosts.join(", ")||"none"} ·
     timeout {c.sandbox.timeout_ms}ms · memory {c.sandbox.memory_mb}MB ·
     payload {c.sandbox.max_payload_kb}KB · data {
      c.sandbox.data_classes.join(", ")}</small>
    <small>Contract: {c.type==="connector"?
      `${c.contract.endpoint} · ${c.contract.operations.map(o=>o.id).join(", ")}`:
      c.type==="runbook"?c.contract.steps.map(x=>x.title).join(" → "):
      `${c.contract.surface} · ${c.contract.visualization} · ${c.contract.fields.join(", ")}`}
     {" "}· artifact {c.artifact_digest.slice(0,19)}…</small>
    <div className="row wrap">
     {!install&&<button disabled={busy||!admin||!c.verified}
      onClick={()=>act({action:"request_install",catalog_id:c.id,
       reason:"Install requested from marketplace"},
       "Install requested; a different administrator must approve.")}>
      <Upload size={14}/> Request install</button>}
     {canUpdate&&<button disabled={busy||!admin||!c.verified}
      onClick={()=>act({action:"request_update",catalog_id:c.id,
       reason:"Update requested from marketplace"},
       "Update requested; permission expansion is shown to the approver.")}>
      Request update</button>}
     <button disabled={busy||!admin||c.status!=="active"}
      onClick={()=>act({action:"revoke_catalog",catalog_id:c.id,
       reason:"Revoked from marketplace"},
       "Catalog version revoked; active installs were revoked.")}>
      <ShieldX size={14}/> Revoke version</button>
    </div>
   </article>;})}
  <h2>Installs &amp; approvals</h2>
  {!(data.installs||[]).length&&<small className="card empty-state">No install requests yet.</small>}
  {(data.installs||[]).map(i=><article key={i.id}
   className={"card stack an-card ad-actor ai-"+
    (i.status==="active"?"low":i.status.includes("pending")?"medium":"critical")}>
   <div className="row wrap"><strong>{i.name}</strong>
    <span className="an-pill">{i.type}</span>
    <span className="an-pill">v{i.version}</span>
    {i.target_version&&<span className="an-pill an-warn">
     → v{i.target_version}</span>}
    <span className={"an-pill "+(i.status==="active"?"an-ok":
     i.status.includes("pending")?"an-warn":"an-bad")}>{words(i.status)}</span>
    <small>{i.plugin_id} · requested by #{i.requested_by||"—"}
     {i.approved_by?` · approved by #${i.approved_by}`:""}</small></div>
   <small>Requested: {(i.requested_permissions||[]).join(", ")||"none"}
    {i.permission_expansion?.length?
     ` · NEW permissions: ${i.permission_expansion.join(", ")}`:""}
    {i.reason?` · ${i.reason}`:""}</small>
   <div className="row wrap">
    {i.status.includes("pending")&&<>
     <button disabled={busy||!admin||!i.can_decide}
      title={i.can_decide?"":"Requester cannot approve their own plugin"}
      onClick={()=>act({action:"approve_install",install_id:i.id,
       reason:"Approved after permission and sandbox review"},
       "Plugin approved and active.")}><Check size={14}/> Approve</button>
     <button disabled={busy||!admin||!i.can_decide}
      onClick={()=>act({action:"reject_install",install_id:i.id,
       reason:"Rejected after review"},"Plugin request rejected.")}>
      <X size={14}/> Reject</button>
     {!i.can_decide&&<small>A different administrator must decide.</small>}
    </>}
    {i.status==="active"&&<button disabled={busy||!admin}
     onClick={()=>act({action:"disable_install",install_id:i.id,
      reason:"Disabled from marketplace"},"Plugin disabled.")}>
     Disable</button>}
    {i.status==="disabled"&&<button disabled={busy||!admin}
     onClick={()=>act({action:"enable_install",install_id:i.id,
      reason:"Re-enabled from marketplace"},"Plugin enabled.")}>
     Enable</button>}
    {i.status!=="revoked"&&<button disabled={busy||!admin}
     onClick={()=>act({action:"revoke_install",install_id:i.id,
      reason:"Revoked from marketplace"},"Plugin install revoked.")}>
     <Trash2 size={14}/> Revoke</button>}
   </div>
  </article>)}
  <h2>Publishers</h2>
  {!(data.publishers||[]).length&&<p className="card empty-state">Nothing here yet.</p>}
  {(data.publishers||[]).map(p=><article key={p.id}
   className="card stack an-card"><div className="row wrap">
   <ShieldCheck size={15}/><strong>{p.name}</strong>
   <span className={"an-pill "+(p.status==="active"?"an-ok":"an-bad")}>
    {words(p.status)}</span><small>{p.publisher_id} · {p.fingerprint.slice(0,24)}…</small>
   <button disabled={busy||!admin||p.status!=="active"}
    onClick={()=>act({action:"revoke_publisher",
     publisher_id:p.publisher_id,reason:"Publisher revoked from marketplace"},
     "Publisher revoked; its active installs were revoked.")}>
    <ShieldX size={14}/> Revoke publisher</button></div></article>)}
  <FormCard title={<><FileJson size={15}/> Import manifest</>} open={!catalog.length}>
   
   <div className="row wrap plugin-form">
    <label className="field"><span>Publisher ID</span><input placeholder="publisher-id"
     value={publisher.publisher_id} onChange={e=>setPublisher(
      {...publisher,publisher_id:e.target.value})}/></label>
    <label className="field"><span>Publisher name</span><input placeholder="Publisher name"
     value={publisher.name} onChange={e=>setPublisher(
      {...publisher,name:e.target.value})}/></label>
    <label className="field"><span>Publisher public key</span><textarea placeholder="Ed25519 public key PEM only"
     value={publisher.public_key_pem} onChange={e=>setPublisher(
      {...publisher,public_key_pem:e.target.value})}/></label>
    <button disabled={busy||!admin||!publisher.publisher_id||
     !publisher.public_key_pem} onClick={()=>act(
      {action:"register_publisher",...publisher},"Publisher registered.")}>
     Register publisher</button>
   </div>
   <label className="field"><span>Signed plugin manifest JSON</span><textarea className="plugin-json"
    placeholder="Paste signed manifest JSON (declarative/external contract only)"
    value={manifestText} onChange={e=>setManifestText(e.target.value)}/></label>
   <div className="row wrap plugin-form">
    <label className="field"><span>Manifest signature</span><input placeholder="Ed25519 signature (base64)"
     value={signature} onChange={e=>setSignature(e.target.value)}/></label>
    <button disabled={busy||!admin||!manifestText||!signature}
     onClick={()=>act({action:"import_manifest",manifest:manifestText,
      signature},"Signed manifest verified and imported.")}>
     <Upload size={14}/> Verify + import</button>
    <small>Sign offline with scripts/sign-plugin-manifest.mjs.
     Private keys and code fields are refused.</small>
   </div>
  </FormCard>
  <FormCard title={<><ShieldCheck size={15}/> Evaluate sandbox call</>}>
   
   <div className="row wrap plugin-form">
    {["plugin_id","permission","operation","egress_host"].map(k=>
     <input key={k} aria-label={k} placeholder={k} value={evaluate[k]}
      onChange={e=>setEvaluate({...evaluate,[k]:e.target.value})}/>)}
    <button disabled={busy} onClick={()=>act(
     {action:"evaluate_call",...evaluate},"Sandbox decision evaluated; nothing executed.")}>
     Evaluate only</button>
   </div>
   {result&&<small className={result.allowed?"ops-good":"ops-warn"}>
    {result.allowed?"Allowed":"Denied"} · {result.status} · {result.reason}
    {" "}· execution: {result.execution}</small>}
  </FormCard>
  <h2>Recent events</h2>
  {!(data.events||[]).length&&<p className="card empty-state">Nothing here yet.</p>}
  {(data.events||[]).slice(0,12).map(e=><article key={e.id}
   className="card stack an-card"><div className="row wrap">
   <strong>{words(e.action)}</strong><span className="an-pill">{e.plugin_id}</span>
   <small>{e.actor} · {fmtDate(e.created_at)}</small>
   </div></article>)}
 </section>;}
