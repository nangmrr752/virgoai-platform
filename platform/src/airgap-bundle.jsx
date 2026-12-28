import { words } from "../text.mjs";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {Download,PackageCheck,Play,RefreshCw,ShieldCheck,Upload} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";import "./ai-defense.css";
import "./airgap-bundle.css";
export function AirgapBundle({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false),
 [paste,setPaste]=useState("");
 async function load(){try{setData(await api("operations/airgap"));}
  catch(e){warn(e.message);setData({bundles:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/airgap",body);
   if(r.bundles)setData(r);
   say(msg+(r.plan?` ${r.plan.summary}.`:"")+
    (r.verified!=null?` Verified: ${r.verified?"yes":"NO"}.`:""));
   if(r.export){
    const blob=new Blob([JSON.stringify(r.export,null,2)],
     {type:"application/json"});
    const a=document.createElement("a");
    a.href=URL.createObjectURL(blob);
    a.download=`virgo-airgap-${r.export.manifest.version}.json`;
    a.click();URL.revokeObjectURL(a.href);}
   return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading air-gap bundles…</p>;
 const s=data.summary||{};
 const current=(data.bundles||[])[0];
 return <section className="stack alert-noise log-anomaly ai-defense airgap">
  <PageIntro note="offline">Run Virgo in a disconnected site from a signed bundle: every
   image pinned by digest, bundle files checksummed, compose/Helm set
   to never pull, and a local model (placeholder until the model file
   is transferred). Sign offline with scripts/airgap-bundle.mjs,
   carry the bundle in, verify the signature and checksums here
   before importing an update. Bundles carry no secrets and Virgo
   fetches nothing for them.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="an-pill">{count(s.bundles||0, "bundle(s)")}</span>
   <span className="an-pill an-ok">{s.verified||0} verified</span>
   <span className={"an-pill "+(s.ready?"an-ok":"an-bad")}>
    {s.ready||0} ready</span>
   <span className="an-pill">current {s.current_version||"—"}</span>
   <span className="an-pill">readiness {s.readiness_score??"—"}/100</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   {data.admin&&<button disabled={busy}
    onClick={()=>act({action:"sample"},
     "Sample bundle registered (synthetic digests, demo signer).")}>
    <Play size={15}/> Sample bundle</button>}
  </StatBar>
  {current&&<article className="card stack an-card">
   <strong>Readiness — {current.version}</strong>
   {current.readiness.checks.map(c=><div key={c.id} className="row wrap">
    <span className={"an-pill "+(c.status==="pass"?"an-ok":"an-bad")}>
     {words(c.status)}</span>
    <span>{c.label}</span><small>{c.detail}</small></div>)}
  </article>}
  {data.admin&&<FormCard title="Import update bundle" open={!(data.bundles||[]).length}>
   
   <label className="field"><span>Bundle JSON</span><textarea rows={5} value={paste}
    placeholder="Paste the signed bundle export JSON (manifest + signature + public key). Private keys and secrets are refused."
    onChange={e=>setPaste(e.target.value)}/></label>
   <div className="row wrap">
    <button disabled={busy||!paste.trim()}
     onClick={()=>act({action:"import",bundle:paste},
      "Bundle imported.")}>
     <Upload size={15}/> Import + verify</button>
    <small>Signature is verified on import; a tampered manifest is
     refused. The update plan compares image digests with the
     current bundle.</small>
   </div>
  </FormCard>}
  {(data.bundles||[]).map(b=><article key={b.id}
   className={"card stack an-card ad-actor ai-"+
    (b.status==="verified"?"low":"high")}>
   <div className="row wrap">
    <ShieldCheck size={16}/><strong>{b.name} {b.version}</strong>
    <span className={"an-pill "+(b.status==="verified"?"an-ok":"an-bad")}>
     {words(b.status)}</span>
    <span className="an-pill">readiness {b.readiness.score}/100</span>
    <small>{b.digest.slice(0,26)}…{b.signer?" · "+b.signer:""}
     {b.fingerprint?" · "+b.fingerprint.slice(0,26)+"…":""}</small>
   </div>
   <div className="row wrap">
    {b.manifest.images.map(i=><span key={i.name} className="an-pill">
     {i.name}@{i.digest.slice(7,19)}… ({i.role})</span>)}
    <span className="an-pill">model {b.manifest.model.name}
     {b.manifest.model.placeholder?" (placeholder)":""}</span>
    <span className="an-pill">{count(b.manifest.files.length, "file checksum(s)")}</span>
    <span className="an-pill">migration {b.manifest.migration||"—"}</span>
   </div>
   {b.manifest.notes&&<small>{b.manifest.notes}</small>}
   <div className="row wrap">
    <button disabled={busy}
     onClick={()=>act({action:"export",bundle_id:b.id},
      "Bundle export downloaded.")}>
     <Download size={15}/> Export JSON</button>
    {data.admin&&<button disabled={busy}
     onClick={()=>act({action:"verify",bundle_id:b.id},
      "Re-verification done.")}>
     <ShieldCheck size={15}/> Re-verify</button>}
   </div>
  </article>)}
  {!current&&<p className="card empty-state">No bundle yet. Register the sample to see the
   readiness checklist, or import a signed bundle export.</p>}
 </section>;}
