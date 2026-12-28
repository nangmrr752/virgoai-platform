import { words } from "../text.mjs";
import { fmtDate } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {PackageSearch,Upload,RefreshCw,Archive,RotateCcw,ShieldAlert,Scale} from "lucide-react";
import "./sbom.css";
const gateClass=g=>g==="block"?"sb-bad":g==="caution"?"sb-warn":"sb-ok";
export function Sbom({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),[showAll,setShowAll]=useState(false),
  [form,setForm]=useState({name:"",owner:"",environment:"production",content:""});
 async function load(){try{setData(await api("operations/sbom"));}
  catch(e){warn(e.message);setData({snapshots:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/sbom",body);
   if(r.snapshots)setData(r);
   say(msg+(r.incidents_created?" · incident raised":"")+
    (r.resolved?" · incident auto-resolved":""));return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading SBOM risk…</p>;
 const snaps=data.snapshots||[],s=data.summary||{};
 const f=(k,v)=>setForm({...form,[k]:v});
 async function onFile(e){const file=e.target.files?.[0];if(!file)return;
  f("content",await file.text());
  if(!form.name)f("name",file.name.replace(/\.(json|csv|cdx|spdx)$/i,""));}
 const visible=showAll?snaps:snaps.slice(0,6);
 return <section className="stack sbom">
  <PageIntro note="Supply chain · vulns + licenses">Paste or upload a CycloneDX, SPDX, package-lock.json, generic JSON or
   CSV bill of materials. Virgo scores every component for the vulnerabilities
   reported in the SBOM and for license risk (strong copyleft, weak copyleft,
   proprietary, unknown/no license), gives the application a 0–100 risk score
   with a proceed/caution/block gate, and diffs each new snapshot against the
   previous one (added/removed/changed components, new/fixed vulnerabilities).
   Critical/high findings open a deduped incident. Virgo fetches no vulnerability
   feed and never modifies dependencies — generate the SBOM with your scanner
   (Syft, Trivy, cdxgen…) so vulnerabilities are included.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className="sb-pill">{count(s.apps||0, "application(s)")}</span>
   <span className="sb-pill">{s.components||0} components</span>
   <span className={"sb-pill "+(s.critical?"sb-bad":"sb-ok")}>{s.critical||0} critical vulns</span>
   <span className={"sb-pill "+(s.high?"sb-warn":"sb-ok")}>{s.high||0} high vulns</span>
   <span className={"sb-pill "+(s.blocked?"sb-bad":"sb-ok")}>{s.blocked||0} blocked</span>
   <span className="sb-pill">worst risk {s.worst_risk??"—"}/100</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
  </StatBar>
  <FormCard title="Ingest SBOM" open={!snaps.length}>
   
   <div className="fields">
    <label className="field"><span>Application name</span><input value={form.name} placeholder="Application e.g. storefront" style={{flex:1,minWidth:180}}
     onChange={e=>f("name",e.target.value)}/></label>
    <label className="field"><span>Owner</span><input value={form.owner} placeholder="Owner" onChange={e=>f("owner",e.target.value)}/></label>
    <label className="field"><span>Environment</span><select value={form.environment} onChange={e=>f("environment",e.target.value)}>
     {["production","staging","development"].map(x=>
      <option key={x} value={x}>{x}</option>)}
    </select></label>
    <label className="sb-file"><Upload size={15}/> Upload file
     <input type="file" accept=".json,.csv,.cdx,.spdx" hidden onChange={onFile}/></label>
   </div>
   <label className="field"><span>SBOM content</span><textarea value={form.content} rows={6} placeholder={'Paste CycloneDX / SPDX / package-lock.json / CSV…\n{"bomFormat":"CycloneDX","components":[{"name":"lodash","version":"4.17.20","licenses":[{"license":{"id":"MIT"}}]}]}'}
    onChange={e=>f("content",e.target.value)}/></label>
   <div className="row wrap">
    <button disabled={busy||!form.name||!form.content}
     onClick={async()=>{const r=await act({action:"ingest",...form},
      "SBOM ingested and scored.");if(r)f("content","");}}>
     <ShieldAlert size={15}/> Ingest &amp; score</button>
    <button disabled={busy} onClick={()=>act({action:"sample"},
     "Sample SBOM loaded — note the critical Log4Shell finding.")}>
     Sample SBOM</button>
    <small>Max 200 KB pasted · up to 2,000 components · snapshots kept for diffing</small>
   </div>
  </FormCard>
  {!snaps.length&&<article className="card empty-state"><strong>No SBOM snapshots yet.</strong>
   <p>Ingest one above, or load the sample to see vulnerability + license scoring.</p></article>}
  {visible.map(x=>{const sum=x.summary||{},sev=sum.by_severity||{},
    lic=sum.by_license||{},d=x.diff;
   return <article className="card stack sb-card" key={x.id}>
   <div className="row wrap"><strong>{x.name}</strong>
    <span className={"sb-pill "+gateClass(sum.gate)}>
     risk {sum.risk}/100 · {String(sum.gate||"").toUpperCase()}</span>
    <span className="sb-pill">{x.format}</span>
    <span className="sb-pill">{sum.total} components</span>
    {x.environment&&<span className="sb-pill">{x.environment}</span>}
    {x.owner&&<span className="sb-pill">owner {x.owner}</span>}
    {x.status!=="active"&&<span className="sb-pill sb-off">{words(x.status)}</span>}
    <small className="right">{fmtDate(x.created_at)}</small>
   </div>
   <div className="sb-riskbar" role="img" aria-label={`Risk ${sum.risk} of 100`}>
    <i className={gateClass(sum.gate)} style={{width:(sum.risk||0)+"%"}}/></div>
   <div className="row wrap">
    {["critical","high","medium","low"].map(k=>
     <span key={k} className={"sb-pill "+(sev[k]?(k==="critical"?"sb-bad":
      k==="high"?"sb-warn":""):"sb-ok")}>{sev[k]||0} {k}</span>)}
    <span className="sb-pill">{count(sum.vulnerable_components||0, "vulnerable component(s)")}</span>
    <span className="sb-pill">{sum.fixable||0} with fix recorded</span>
    <span className="sb-pill"><Scale size={13}/> {Object.entries(lic)
     .map(([k,v])=>`${v} ${k}`).join(" · ")||"no licenses"}</span>
    {!!Object.keys(sum.ecosystems||{}).length&&<span className="sb-pill">
     {Object.entries(sum.ecosystems).map(([k,v])=>`${k} ${v}`).join(" · ")}</span>}
   </div>
   <small>Why: {(sum.reasons||[]).join(" · ")}</small>
   {d&&<div className="sb-diff">
    <strong>Diff vs previous snapshot</strong>
    <span className="sb-pill">risk {d.risk_before} → {d.risk_after}</span>
    <span className="sb-pill">+{d.counts.added} added</span>
    <span className="sb-pill">−{d.counts.removed} removed</span>
    <span className="sb-pill">{d.counts.changed} version-changed</span>
    <span className={"sb-pill "+(d.counts.new_vulns?"sb-bad":"sb-ok")}>
     {count(d.counts.new_vulns, "new vuln(s)")}</span>
    <span className="sb-pill sb-ok">{count(d.counts.fixed_vulns, "fixed vuln(s)")}</span>
    {!!(d.new_vulns.length||d.fixed_vulns.length||d.changed.length)&&
     <small>{[...d.new_vulns.map(v=>"new: "+v),
      ...d.fixed_vulns.map(v=>"fixed: "+v),
      ...d.changed.map(v=>"changed: "+v)].slice(0,8).join(" · ")}</small>}
   </div>}
   <div className="sb-comps">
    {(x.components||[]).filter(c=>c.risk>0).slice(0,12).map(c=>
     <div className="sb-comp" key={c.ref}>
      <span className="sb-ref">[{c.ref}]</span>
      <strong>{c.name}</strong><span>@{c.version||"?"}</span>
      {c.ecosystem&&<span className="sb-pill">{c.ecosystem}</span>}
      <span className={"sb-pill "+(c.level==="critical"?"sb-bad":
       c.level==="high"||c.level==="medium"?"sb-warn":"")}>
       risk {c.risk} · {c.level}</span>
      <span className="sb-pill">{c.license||"no license"} · {c.license_class}</span>
      <small>{(c.reasons||[]).join(" · ")}</small>
     </div>)}
    {!(x.components||[]).some(c=>c.risk>0)&&
     <small>No component risk flags in this snapshot.</small>}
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
