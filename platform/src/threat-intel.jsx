import { words } from "../text.mjs";
import { fmtDate } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {Radar,Upload,RefreshCw,Archive,RotateCcw,ShieldAlert,Search} from "lucide-react";
import "./threat-intel.css";
const gateClass=g=>g==="block"?"ti-bad":g==="caution"?"ti-warn":"ti-ok";
const levelClass=l=>l==="critical"?"ti-bad":
 l==="high"||l==="medium"?"ti-warn":"ti-ok";
const matchClass=m=>m==="confirmed"?"ti-bad":m==="possible"?"ti-warn":"ti-off";
export function ThreatIntel({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),[showAll,setShowAll]=useState(false),
  [query,setQuery]=useState(""),[filter,setFilter]=useState("all"),
  [form,setForm]=useState({name:"",owner:"",content:""});
 async function load(){try{setData(await api("operations/threat-intel"));}
  catch(e){warn(e.message);setData({snapshots:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/threat-intel",body);
   if(r.snapshots)setData(r);
   say(msg+(r.incidents_created?" · incident raised":"")+
    (r.resolved?" · incident auto-resolved":""));return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading threat intel CVE watch…</p>;
 const snaps=data.snapshots||[],s=data.summary||{},apps=data.sbom_apps||[];
 const f=(k,v)=>setForm({...form,[k]:v});
 async function onFile(e){const file=e.target.files?.[0];if(!file)return;
  f("content",await file.text());
  if(!form.name)f("name",file.name.replace(/\.(json|csv)$/i,""));}
 const visible=showAll?snaps:snaps.slice(0,6);
 const matches=e=>(filter==="all"||
   (filter==="matched"&&e.match_level!=="none")||
   (filter==="kev"&&e.kev)||
   (filter==="ransomware"&&e.ransomware)||
   (filter==="epss"&&e.epss!=null&&e.epss>=0.5))&&
  (!query||`${e.cve} ${e.vendor} ${e.product} ${e.title}`
   .toLowerCase().includes(query.toLowerCase()));
 return <section className="stack threat-intel">
  <PageIntro note="CISA KEV · FIRST EPSS · SBOM match">Paste or upload a CISA Known Exploited Vulnerabilities catalog, a
   FIRST EPSS score export, an NVD-style feed, or a generic JSON/CSV CVE list.
   Virgo scores patch priority from known exploitation, ransomware use, EPSS,
   CVSS and KEV due dates, matches every CVE against your latest SBOM
   snapshots (confirmed = the CVE is reported on a component, possible =
   product-name match to verify), diffs each watch snapshot against the
   previous one, and opens a deduped incident on urgent matches. Virgo
   fetches no feed itself and never patches anything.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="ti-pill">{count(s.watches||0, "watch(es)")}</span>
   <span className="ti-pill">{count(s.entries||0, "CVE(s)")}</span>
   <span className={"ti-pill "+(s.kev?"ti-warn":"ti-ok")}>{s.kev||0} KEV</span>
   <span className={"ti-pill "+(s.ransomware?"ti-bad":"ti-ok")}>{s.ransomware||0} ransomware</span>
   <span className={"ti-pill "+(s.high_epss?"ti-warn":"ti-ok")}>{s.high_epss||0} EPSS ≥50%</span>
   <span className={"ti-pill "+(s.matched?"ti-bad":"ti-ok")}>{count(s.matched||0, "SBOM match(es)")}</span>
   <span className="ti-pill">{s.confirmed||0} confirmed · {s.possible||0} possible</span>
   <span className="ti-pill">worst priority {s.worst_risk??"—"}/100</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
  </StatBar>
  <small>{apps.length
   ?`Matching against SBOM: ${apps.map(a=>`${a.app} (${a.components} components)`).join(" · ")}`
   :"No SBOM ingested yet — ingest one under Governance → SBOM so CVEs can match your components."}</small>
  <FormCard title="Ingest threat intel feed" open={!snaps.length}>
   
   <div className="fields">
    <label className="field"><span>Watch name</span><input value={form.name} placeholder="Watch e.g. kev-epss-watch" style={{flex:1,minWidth:180}}
     onChange={e=>f("name",e.target.value)}/></label>
    <label className="field"><span>Owner</span><input value={form.owner} placeholder="Watch owner" onChange={e=>f("owner",e.target.value)}/></label>
    <label className="ti-file"><Upload size={15}/> Upload file
     <input type="file" accept=".json,.csv" hidden onChange={onFile}/></label>
   </div>
   <label className="field"><span>Threat intel feed content</span><textarea value={form.content} rows={6} placeholder={'Paste CISA KEV / FIRST EPSS / NVD JSON or CSV…\n{"vulnerabilities":[{"cveID":"CVE-2021-44228","vendorProject":"Apache","product":"Log4j2","dueDate":"2021-12-24","knownRansomwareCampaignUse":"Known"}]}'}
    onChange={e=>f("content",e.target.value)}/></label>
   <div className="row wrap">
    <button disabled={busy||!form.name||!form.content}
     onClick={async()=>{const r=await act({action:"ingest",...form},
      "Threat intel feed ingested and matched.");if(r)f("content","");}}>
     <ShieldAlert size={15}/> Ingest &amp; match</button>
    <button disabled={busy} onClick={()=>act({action:"sample"},
     "Sample watch loaded — load the SBOM sample first to see confirmed matches.")}>
     Sample watch</button>
    <small>Max 1 MB pasted · up to 5,000 CVEs · snapshots kept for diffing</small>
   </div>
  </FormCard>
  {!!snaps.length&&<div className="row wrap ti-filter">
   <Search size={15}/>
   <input value={query} placeholder="Search CVE, vendor, product…"
    aria-label="Search CVEs" style={{flex:1,minWidth:180}}
    onChange={e=>setQuery(e.target.value)}/>
   <select value={filter} aria-label="CVE filter"
    onChange={e=>setFilter(e.target.value)}>
    <option value="all">All CVEs</option>
    <option value="matched">SBOM matched</option>
    <option value="kev">KEV only</option>
    <option value="ransomware">Ransomware</option>
    <option value="epss">EPSS ≥50%</option>
   </select>
  </div>}
  {!snaps.length&&<article className="card empty-state"><strong>No threat intel watches yet.</strong>
   <p>Ingest a KEV/EPSS feed above, or load the sample to see SBOM matching.</p></article>}
  {visible.map(x=>{const sum=x.summary||{},d=x.diff;
   const entries=(x.entries||[]).filter(matches);
   return <article className="card stack ti-card" key={x.id}>
   <div className="row wrap"><strong>{x.name}</strong>
    <span className={"ti-pill "+gateClass(sum.gate)}>
     priority {sum.risk}/100 · {String(sum.gate||"").toUpperCase()}</span>
    <span className="ti-pill">{x.format}</span>
    <span className="ti-pill">{sum.total} CVEs</span>
    <span className={"ti-pill "+(sum.kev?"ti-warn":"ti-ok")}>{sum.kev||0} KEV</span>
    <span className={"ti-pill "+(sum.ransomware?"ti-bad":"ti-ok")}>{sum.ransomware||0} ransomware</span>
    <span className={"ti-pill "+(sum.high_epss?"ti-warn":"ti-ok")}>{sum.high_epss||0} EPSS ≥50%</span>
    <span className={"ti-pill "+(sum.matched?"ti-bad":"ti-ok")}>
     {sum.matched||0} matched ({sum.confirmed||0} confirmed · {sum.possible||0} possible)</span>
    {!!sum.overdue&&<span className="ti-pill ti-warn">{sum.overdue} KEV overdue</span>}
    {x.owner&&<span className="ti-pill">owner {x.owner}</span>}
    {x.status!=="active"&&<span className="ti-pill ti-off">{words(x.status)}</span>}
    <small className="right">{fmtDate(x.created_at)}</small>
   </div>
   <div className="ti-riskbar" role="img" aria-label={`Priority ${sum.risk} of 100`}>
    <i className={gateClass(sum.gate)} style={{width:(sum.risk||0)+"%"}}/></div>
   <small>Why: {(sum.reasons||[]).join(" · ")}</small>
   {d&&<div className="ti-diff">
    <strong>Diff vs previous snapshot</strong>
    <span className="ti-pill">priority {d.risk_before} → {d.risk_after}</span>
    <span className="ti-pill">+{d.counts.added} added</span>
    <span className="ti-pill">−{d.counts.removed} removed</span>
    <span className={"ti-pill "+(d.counts.newly_kev?"ti-bad":"ti-ok")}>
     {d.counts.newly_kev} newly KEV</span>
    <span className={"ti-pill "+(d.counts.newly_ransomware?"ti-bad":"ti-ok")}>
     {d.counts.newly_ransomware} newly ransomware</span>
    <span className={"ti-pill "+(d.counts.newly_matched?"ti-bad":"ti-ok")}>
     {d.counts.newly_matched} newly matched</span>
    <span className="ti-pill ti-ok">{d.counts.match_resolved} match resolved</span>
    <span className={"ti-pill "+(d.counts.epss_jump?"ti-warn":"ti-ok")}>
     {count(d.counts.epss_jump, "EPSS jump(s)")}</span>
    {!!(d.newly_kev.length||d.newly_matched.length||d.epss_jump.length||
      d.match_resolved.length)&&
     <small>{[...d.newly_kev.map(v=>"newly KEV: "+v),
      ...d.newly_matched.map(v=>"newly matched: "+v),
      ...d.epss_jump.map(v=>"EPSS jump: "+v),
      ...d.match_resolved.map(v=>"resolved: "+v)].slice(0,8).join(" · ")}</small>}
   </div>}
   <div className="ti-assets">
    {entries.slice(0,15).map(e=>
     <div className="ti-asset" key={e.ref}>
      <div className="row wrap">
       <span className="ti-ref">[{e.ref}]</span>
       <strong>{e.cve}</strong>
       {(e.vendor||e.product)&&<span className="ti-pill">
        {[e.vendor,e.product].filter(Boolean).join(" · ")}</span>}
       {e.kev&&<span className="ti-pill ti-bad">KEV</span>}
       {e.ransomware&&<span className="ti-pill ti-bad">ransomware</span>}
       {e.epss!=null&&<span className={"ti-pill "+
        (e.epss>=0.5?"ti-bad":e.epss>=0.1?"ti-warn":"ti-off")}>
        EPSS {(e.epss*100).toFixed(1)}%</span>}
       {e.cvss!=null&&<span className="ti-pill">CVSS {e.cvss}</span>}
       <span className="ti-pill">{e.severity}</span>
       {e.due_date&&<span className="ti-pill">due {e.due_date}</span>}
       {e.fixed&&<span className="ti-pill ti-ok">fixed {e.fixed}</span>}
       <span className={"ti-pill "+matchClass(e.match_level)}>
        {e.match_level==="none"?"no SBOM match":e.match_level+" match"}</span>
       <span className={"ti-pill "+levelClass(e.level)}>
        priority {e.priority} · {e.level}</span>
      </div>
      {e.title&&<small>{e.title}</small>}
      {!!(e.matches||[]).length&&<small>Matched: {e.matches.map(m=>
       `${m.app} → ${m.component}${m.version?"@"+m.version:""} (${m.match})`)
       .join(" · ")}</small>}
      {!!(e.reasons||[]).length&&<small>{e.reasons.join(" · ")}</small>}
      {e.required_action&&<small>Required action: {e.required_action}</small>}
     </div>)}
    {!entries.length&&<small>No CVEs match the current search/filter.</small>}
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
