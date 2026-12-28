import { words } from "../text.mjs";
import { fmtDate, fmtDay } from "./format.js";
import React,{useEffect,useState} from "react";
import { PageIntro, StatBar, count } from "./page.jsx";
import {BadgeCheck,Play,RefreshCw,ShieldCheck,ShieldX} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";import "./ai-defense.css";
import "./executor-provenance.css";
const KIND_LABEL={pentest:"Pentest",computer:"Computer",
 ssh_winrm:"SSH / WinRM",lan_relay:"LAN relay"};
export function ExecutorProvenance({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false);
 async function load(){try{setData(await api("operations/provenance"));}
  catch(e){warn(e.message);setData({signers:[],manifests:[],policies:[],
   log:[],summary:{},chain:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/provenance",body);
   if(r.manifests)setData(r);
   say(msg+(r.result?` ${r.result.status}: ${r.result.reason}`:""));
   return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading executor provenance…</p>;
 const s=data.summary||{},chain=data.chain||{};
 return <section className="stack alert-noise log-anomaly ai-defense provenance">
  <PageIntro note="supply-chain trust">Ed25519-signed manifests bind each executor — pentest, computer,
   SSH/WinRM and LAN relay — to an image digest, version, capabilities and
   SBOM hash. Dispatch verifies the newest manifest against the trusted
   signer registry: revoked, expired or badly signed manifests always
   block; requiring a manifest per kind is a policy switch. Every
   registration, revocation, policy change and dispatch decision lands in
   a hash-chained transparency log. Private keys never enter Virgo — sign
   offline, import the signature.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="an-pill">{count(s.signers||0, "active signer(s)")}</span>
   <span className="an-pill">{count(s.manifests||0, "manifest(s)")}</span>
   <span className="an-pill an-ok">{s.verified||0} verified</span>
   <span className={"an-pill "+(s.blocked?"an-bad":"an-ok")}>
    {s.blocked||0} blocked</span>
   <span className="an-pill">{count(s.required||0, "kind(s)")} require signing</span>
   <span className={"an-pill "+(chain.ok?"an-ok":"an-bad")}>
    transparency chain {chain.ok?"intact":"BROKEN"} · {chain.entries||0} entries</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   {data.admin&&<button disabled={busy}
    onClick={()=>act({action:"sample"},
     "Sample signer + 4 signed manifests registered.")}>
    <Play size={15}/> Sample signed manifests</button>}
  </StatBar>
  <div className="row wrap">
   {(data.policies||[]).map(p=><span key={p.executor_kind} className="an-pill">
    {KIND_LABEL[p.executor_kind]||p.executor_kind}: {p.required?"required":"optional"}
    {data.admin&&<button disabled={busy} className="prov-toggle"
     onClick={()=>act({action:"set_policy",executor_kind:p.executor_kind,
      required:!p.required},
      `${KIND_LABEL[p.executor_kind]} policy updated.`)}>
     {p.required?"Make optional":"Require"}</button>}
    <button disabled={busy} className="prov-toggle"
     onClick={()=>act({action:"verify_dispatch",
      executor_kind:p.executor_kind},"Dispatch check:")}>
     Verify dispatch</button>
   </span>)}
  </div>
  {(data.signers||[]).map(sg=><article key={sg.id}
   className="card stack an-card">
   <div className="row wrap"><ShieldCheck size={16}/>
    <strong>{sg.signer_id}</strong><span>{sg.name}</span>
    <span className={"an-pill "+(sg.status==="active"?"an-ok":"an-bad")}>
     {words(sg.status)}</span>
    <small>{sg.fingerprint?.slice(0,26)}…</small>
    {sg.expires_at&&<small>expires {fmtDay(sg.expires_at)}</small>}
    {data.admin&&sg.status==="active"&&<button disabled={busy}
     onClick={()=>act({action:"revoke_signer",signer_id:sg.signer_id,
      reason:"Revoked from provenance console"},"Signer revoked.")}>
     <ShieldX size={14}/> Revoke signer</button>}
   </div>
  </article>)}
  {(data.manifests||[]).map(m=><article key={m.id}
   className={"card stack an-card ad-actor ai-"+
    (m.verification==="verified"?"low":"critical")}>
   <div className="row wrap">
    <strong>{KIND_LABEL[m.executor_kind]||m.executor_kind} · {m.name} {m.version}</strong>
    <span className={"an-pill "+(m.verification==="verified"?"an-ok":"an-bad")}>
     {m.verification}</span>
    <span className="an-pill">{words(m.status)}</span>
    <small>signed by {m.signer_id} · expires {fmtDay(m.expires_at)}</small>
   </div>
   <small>Image {m.image_digest.slice(0,26)}… · SBOM {m.sbom_hash.slice(0,26)}… ·
    capabilities {(m.capabilities||[]).join(", ")}</small>
   <small>{m.verification_reason}</small>
   {data.admin&&m.status==="active"&&<div className="row wrap">
    <button disabled={busy}
     onClick={()=>act({action:"revoke_manifest",id:m.id,
      reason:"Revoked from provenance console"},"Manifest revoked.")}>
     <ShieldX size={14}/> Revoke manifest</button>
   </div>}
  </article>)}
  <h2>Transparency log</h2>
  {!(data.log||[]).length&&<p className="card empty-state">Nothing here yet.</p>}
  {(data.log||[]).slice(0,20).map(e=><article key={e.id}
   className="card stack an-card">
   <div className="row wrap"><strong>#{e.id} {words(e.action)}</strong>
    <span>{e.subject}</span>
    <small>{fmtDate(e.created_at)}</small></div>
   <small>hash {String(e.entry_hash).slice(0,20)}… ← prev {String(e.prev_hash).slice(0,20)}…</small>
  </article>)}
 </section>;}
