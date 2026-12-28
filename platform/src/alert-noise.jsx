import { many, words } from "../text.mjs";
import { fmtDate } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {BellOff,Upload,RefreshCw,Archive,RotateCcw,Search,Sparkles} from "lucide-react";
import "./alert-noise.css";
const levelClass=l=>l==="noisy"||l==="very noisy"?"an-bad":
 l==="watch"?"an-warn":"an-ok";
const kindClass=k=>k==="keep"?"an-ok":k==="silence-candidate"?"an-bad":
 k==="inhibit"||k==="flap-guard"?"an-warn":"an-off";
export function AlertNoise({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
  [note,say]=useState(""),[busy,lock]=useState(false),
  [showAll,setShowAll]=useState(false),[query,setQuery]=useState(""),
  [filter,setFilter]=useState("all"),
  [form,setForm]=useState({name:"",owner:"",content:"",use_ai:true});
 async function load(){try{setData(await api("operations/alert-noise"));}
  catch(e){warn(e.message);setData({snapshots:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/alert-noise",body);
   if(r.snapshots)setData(r);say(msg);return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading alert noise reducer…</p>;
 const snaps=data.snapshots||[],s=data.summary||{};
 const f=(k,v)=>setForm({...form,[k]:v});
 async function onFile(e){const file=e.target.files?.[0];if(!file)return;
  f("content",await file.text());
  if(!form.name)f("name",file.name.replace(/\.(json|csv)$/i,""));}
 const visible=showAll?snaps:snaps.slice(0,6);
 const matches=c=>(filter==="all"||
   (filter==="noisy"&&c.level==="noisy")||
   (filter==="flapping"&&c.flaps>=2)||
   (filter==="signal"&&c.level==="signal"))&&
  (!query||`${c.name} ${c.service} ${c.template}`
   .toLowerCase().includes(query.toLowerCase()));
 return <section className="stack alert-noise">
  <PageIntro note="cluster · flap · dedupe">Paste or upload alert history (Alertmanager webhook payloads,
   generic JSON/CSV), load the sample, or analyze this workspace's own
   incidents. Virgo clusters near-duplicates by normalized template,
   detects flapping and short auto-resolved episodes, scores noise per
   cluster, and suggests dedupe grouping, inhibition rules, flapping
   guards and silence candidates with an estimated notification
   reduction. The optional AI summary is citation-checked against the
   clusters; the template summary always works. Virgo never silences,
   routes or pages anything itself.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="an-pill">{count(s.analyses||0, "analysis(es)")}</span>
   <span className="an-pill">{count(s.total||0, "episode(s)")}</span>
   <span className="an-pill">{count(s.clusters||0, "cluster(s)")}</span>
   <span className={"an-pill "+(s.flapping?"an-warn":"an-ok")}>
    {s.flapping||0} flapping</span>
   <span className={"an-pill "+(s.noisy?"an-bad":"an-ok")}>
    {s.noisy||0} noisy</span>
   <span className="an-pill">worst noise index {s.worst_noise??"—"}/100</span>
   <span className="an-pill an-ok">
    grouping could cut ~{s.best_reduction??0}%</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
  </StatBar>
  <FormCard title="Analyze alert history" open={!snaps.length}>
   
   <div className="fields">
    <label className="field"><span>Analysis name</span><input value={form.name} placeholder="Analysis e.g. alert-history" style={{flex:1,minWidth:180}}
     onChange={e=>f("name",e.target.value)}/></label>
    <label className="field"><span>Owner</span><input value={form.owner} placeholder="Owner" onChange={e=>f("owner",e.target.value)}/></label>
    <label className="an-file"><Upload size={15}/> Upload file
     <input type="file" accept=".json,.csv" hidden onChange={onFile}/></label>
    <label className="row"><input type="checkbox" checked={form.use_ai}
     onChange={e=>f("use_ai",e.target.checked)}/>
     <Sparkles size={15}/> AI summary</label>
   </div>
   <label className="field"><span>Alert history content</span><textarea value={form.content} rows={6} placeholder={'Paste Alertmanager / generic JSON or CSV alert history…\n{"alerts":[{"labels":{"alertname":"DiskAlmostFull","severity":"warning","service":"storage","instance":"node-1"},"status":"resolved","startsAt":"2026-12-24T10:00:00Z","endsAt":"2026-12-24T10:04:00Z","fingerprint":"disk-1"}]}'}
    onChange={e=>f("content",e.target.value)}/></label>
   <div className="row wrap">
    <button disabled={busy||!form.name||!form.content}
     onClick={async()=>{const r=await act({action:"ingest",...form},
      "Alert history analyzed — clusters and suggestions below.");
      if(r)f("content","");}}>
     <BellOff size={15}/> Analyze noise</button>
    <button disabled={busy} onClick={()=>act(
     {action:"sample",use_ai:form.use_ai},
     "Sample alert history analyzed.")}>Sample history</button>
    <button disabled={busy} onClick={()=>act(
     {action:"incidents",name:form.name||"workspace-incidents",
      owner:form.owner,use_ai:form.use_ai},
     "Workspace incidents analyzed.")}>Analyze workspace incidents</button>
    <small>Max 1 MB pasted · up to 5,000 alerts · snapshots kept for diffing</small>
   </div>
  </FormCard>
  {!!snaps.length&&<div className="row wrap an-filter">
   <Search size={15}/>
   <input value={query} placeholder="Search alert, service…"
    aria-label="Search clusters" style={{flex:1,minWidth:180}}
    onChange={e=>setQuery(e.target.value)}/>
   <select value={filter} aria-label="Cluster filter"
    onChange={e=>setFilter(e.target.value)}>
    <option value="all">All clusters</option>
    <option value="noisy">Noisy only</option>
    <option value="flapping">Flapping only</option>
    <option value="signal">Signal (keep paging)</option>
   </select>
  </div>}
  {!snaps.length&&<article className="card empty-state">
   <strong>No alert noise analyses yet.</strong>
   <p>Ingest alert history above, load the sample, or analyze workspace
    incidents to see clustering and dedupe suggestions.</p></article>}
  {visible.map(x=>{const sum=x.summary||{},d=x.diff;
   const clusters=(x.clusters||[]).filter(matches);
   return <article className="card stack an-card" key={x.id}>
   <div className="row wrap"><strong>{x.name}</strong>
    <span className={"an-pill "+levelClass(sum.level)}>
     noise index {sum.noise_index}/100 · {String(sum.level||"").toUpperCase()}</span>
    <span className="an-pill">{x.format}</span>
    <span className="an-pill">{sum.total} episodes</span>
    <span className="an-pill">{sum.clusters} clusters</span>
    <span className={"an-pill "+(sum.flapping?"an-warn":"an-ok")}>
     {sum.flapping||0} flapping</span>
    <span className={"an-pill "+(sum.noisy?"an-bad":"an-ok")}>
     {sum.noisy||0} noisy</span>
    <span className="an-pill an-ok">{sum.signal||0} signal</span>
    <span className="an-pill">
     grouped ~{sum.grouped_estimate} (−{sum.reduction_pct}%)</span>
    <span className="an-pill">summary {x.source}
     {x.model?` · ${x.model}`:""}</span>
    {x.owner&&<span className="an-pill">owner {x.owner}</span>}
    {x.status!=="active"&&<span className="an-pill an-off">{words(x.status)}</span>}
    <small className="right">{fmtDate(x.created_at)}</small>
   </div>
   <div className="an-riskbar" role="img" aria-label={`Noise index ${sum.noise_index} of 100`}>
    <i className={levelClass(sum.level)}
     style={{width:(sum.noise_index||0)+"%"}}/></div>
   <small>Why: {(sum.reasons||[]).join(" · ")}</small>
   {x.summary_text&&<p className="an-summary">{x.summary_text}</p>}
   {d&&<div className="an-diff">
    <strong>Diff vs previous snapshot</strong>
    <span className="an-pill">noise {d.noise_before} → {d.noise_after}</span>
    <span className="an-pill">episodes {d.total_before} → {d.total_after}</span>
    <span className="an-pill">+{count(d.counts.added, "new cluster(s)")}</span>
    <span className="an-pill an-ok">{d.counts.gone} gone</span>
    <span className={"an-pill "+(d.counts.newly_flapping?"an-warn":"an-ok")}>
     {d.counts.newly_flapping} newly flapping</span>
    <span className="an-pill an-ok">{d.counts.quieted} quieted</span>
    {!!(d.newly_flapping.length||d.quieted.length||d.added.length)&&
     <small>{[...d.newly_flapping.map(v=>"newly flapping: "+v),
      ...d.quieted.map(v=>"quieted: "+v),
      ...d.added.map(v=>"new: "+v)].slice(0,8).join(" · ")}</small>}
   </div>}
   {!!(x.suggestions||[]).length&&<div className="an-suggestions">
    <strong>Dedupe &amp; tuning suggestions</strong>
    {x.suggestions.slice(0,10).map((g,i)=>
     <div className="an-suggestion" key={i}>
      <div className="row wrap">
       <span className={"an-pill "+kindClass(g.kind)}>{words(g.kind)}</span>
       <strong>{g.title}</strong>
       {g.saving>0&&<span className="an-pill an-ok">
        saves ~{count(g.saving, "notification(s)")}</span>}
      </div>
      <small>{g.detail}</small>
     </div>)}
   </div>}
   <div className="an-clusters">
    {clusters.slice(0,15).map(c=>
     <div className="an-cluster" key={c.ref}>
      <div className="row wrap">
       <span className="an-ref">[{c.ref}]</span>
       <strong>{c.name}</strong>
       {c.service&&<span className="an-pill">{c.service}</span>}
       <span className="an-pill">{count(c.count, "episode(s)")} · {c.share}%</span>
       {c.instance_count>1&&<span className="an-pill">
        {c.instance_count} instances</span>}
       {!!c.flaps&&<span className="an-pill an-warn">
        {count(c.flaps, "flap(s)")}</span>}
       {!!c.short_episodes&&<span className="an-pill an-warn">
        {c.short_episodes} short (&lt;10m)</span>}
       {c.median_minutes!=null&&<span className="an-pill">
        median {c.median_minutes}m</span>}
       <span className="an-pill">
        {Object.entries(c.severities||{})
         .map(([k,v])=>`${k} ${v}`).join(" · ")}</span>
       <span className={"an-pill "+levelClass(c.level)}>
        noise {c.noise} · {c.level}</span>
      </div>
      <small>Template: {c.template}
       {c.instances?.length?` · instances ${c.instances.join(", ")}`:""}
       {` · grouped ~${many(c.grouped_estimate, "notification(s)")}`}</small>
      {!!(c.reasons||[]).length&&<small>{c.reasons.join(" · ")}</small>}
     </div>)}
    {!clusters.length&&<small>No clusters match the current search/filter.</small>}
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
