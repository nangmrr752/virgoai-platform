import { words } from "../text.mjs";
import { fmtDate } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {Cloud,Upload,RefreshCw,Archive,RotateCcw,ShieldAlert,Search} from "lucide-react";
import "./cloud-assets.css";
const gateClass=g=>g==="block"?"ca-bad":g==="caution"?"ca-warn":"ca-ok";
const levelClass=l=>l==="critical"?"ca-bad":
 l==="high"||l==="medium"?"ca-warn":"ca-ok";
export function CloudAssets({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),[showAll,setShowAll]=useState(false),
  [query,setQuery]=useState(""),[provider,setProvider]=useState("all"),
  [form,setForm]=useState({name:"",owner:"",environment:"production",content:""});
 async function load(){try{setData(await api("operations/cloud-assets"));}
  catch(e){warn(e.message);setData({snapshots:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/cloud-assets",body);
   if(r.snapshots)setData(r);
   say(msg+(r.incidents_created?" · incident raised":"")+
    (r.resolved?" · incident auto-resolved":""));return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading cloud asset inventory…</p>;
 const snaps=data.snapshots||[],s=data.summary||{};
 const f=(k,v)=>setForm({...form,[k]:v});
 async function onFile(e){const file=e.target.files?.[0];if(!file)return;
  f("content",await file.text());
  if(!form.name)f("name",file.name.replace(/\.(json|csv)$/i,""));}
 const visible=showAll?snaps:snaps.slice(0,6);
 const matches=a=>(provider==="all"||a.provider===provider)&&
  (!query||`${a.name} ${a.type} ${a.owner} ${a.region} ${a.account}`
   .toLowerCase().includes(query.toLowerCase()));
 return <section className="stack cloud-assets">
  <PageIntro note="AWS · GCP · Azure · exposure + owner">Paste or upload an AWS Config / EC2 / RDS / S3 / Lambda export, a GCP
   Cloud Asset Inventory export, an Azure Resource Graph result, or a generic
   JSON/CSV list. Virgo scores every asset for public exposure, sensitive
   ports open to the world, encryption and owner/environment coverage, diffs
   each inventory snapshot against the previous one (added/removed, changed,
   newly public, exposure resolved, owner assigned), and opens a deduped
   incident on critical exposure. Virgo holds no cloud credentials and never
   changes a resource.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="ca-pill">{count(s.inventories||0, "inventory(ies)")}</span>
   <span className="ca-pill">{count(s.assets||0, "asset(s)")}</span>
   <span className={"ca-pill "+(s.public?"ca-warn":"ca-ok")}>{s.public||0} public</span>
   <span className={"ca-pill "+(s.public_storage?"ca-bad":"ca-ok")}>{s.public_storage||0} public storage</span>
   <span className={"ca-pill "+(s.sensitive_ports?"ca-bad":"ca-ok")}>{s.sensitive_ports||0} sensitive ports</span>
   <span className={"ca-pill "+(s.unencrypted?"ca-warn":"ca-ok")}>{s.unencrypted||0} unencrypted</span>
   <span className={"ca-pill "+(s.unowned?"ca-warn":"ca-ok")}>{s.unowned||0} unowned</span>
   <span className="ca-pill">worst risk {s.worst_risk??"—"}/100</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
  </StatBar>
  <FormCard title="Ingest cloud inventory" open={!snaps.length}>
   
   <div className="fields">
    <label className="field"><span>Inventory name</span><input value={form.name} placeholder="Inventory e.g. prod-cloud" style={{flex:1,minWidth:180}}
     onChange={e=>f("name",e.target.value)}/></label>
    <label className="field"><span>Owner</span><input value={form.owner} placeholder="Inventory owner" onChange={e=>f("owner",e.target.value)}/></label>
    <label className="field"><span>Environment</span><select value={form.environment} onChange={e=>f("environment",e.target.value)}>
     {["production","staging","development"].map(x=>
      <option key={x} value={x}>{x}</option>)}
    </select></label>
    <label className="ca-file"><Upload size={15}/> Upload file
     <input type="file" accept=".json,.csv" hidden onChange={onFile}/></label>
   </div>
   <label className="field"><span>Cloud asset export content</span><textarea value={form.content} rows={6} placeholder={'Paste AWS / GCP / Azure JSON or CSV…\n{"assets":[{"provider":"aws","name":"uploads","type":"s3/bucket","public":true,"public_storage":true}]}'}
    onChange={e=>f("content",e.target.value)}/></label>
   <div className="row wrap">
    <button disabled={busy||!form.name||!form.content}
     onClick={async()=>{const r=await act({action:"ingest",...form},
      "Cloud inventory ingested and scored.");if(r)f("content","");}}>
     <ShieldAlert size={15}/> Ingest &amp; score</button>
    <button disabled={busy} onClick={()=>act({action:"sample"},
     "Sample inventory loaded — note the public storage and open SSH/RDP.")}>
     Sample inventory</button>
    <small>Max 500 KB pasted · up to 2,000 assets · snapshots kept for diffing</small>
   </div>
  </FormCard>
  {!!snaps.length&&<div className="row wrap ca-filter">
   <Search size={15}/>
   <input value={query} placeholder="Search name, type, owner, region…"
    aria-label="Search assets" style={{flex:1,minWidth:180}}
    onChange={e=>setQuery(e.target.value)}/>
   <select value={provider} aria-label="Provider filter"
    onChange={e=>setProvider(e.target.value)}>
    <option value="all">All providers</option>
    <option value="aws">AWS</option><option value="gcp">GCP</option>
    <option value="azure">Azure</option><option value="generic">Generic</option>
   </select>
  </div>}
  {!snaps.length&&<article className="card empty-state"><strong>No cloud inventories yet.</strong>
   <p>Ingest one above, or load the sample to see exposure and owner scoring.</p></article>}
  {visible.map(x=>{const sum=x.summary||{},d=x.diff;
   const assets=(x.assets||[]).filter(matches);
   return <article className="card stack ca-card" key={x.id}>
   <div className="row wrap"><strong>{x.name}</strong>
    <span className={"ca-pill "+gateClass(sum.gate)}>
     risk {sum.risk}/100 · {String(sum.gate||"").toUpperCase()}</span>
    <span className="ca-pill">{x.format}</span>
    <span className="ca-pill">{sum.total} assets</span>
    {!!sum.accounts&&<span className="ca-pill">{count(sum.accounts, "account(s)")}</span>}
    {!!sum.regions&&<span className="ca-pill">{count(sum.regions, "region(s)")}</span>}
    {x.environment&&<span className="ca-pill">{x.environment}</span>}
    {x.owner&&<span className="ca-pill">owner {x.owner}</span>}
    {x.status!=="active"&&<span className="ca-pill ca-off">{words(x.status)}</span>}
    <small className="right">{fmtDate(x.created_at)}</small>
   </div>
   <div className="ca-riskbar" role="img" aria-label={`Risk ${sum.risk} of 100`}>
    <i className={gateClass(sum.gate)} style={{width:(sum.risk||0)+"%"}}/></div>
   <div className="row wrap">
    {!!Object.keys(sum.providers||{}).length&&<span className="ca-pill">
     {Object.entries(sum.providers).map(([k,v])=>`${k.toUpperCase()} ${v}`).join(" · ")}</span>}
    {!!Object.keys(sum.categories||{}).length&&<span className="ca-pill">
     {Object.entries(sum.categories).map(([k,v])=>`${k} ${v}`).join(" · ")}</span>}
    <span className={"ca-pill "+(sum.public?"ca-warn":"ca-ok")}>{sum.public||0} public</span>
    <span className={"ca-pill "+(sum.public_storage?"ca-bad":"ca-ok")}>{sum.public_storage||0} public storage</span>
    <span className={"ca-pill "+(sum.sensitive_ports?"ca-bad":"ca-ok")}>{sum.sensitive_ports||0} sensitive ports</span>
    <span className={"ca-pill "+(sum.unencrypted?"ca-warn":"ca-ok")}>{sum.unencrypted||0} unencrypted</span>
    <span className={"ca-pill "+(sum.unowned?"ca-warn":"ca-ok")}>{sum.unowned||0} unowned</span>
    <span className={"ca-pill "+(sum.no_environment?"ca-warn":"ca-ok")}>{sum.no_environment||0} no environment</span>
    {!!sum.stopped&&<span className="ca-pill ca-warn">{sum.stopped} stopped</span>}
   </div>
   {!!Object.keys(sum.owners||{}).length&&<small>Owners: {
    Object.entries(sum.owners).map(([k,v])=>`${k} ${v}`).join(" · ")}</small>}
   <small>Why: {(sum.reasons||[]).join(" · ")}</small>
   {d&&<div className="ca-diff">
    <strong>Diff vs previous snapshot</strong>
    <span className="ca-pill">risk {d.risk_before} → {d.risk_after}</span>
    <span className="ca-pill">+{d.counts.added} added</span>
    <span className="ca-pill">−{d.counts.removed} removed</span>
    <span className="ca-pill">{d.counts.changed} changed</span>
    <span className={"ca-pill "+(d.counts.newly_public?"ca-bad":"ca-ok")}>
     {d.counts.newly_public} newly public</span>
    <span className="ca-pill ca-ok">{d.counts.exposure_resolved} exposure resolved</span>
    <span className={"ca-pill "+(d.counts.newly_unowned?"ca-warn":"ca-ok")}>
     {d.counts.newly_unowned} newly unowned</span>
    <span className="ca-pill ca-ok">{d.counts.owner_assigned} owner assigned</span>
    {!!(d.newly_public.length||d.exposure_resolved.length||d.changed.length)&&
     <small>{[...d.newly_public.map(v=>"newly public: "+v),
      ...d.exposure_resolved.map(v=>"resolved: "+v),
      ...d.changed.map(v=>"changed: "+v)].slice(0,8).join(" · ")}</small>}
   </div>}
   <div className="ca-assets">
    {assets.slice(0,15).map(a=>
     <div className="ca-asset" key={a.ref}>
      <div className="row wrap">
       <span className="ca-ref">[{a.ref}]</span>
       <strong>{a.name}</strong>
       <span className="ca-pill">{a.provider.toUpperCase()} · {a.type}</span>
       <span className="ca-pill">{a.category}</span>
       {a.region&&<span className="ca-pill">{a.region}</span>}
       {a.account&&<span className="ca-pill">{a.account}</span>}
       <span className={"ca-pill "+(a.exposure==="public"?"ca-bad":
        a.exposure==="private"?"ca-ok":"ca-off")}>{a.exposure}</span>
       {a.public_storage&&<span className="ca-pill ca-bad">public storage</span>}
       {!!a.sensitive_ports?.length&&<span className="ca-pill ca-bad">
        ports {a.sensitive_ports.join(", ")}</span>}
       <span className={"ca-pill "+levelClass(a.level)}>
        risk {a.risk} · {a.level}</span>
       <span className={"ca-pill "+(a.owner?"ca-ok":"ca-warn")}>
        {a.owner?`owner ${a.owner}`:"unowned"}</span>
       {a.environment&&<span className="ca-pill">{a.environment}</span>}
       {a.encrypted===false&&<span className="ca-pill ca-warn">unencrypted</span>}
       {a.state&&<span className="ca-pill">{a.state}</span>}
      </div>
      {!!(a.reasons||[]).length&&<small>{a.reasons.join(" · ")}</small>}
     </div>)}
    {!assets.length&&<small>No assets match the current search/filter.</small>}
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
