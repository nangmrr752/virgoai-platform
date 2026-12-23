import React,{useEffect,useState} from "react";
import {ClipboardCheck,Download,TriangleAlert} from "lucide-react";
import "./compliance.css";
export function Compliance({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),[busy,lock]=useState(false),[notes,setNotes]=useState({});
 async function load(){try{setData(await api("operations/compliance"));}catch(e){warn(e.message);setData({controls:[],gaps:[],summary:{score:0,level:"starting"}});}}
 useEffect(()=>{load();},[]);
 async function attest(id){lock(true);warn("");say("");try{const r=await api("operations/compliance",{action:"attest",control_id:id,note:notes[id]||""});setData(r);say("Attestation recorded for "+id+".");}catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading compliance evidence…</p>;
 const s=data.summary||{};
 return <section className="stack comp">
  <div className="row wrap"><ClipboardCheck/><h2>Compliance evidence</h2><span className="comp-badge">SOC 2 · ISO 27001 readiness</span></div>
  <small>Controls mapped to evidence Virgo already collects — audit trail, incidents, approvals, change/IaC gates, DR drills, pentest, access. Gaps show exactly what to do next.</small>
  <p className="card comp-disclaimer"><TriangleAlert size={15}/> {data.disclaimer||"Readiness evidence only — not certification."}</p>
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <article className="card row wrap"><div><div className="comp-score">{s.score}</div><span className={"comp-pill comp-"+s.level}>{s.level}</span></div>
   <div className="stack"><span>{s.met||0} met · {s.partial||0} partial · {s.gap||0} gaps · {s.total||0} controls</span>
   <span>Export the evidence pack for your auditor:</span></div>
   <div className="right row wrap">{["json","csv","md"].map(f=><a key={f} className="button" href={`/api/operations/compliance?format=${f}`} download><Download size={15}/> {f.toUpperCase()}</a>)}</div></article>
  {data.gaps?.length>0&&<article className="card stack"><strong>Gaps to close</strong>
   {data.gaps.map(g=><span key={g.id}>• <b>{g.id} {g.title}</b> — {g.action}</span>)}</article>}
  {data.controls.map(c=><article className="card stack comp-control" key={c.id}>
   <div className="row wrap"><strong>{c.id}</strong><span>{c.title}</span>
   <span className="comp-pill">{c.framework}</span><span className="comp-pill">ISO {c.iso}</span>
   <span className={"comp-pill comp-"+c.status}>{c.status}</span>
   <small className="right">{c.detail}</small></div>
   {c.attestation&&<small>Attested: {c.attestation.note}</small>}
   {data.admin&&c.status==="gap"&&<div className="row wrap">
    <input aria-label={"Evidence for "+c.id} placeholder="Evidence outside Virgo (what, where)…" value={notes[c.id]||""}
     onChange={e=>setNotes({...notes,[c.id]:e.target.value})} style={{flex:1,minWidth:220}}/>
    <button disabled={busy} onClick={()=>attest(c.id)}>Attest</button></div>}
  </article>)}
 </section>;
}
