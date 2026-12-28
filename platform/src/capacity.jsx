import { words } from "../text.mjs";
import { fmtDate, fmtDay, plural } from "./format.js";
import { FormCard, PageIntro } from "./page.jsx";
import React,{useEffect,useState} from "react";
import {ChartLine,Siren,Upload} from "lucide-react";
import "./capacity.css";
const SAMPLE=(()=>{const rows=["timestamp,resource,metric,value,capacity"];const now=Date.now();
 for(let d=29;d>=0;d--){const t=new Date(now-d*864e5).toISOString();const dow=new Date(now-d*864e5).getUTCDay();
  const wknd=dow===0||dow===6?-14:6;
  rows.push(`${t},api,cpu_percent,${(38+(29-d)*1.15+wknd).toFixed(1)},100`);
  rows.push(`${t},db-main,disk_gb,${(420+(29-d)*4.2).toFixed(1)},1000`);
  rows.push(`${t},api,memory_percent,${(55+(29-d)*0.35+wknd/2).toFixed(1)},100`);}
 return rows.join("\n");})();
function Chart({s}){
 const pts=s.points||[],f=s.forecast;if(pts.length<2)return null;
 const W=640,H=180,P=28,t0=pts[0].t,t1=pts[pts.length-1].t+30*864e5;
 const cap=f.capacity||Math.max(...pts.map(p=>p.value))*1.2;
 const maxY=Math.max(cap,...pts.map(p=>p.value))*1.05;
 const X=t=>P+(t-t0)/(t1-t0)*(W-2*P),Y=v=>H-P-v/maxY*(H-2*P);
 const line=pts.map(p=>`${X(p.t)},${Y(p.value)}`).join(" ");
 const last=pts[pts.length-1];
 const fc=[last,...(f.horizon||[]).map(h=>({t:last.t+h.days*864e5,value:Math.min(h.value,cap)}))]
  .map(p=>`${X(p.t)},${Y(p.value)}`).join(" ");
 return <svg className="cap-chart" viewBox={`0 0 ${W} ${H}`} role="img"
   aria-label={`${s.resource} ${s.metric} history and 30 day forecast`}>
  {f.capacity&&<><line x1={P} x2={W-P} y1={Y(cap)} y2={Y(cap)} stroke="var(--sev-critical)" strokeDasharray="5 4"/>
   <text x={W-P} y={Y(cap)-5} textAnchor="end" fontSize="11" fill="var(--sev-critical)">capacity {cap}</text></>}
  <polyline points={line} fill="none" stroke="var(--accent-text)" strokeWidth="2.5"/>
  <polyline points={fc} fill="none" stroke="var(--muted)" strokeWidth="2.5" strokeDasharray="6 4"/>
  <text x={P} y={H-6} fontSize="11" fill="currentColor">{fmtDay(t0)}</text>
  <text x={W-P} y={H-6} textAnchor="end" fontSize="11" fill="currentColor">+30d forecast</text>
 </svg>;
}
export function Capacity({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),[input,setInput]=useState(""),[name,setName]=useState(""),
  [replicas,setReplicas]=useState(3);
 async function load(){try{setData(await api("operations/capacity"));}
  catch(e){warn(e.message);setData({snapshots:[]});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/capacity",body);setData(r);
   say(msg+(r.created!=null?` ${plural(r.created,"incident")} created, ${r.existing} already open.`:""));}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading capacity forecasts…</p>;
 const latest=data.snapshots?.[0];
 return <section className="stack cap">
  <PageIntro note="Forecast · HPA/VPA advice · never scales">Paste or upload metric history — CSV (<code>timestamp,resource,metric,value,capacity</code>),
   a Prometheus <code>query_range</code> JSON snapshot, or exposition text. Virgo fits a linear trend
   plus day-of-week seasonality, forecasts the exhaustion date, and drafts autoscaling advice.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <FormCard title="Import metrics" open={!latest}>
   <div className="fields">
    <label className="field"><span>Snapshot name</span><input placeholder="Snapshot name (e.g. prod weekly)" value={name}
     onChange={e=>setName(e.target.value)} style={{flex:1,minWidth:200}}/></label>
    <label className="inline-field">Replicas <input type="number" min="1" max="1000" value={replicas}
     onChange={e=>setReplicas(e.target.value)} style={{width:70}}/></label>
    <label className="upload"><Upload size={15}/> Upload file
     <input type="file" accept=".csv,.json,.txt"
      onChange={async e=>{const f=e.target.files[0];if(f)setInput(await f.text());}}/></label>
    <button onClick={()=>setInput(SAMPLE)}>Sample metrics</button>
   </div>
   <label className="field"><span>Metric history</span><textarea placeholder="timestamp,resource,metric,value,capacity&#10;2026-12-01T00:00:00Z,api,cpu_percent,42,100"
    value={input} onChange={e=>setInput(e.target.value)}/></label>
   <div className="row wrap">
    <button className="primary" disabled={busy||!input.trim()}
     onClick={()=>act({action:"ingest",name,input,replicas:Number(replicas)},"Forecast updated.")}>
     Ingest &amp; forecast</button>
    {latest&&<button disabled={busy}
     onClick={()=>act({action:"alerts"},"Headroom alerts checked.")}>
     <Siren size={15}/> Raise headroom alerts</button>}
   </div>
  </FormCard>
  {!latest&&<article className="card empty-state"><strong>No capacity snapshots yet.</strong>
   <p>Ingest metric history above — the sample shows CPU, memory and disk trends with a forecast.</p></article>}
  {latest&&<article className="card row wrap cap-card"><strong>{latest.name}</strong>
   <span className={"cap-pill"+(latest.summary.critical?" cap-critical":"")}>{latest.summary.critical} critical</span>
   <span className={"cap-pill"+(latest.summary.warning?" cap-warning":"")}>{latest.summary.warning} warning</span>
   <span className={"cap-pill"+(latest.summary.watch?" cap-watch":"")}>{latest.summary.watch} watch</span>
   <small className="right">{latest.summary.soonest_days!=null?
    `Soonest exhaustion in about ${plural(latest.summary.soonest_days,"day")}`:"No exhaustion in trend"}{" · "}
    {fmtDate(latest.created_at)}</small></article>}
  {(latest?.series||[]).map((s,i)=>{const f=s.forecast;return <article className="card stack cap-card" key={i}>
   <div className="row wrap"><strong>{s.resource}</strong><span>{s.metric}</span>
    <span className={"cap-pill cap-"+f.status}>{words(f.status)}</span>
    <small className="right">{f.current}{f.capacity?` / ${f.capacity}`:""} ·
     {f.headroom_percent!=null?` ${f.headroom_percent}% headroom ·`:""} trend {f.slope_per_day}/day ·
     {f.days_to_exhaustion!=null?` exhaustion ~${f.days_to_exhaustion}d (${fmtDay(f.exhaustion_date)}) ·`:""}
     {" "}{f.confidence} confidence (R² {f.r2}, {f.points} pts / {f.span_days}d)</small></div>
   <div className="cap-split"><Chart s={s}/><div className="stack">
   {f.seasonal&&<small>Seasonality: peak day {["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][f.seasonal.peak_dow]},
    trough {["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][f.seasonal.trough_dow]},
    amplitude {f.seasonal.amplitude}. Forecast 7/30/90d: {f.horizon.map(h=>h.value).join(" / ")}.</small>}
   {(s.advice||[]).map((a,j)=><div className="stack" key={j}>
    <span><span className="cap-pill">{words(a.kind)}</span> <strong>{a.title}</strong> — {a.detail}</span>
    {a.yaml&&<details><summary>Show YAML</summary><pre className="cap-yaml">{a.yaml}</pre></details>}</div>)}
   </div></div>
  </article>;})}
 </section>;
}
