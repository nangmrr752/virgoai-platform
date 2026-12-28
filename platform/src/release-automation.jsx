import { words } from "../text.mjs";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro } from "./page.jsx";
import {CheckCircle2,ClipboardCheck,Copy,Download,Rocket,RotateCcw,
 ShieldCheck,Trash2} from "lucide-react";
import "./ai-defense.css";import "./release-automation.css";
export function ReleaseAutomation({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false),
 [current,setCurrent]=useState("0.9.0-alpha"),[bump,setBump]=useState("minor"),
 [features,setFeatures]=useState("86"),[prs,setPrs]=useState(""),
 [highlights,setHighlights]=useState("");
 async function load(){try{const d=await api("operations/release-automation");
   setData(d);if(d.default_current)setCurrent(d.default_current);}
  catch(e){warn(e.message);setData({plans:[]});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{setData(await api("operations/release-automation",body));say(msg);}
  catch(e){warn(e.message);}finally{lock(false);}}
 function copy(text,label){
  navigator.clipboard?.writeText(text).then(()=>say(label+" copied."),
   ()=>warn("Copy failed — select the text manually."));}
 function download(plan){
  const blob=new Blob([plan.notes+"\n"],{type:"text/markdown"});
  const a=document.createElement("a");
  a.href=URL.createObjectURL(blob);
  a.download=`${plan.tag}-release-notes.md`;a.click();
  URL.revokeObjectURL(a.href);}
 if(!data)return <p>Loading release automation…</p>;
 const admin=data.admin,plans=data.plans||[];
 return <section className="stack alert-noise log-anomaly ai-defense release-auto">
  <PageIntro note="dry run · never publishes">Prepare a release plan — version bump, changelog section,
   release notes, QA checklist, screenshot and poster prompts, tag
   dry-run validation and rollback steps. Virgo never tags, pushes or
   publishes from here; publishing stays a separate owner gate.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  {!admin&&<small>Administrator required to create or update release plans.</small>}
  <FormCard title="New release plan" open={!plans.length}>
   
   <div className="rel-form">
    <label>Current version
     <input value={current} onChange={e=>setCurrent(e.target.value)}
      placeholder="0.9.0-alpha"/></label>
    <label>Version bump
     <select value={bump} onChange={e=>setBump(e.target.value)}>
      <option value="patch">Patch</option>
      <option value="minor">Minor</option>
      <option value="major">Major</option>
      <option value="prerelease">Prerelease</option>
     </select></label>
    <label>Feature count
     <input value={features} inputMode="numeric"
      onChange={e=>setFeatures(e.target.value)}/></label>
   </div>
   <label className="rel-wide">Merged pull requests (one per line)
    <textarea rows={4} value={prs} onChange={e=>setPrs(e.target.value)}
     placeholder={"#138 Live vendor validation pack\n#139 Real desktop terminal executor"}/></label>
   <label className="rel-wide">Highlights (one per line)
    <textarea rows={3} value={highlights}
     onChange={e=>setHighlights(e.target.value)}
     placeholder="English/Khmer throughout, account-synced"/></label>
   <div className="row wrap">
    <button disabled={busy||!admin} onClick={()=>act(
     {action:"create",current_version:current,bump,
      features:Number(features)||null,pr_lines:prs,highlights},
     "Release plan created (dry run).")}>
     <ClipboardCheck size={15}/> Create dry-run plan</button>
   </div>
  </FormCard>
  {!plans.length&&<p className="card empty-state">No release plan yet. Create a dry-run plan above.</p>}
  {plans.map(row=>{const p=row.plan||{},v=row.validation||{checks:[]};
   return <article key={row.id} className="rel-card">
    <div className="row wrap"><h3>{p.tag||row.version}</h3>
     <span className={"an-pill "+(row.status==="ready"?"an-ok":"")}>
      {words(row.status)}</span>
     <span className="an-pill">{p.current_version} → {p.version}</span>
     {p.prerelease&&<span className="an-pill">pre-release</span>}
     <span className="an-pill"><ShieldCheck size={13}/> dry run</span>
    </div>
    <div className="row wrap">
     <button disabled={busy||!admin} onClick={()=>act(
      {action:"validate",id:row.id},"Dry-run validation finished.")}>
      <CheckCircle2 size={15}/> Validate dry run</button>
     <button disabled={busy} onClick={()=>download(p)}>
      <Download size={15}/> Download notes</button>
     <button disabled={busy} onClick={()=>copy(p.notes,"Release notes")}>
      <Copy size={15}/> Copy notes</button>
     <button disabled={busy||!admin} onClick={()=>act(
      {action:"delete",id:row.id},"Release plan deleted.")}>
      <Trash2 size={15}/> Delete plan</button>
    </div>
    <h4>Dry-run validation {v.passed}/{v.total}</h4>
    <div className="row wrap">
     {(v.checks||[]).map(c=><span key={c.key}
      className={"an-pill "+(c.ok?"an-ok":"an-bad")}
      title={c.detail}>{c.ok?"✓":"✗"} {c.label}</span>)}
    </div>
    <h4>QA checklist</h4>
    <div className="rel-checks">
     {(p.checklist||[]).map(c=><label key={c.key} className="rel-check">
      <input type="checkbox" checked={!!c.done} disabled={busy||!admin}
       onChange={e=>act({action:"check",id:row.id,key:c.key,
        done:e.target.checked},"Checklist updated.")}/>
      <span>{c.label}</span></label>)}
    </div>
    <h4>Release notes</h4>
    <pre className="rel-pre">{p.notes}</pre>
    <h4>Changelog section</h4>
    <pre className="rel-pre">{p.changelog}</pre>
    <div className="rel-grid">
     <div><h4>Screenshot prompt</h4><small>{p.screenshot_prompt}</small>
      <div className="row wrap"><button disabled={busy}
       onClick={()=>copy(p.screenshot_prompt,"Screenshot prompt")}>
       <Copy size={15}/> Copy screenshot prompt</button></div></div>
     <div><h4>Poster prompt</h4><small>{p.poster_prompt}</small>
      <div className="row wrap"><button disabled={busy}
       onClick={()=>copy(p.poster_prompt,"Poster prompt")}>
       <Copy size={15}/> Copy poster prompt</button></div></div>
    </div>
    <h4><RotateCcw size={15}/> Rollback plan</h4>
    <ol className="rel-rollback">
     {(p.rollback||[]).map((s,i)=><li key={i}>{s}</li>)}
    </ol>
   </article>;})}
 </section>;}
