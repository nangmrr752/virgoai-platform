import { many, words } from "../text.mjs";
import { fmtDate } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {GitBranch,Upload,RefreshCw,Archive,RotateCcw,Undo2,Waypoints} from "lucide-react";
import "./gitops.css";
const gateClass=g=>g==="block"?"go-bad":g==="caution"?"go-warn":"go-ok";
const syncClass=s=>s==="synced"?"go-ok":s==="failed"?"go-bad":
 s==="out_of_sync"||s==="syncing"?"go-warn":"go-off";
const healthClass=h=>h==="healthy"?"go-ok":
 h==="degraded"||h==="missing"?"go-bad":
 h==="progressing"||h==="suspended"?"go-warn":"go-off";
export function Gitops({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),[showAll,setShowAll]=useState(false),
  [openRollback,setOpenRollback]=useState(null),
  [form,setForm]=useState({name:"",owner:"",environment:"production",content:""});
 async function load(){try{setData(await api("operations/gitops"));}
  catch(e){warn(e.message);setData({snapshots:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/gitops",body);
   if(r.snapshots)setData(r);
   say(msg+(r.incidents_created?" · incident raised":"")+
    (r.resolved?" · incident auto-resolved":""));return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading GitOps tracker…</p>;
 const snaps=data.snapshots||[],s=data.summary||{};
 const f=(k,v)=>setForm({...form,[k]:v});
 async function onFile(e){const file=e.target.files?.[0];if(!file)return;
  f("content",await file.text());
  if(!form.name)f("name",file.name.replace(/\.(json|csv|yaml|yml)$/i,""));}
 const visible=showAll?snaps:snaps.slice(0,6);
 return <section className="stack gitops">
  <PageIntro note="Argo CD · Flux · drift + rollback">Paste or upload an Argo CD Application export
   (<code>kubectl get applications -n argocd -o json</code>), a Flux
   Kustomization/HelmRelease export, or a generic JSON/CSV list. Virgo scores
   every application for sync, health and drift from Git, diffs each fleet
   snapshot against the previous one (added/removed, revision changes, newly
   drifted/degraded, recovered), opens a deduped incident on
   degraded/missing/failed apps, and drafts rollback guidance per app.
   Virgo holds no cluster credentials and never syncs or rolls back.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="go-pill">{count(s.fleets||0, "fleet(s)")}</span>
   <span className="go-pill">{count(s.apps||0, "application(s)")}</span>
   <span className={"go-pill "+(s.drifted?"go-warn":"go-ok")}>{s.drifted||0} drifted</span>
   <span className={"go-pill "+(s.degraded?"go-bad":"go-ok")}>{s.degraded||0} degraded</span>
   <span className={"go-pill "+(s.sync_failed?"go-bad":"go-ok")}>{s.sync_failed||0} sync failed</span>
   <span className="go-pill go-ok">{s.healthy||0} healthy</span>
   <span className="go-pill">worst risk {s.worst_risk??"—"}/100</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
  </StatBar>
  <FormCard title="Ingest GitOps snapshot" open={!snaps.length}>
   
   <div className="fields">
    <label className="field"><span>Fleet name</span><input value={form.name} placeholder="Fleet / cluster e.g. prod-fleet" style={{flex:1,minWidth:180}}
     onChange={e=>f("name",e.target.value)}/></label>
    <label className="field"><span>Owner</span><input value={form.owner} placeholder="Owner" onChange={e=>f("owner",e.target.value)}/></label>
    <label className="field"><span>Environment</span><select value={form.environment} onChange={e=>f("environment",e.target.value)}>
     {["production","staging","development"].map(x=>
      <option key={x} value={x}>{x}</option>)}
    </select></label>
    <label className="go-file"><Upload size={15}/> Upload file
     <input type="file" accept=".json,.csv" hidden onChange={onFile}/></label>
   </div>
   <label className="field"><span>GitOps export content</span><textarea value={form.content} rows={6} placeholder={'Paste Argo CD / Flux JSON or CSV…\n{"kind":"ApplicationList","items":[{"metadata":{"name":"web"},"status":{"sync":{"status":"OutOfSync"},"health":{"status":"Degraded"}}}]}'}
    onChange={e=>f("content",e.target.value)}/></label>
   <div className="row wrap">
    <button disabled={busy||!form.name||!form.content}
     onClick={async()=>{const r=await act({action:"ingest",...form},
      "GitOps snapshot ingested and scored.");if(r)f("content","");}}>
     <Waypoints size={15}/> Ingest &amp; score</button>
    <button disabled={busy} onClick={()=>act({action:"sample"},
     "Sample fleet loaded — note the drifted, degraded checkout-api.")}>
     Sample fleet</button>
    <small>Max 300 KB pasted · up to 1,000 applications · snapshots kept for diffing</small>
   </div>
  </FormCard>
  {!snaps.length&&<article className="card empty-state"><strong>No GitOps snapshots yet.</strong>
   <p>Ingest one above, or load the sample to see drift scoring and rollback guidance.</p></article>}
  {visible.map(x=>{const sum=x.summary||{},d=x.diff;
   return <article className="card stack go-card" key={x.id}>
   <div className="row wrap"><strong>{x.name}</strong>
    <span className={"go-pill "+gateClass(sum.gate)}>
     risk {sum.risk}/100 · {String(sum.gate||"").toUpperCase()}</span>
    <span className="go-pill">{x.format}</span>
    <span className="go-pill">{sum.total} apps</span>
    {!!sum.clusters&&<span className="go-pill">{count(sum.clusters, "cluster(s)")}</span>}
    {x.environment&&<span className="go-pill">{x.environment}</span>}
    {x.owner&&<span className="go-pill">owner {x.owner}</span>}
    {x.status!=="active"&&<span className="go-pill go-off">{words(x.status)}</span>}
    <small className="right">{fmtDate(x.created_at)}</small>
   </div>
   <div className="go-riskbar" role="img" aria-label={`Risk ${sum.risk} of 100`}>
    <i className={gateClass(sum.gate)} style={{width:(sum.risk||0)+"%"}}/></div>
   <div className="row wrap">
    <span className="go-pill go-ok">{sum.synced||0} synced</span>
    <span className={"go-pill "+(sum.out_of_sync?"go-warn":"go-ok")}>{sum.out_of_sync||0} out of sync</span>
    <span className={"go-pill "+(sum.sync_failed?"go-bad":"go-ok")}>{sum.sync_failed||0} sync failed</span>
    <span className="go-pill go-ok">{sum.healthy||0} healthy</span>
    <span className={"go-pill "+(sum.degraded?"go-bad":"go-ok")}>{sum.degraded||0} degraded</span>
    <span className={"go-pill "+(sum.progressing?"go-warn":"go-ok")}>{sum.progressing||0} progressing</span>
    <span className="go-pill">{sum.auto_sync||0} auto-sync</span>
    {!!Object.keys(sum.controllers||{}).length&&<span className="go-pill">
     {Object.entries(sum.controllers).map(([k,v])=>`${k} ${v}`).join(" · ")}</span>}
   </div>
   <small>Why: {(sum.reasons||[]).join(" · ")}</small>
   {d&&<div className="go-diff">
    <strong>Diff vs previous snapshot</strong>
    <span className="go-pill">risk {d.risk_before} → {d.risk_after}</span>
    <span className="go-pill">+{d.counts.added} added</span>
    <span className="go-pill">−{d.counts.removed} removed</span>
    <span className="go-pill">{d.counts.revision_changed} revision-changed</span>
    <span className={"go-pill "+(d.counts.newly_drifted?"go-warn":"go-ok")}>
     {d.counts.newly_drifted} newly drifted</span>
    <span className={"go-pill "+(d.counts.newly_degraded?"go-bad":"go-ok")}>
     {d.counts.newly_degraded} newly degraded</span>
    <span className="go-pill go-ok">{d.counts.recovered} recovered</span>
    {!!(d.revision_changed.length||d.newly_drifted.length||d.recovered.length)&&
     <small>{[...d.revision_changed.map(v=>"rev: "+v),
      ...d.newly_drifted.map(v=>"drifted: "+v),
      ...d.recovered.map(v=>"recovered: "+v)].slice(0,8).join(" · ")}</small>}
   </div>}
   <div className="go-apps">
    {(x.apps||[]).slice(0,12).map(a=>
     <div className="go-app" key={a.ref}>
      <div className="row wrap">
       <span className="go-ref">[{a.ref}]</span>
       <strong>{a.name}</strong>
       <span className="go-pill">{a.controller} · {a.kind}</span>
       {a.namespace&&<span className="go-pill">ns {a.namespace}</span>}
       {a.cluster&&<span className="go-pill">{a.cluster}</span>}
       <span className={"go-pill "+syncClass(a.sync)}>sync {a.sync.replaceAll("_"," ")}</span>
       <span className={"go-pill "+healthClass(a.health)}>health {a.health}</span>
       <span className={"go-pill "+(a.level==="critical"?"go-bad":
        a.level==="high"||a.level==="medium"?"go-warn":"go-ok")}>
        risk {a.risk} · {a.level}</span>
       {a.drifted&&<span className="go-pill go-warn">drifted</span>}
       {a.auto_sync&&<span className="go-pill">auto-sync{a.prune?" +prune":""}{a.self_heal?" +self-heal":""}</span>}
      </div>
      {(a.repo||a.path||a.live_revision)&&<small>
       {[a.repo,a.path,a.target_revision&&"@ "+a.target_revision]
        .filter(Boolean).join(" · ")}
       {a.live_revision&&` · live ${String(a.live_revision).slice(0,12)}`}
       {a.previous_revision&&` · prev ${String(a.previous_revision).slice(0,12)}`}
       {!!a.resources_total&&` · ${many(a.resources_total, "resource(s)")}`}
       {!!a.resources_out_of_sync&&` · ${a.resources_out_of_sync} out of sync`}
      </small>}
      {!!(a.reasons||[]).length&&<small>{a.reasons.join(" · ")}</small>}
      {!!(a.conditions||[]).length&&<small>{a.conditions.join(" · ")}</small>}
      <div className="row wrap">
       <button disabled={busy}
        onClick={()=>setOpenRollback(openRollback===x.id+a.ref?null:x.id+a.ref)}>
        <Undo2 size={14}/> {openRollback===x.id+a.ref?"Hide":"Rollback guidance"}</button>
      </div>
      {openRollback===x.id+a.ref&&<ol className="go-rollback">
       {(a.rollback||[]).map((step,i)=><li key={i}><code>{step}</code></li>)}
      </ol>}
     </div>)}
   </div>
   {data.admin&&<div className="row wrap">
    {x.status==="archived"
     ?<button disabled={busy} onClick={()=>act({action:"restore",id:x.id},"Restored.")}>
       <RotateCcw size={15}/> Restore</button>
     :<button disabled={busy} onClick={()=>act({action:"archive",id:x.id},"Archived.")}>
       <Archive size={15}/> Archive</button>}
   </div>}
  </article>;})}
  {snaps.length>6&&<button disabled={busy} onClick={()=>setShowAll(!showAll)}>
   {showAll?"Show fewer snapshots":`Show all ${snaps.length} snapshots`}</button>}
 </section>;
}
