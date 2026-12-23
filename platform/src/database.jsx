import { fmtDate, plural } from "./format.js";
import React,{useEffect,useState} from "react";
import {Database,Sparkles,Trash2,Upload} from "lucide-react";
import "./database.css";
const SAMPLE=`query,calls,total_exec_time,mean_exec_time,max_exec_time,rows
"SELECT * FROM orders WHERE customer_email = 'a@example.com' ORDER BY created_at DESC",4200,882000,210,2400,4200
"SELECT id,total FROM invoices WHERE tenant_id = 42 AND status = 'open'",98000,294000,3,40,98000
"SELECT * FROM audit_log WHERE message LIKE '%timeout%'",300,180000,600,3200,300
"SELECT count(*) FROM events",55,110000,2000,5000,55`;
export function DbHealth({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),[name,setName]=useState("Production snapshot"),
  [content,setContent]=useState("");
 async function load(){try{setData(await api("operations/database"));}
  catch(e){warn(e.message);setData({imports:[]});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/database",body);setData(r);
   say(msg+(r.source?` (${r.source})`:""));}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading database health…</p>;
 const imports=data.imports||[];
 return <section className="stack database">
  <div className="row wrap"><Database/><h2>Database health &amp; slow-query advisor</h2>
   <span className="db-badge">Redacted fingerprints · advice only · never connects to your DB</span></div>
  <small>Paste a pg_stat_statements export (CSV/JSON/psql) or slow-log
   <code> duration: … ms statement:</code> lines. Literals are redacted to
   <code> ?</code> before storage; Virgo ranks fingerprints by share of total
   time, flags risky patterns and drafts indexes to review with
   EXPLAIN (ANALYZE, BUFFERS). It never connects to or modifies any database.</small>
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <article className="card stack db-card">
   <strong>Ingest snapshot</strong>
   <div className="row wrap">
    <input value={name} onChange={e=>setName(e.target.value)} placeholder="Import name" aria-label="Import name"
     style={{flex:1,minWidth:180}}/>
    <label className="upload"><Upload size={15}/> Upload file
     <input type="file" accept=".csv,.json,.log,.txt"       onChange={async e=>{const f=e.target.files?.[0];if(f)setContent(await f.text());}}/></label>
    <button disabled={busy} onClick={()=>setContent(SAMPLE)}>Sample snapshot</button>
   </div>
   <textarea value={content} onChange={e=>setContent(e.target.value)}
    placeholder={"query,calls,total_exec_time,mean_exec_time,max_exec_time,rows\n\"SELECT …\",…"}
    aria-label="pg_stat_statements or slow log paste"/>
   <div className="row wrap">
    <button className="primary" disabled={busy||!content.trim()}
     onClick={()=>act({action:"ingest",name,content},"Snapshot analysed — literals redacted.")}>
     <Database size={15}/> Analyse snapshot</button>
   </div>
  </article>
  {!imports.length&&<article className="card"><strong>No snapshots yet.</strong>
   <p>Export the top rows from pg_stat_statements, or try the sample.</p></article>}
  {imports.map(imp=>{const s=imp.summary||{},h=s.health||{};
   return <article className="card stack db-card" key={imp.id}>
    <div className="row wrap"><strong>{imp.name}</strong>
     <span className={"db-pill db-"+(h.level||"watch")}>health {h.score??"—"}/100 · {h.level}</span>
     <span className="db-pill">{imp.format}</span>
     <span className="db-pill">{plural(s.fingerprints||0,"fingerprint")}</span>
     <span className="db-pill">{Number(s.calls||0).toLocaleString()} calls</span>
     <span className="db-pill">{Math.round((s.total_ms||0)/100)/10}s total</span>
     <span className="db-pill">{s.index_suggestions||0} index drafts</span>
     <small className="right">{fmtDate(imp.created_at)}</small></div>
    {(h.reasons||[]).length>0&&<small>{h.reasons.join(" · ")}</small>}
    {imp.ai_summary&&<p className="card">{imp.ai_summary}
     <small> {imp.ai_model?"AI summary":"template summary"}</small></p>}
    <div className="row wrap">
     <button disabled={busy} onClick={()=>act({action:"summarize",id:imp.id},"Summary ready")}>
      <Sparkles size={15}/> AI summary</button>
     {data.admin&&<button disabled={busy} onClick={()=>act({action:"delete",id:imp.id},"Import deleted.")}>
      <Trash2 size={14}/> Delete</button>}
    </div>
    {(imp.queries||[]).map(q=><div className="stack db-query" key={q.id}>
     <div className="row wrap"><strong>[{q.ref}]</strong>
      <span className="db-pill">{q.share_pct}% of time</span>
      <span className="db-pill">mean {q.mean_ms}ms</span>
      <span className="db-pill">max {q.max_ms}ms</span>
      <span className="db-pill">{Number(q.calls).toLocaleString()} calls</span>
      {(q.flags||[]).map(f=><span key={f.code}
        className={"db-pill db-"+(f.severity==="critical"?"critical":f.severity==="high"?"at-risk":"watch")}>
        {f.label}</span>)}
     </div>
     <div className="db-share"><i style={{width:Math.min(100,q.share_pct)+"%"}}/></div>
     <code className="db-sql">{q.fingerprint}</code>
     {(q.suggestions||[]).length>0&&<ul className="db-advice">{q.suggestions.map((x,i)=><li key={i}>{x}</li>)}</ul>}
     {q.index_suggestion&&<code className="db-sql">{q.index_suggestion}</code>}
    </div>)}
   </article>;})}
 </section>;
}
