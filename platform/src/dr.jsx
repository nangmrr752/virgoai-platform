import { words } from "../text.mjs";
import { fmtDate, fmtDay, plural } from "./format.js";
import { FormCard, PageIntro } from "./page.jsx";
import React,{useEffect,useState} from "react";
import {DatabaseBackup,ShieldCheck,TriangleAlert} from "lucide-react";
import "./dr.css";
const SAMPLE=`Restore complete\nIntegrity verified: checksum match\nSmoke passed: health check 200\nDuration: 95 minutes\n0 errors`;
export function Dr({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),[busy,lock]=useState(false),[evidence,setEvidence]=useState({});
 const [form,setForm]=useState({name:"",kind:"database",service:"",environment:"production",owner:"",backup_location:"",rpo_minutes:60,rto_minutes:240,schedule_days:30});
 async function load(){try{setData(await api("operations/dr"));}catch(e){warn(e.message);setData({targets:[],drills:[],readiness:{score:0,level:"unknown"}});}}
 useEffect(()=>{load();},[]);
 async function act(body,ok){lock(true);warn("");say("");try{const r=await api("operations/dr",body);if(r.targets)setData(d=>({...d,...r}));if(ok)say(ok);return r;}catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading DR drills…</p>;
 const set=k=>e=>setForm({...form,[k]:e.target.value});
 const r=data.readiness||{};
 return <section className="stack dr">
  <PageIntro note="never restores production">Register backup targets with RPO/RTO, run scheduled restore-test drills in isolated environments, paste evidence, and track readiness. Overdue drills raise incidents.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <article className="card row wrap"><div><div className="dr-score">{r.score}</div><span className={"dr-pill dr-"+r.level}>{r.level} readiness</span></div>
   <div className="stack"><span>{plural(r.total||0,"target")} · {r.passed||0} passed · {r.failed||0} failed · {r.never||0} never drilled</span>
   <span>{r.overdue||0} overdue · {r.due_soon||0} due within 7 days</span></div>
   <div className="right row wrap"><button disabled={busy} onClick={()=>act({action:"sample"},"Sample target added.")}>Load sample target</button>
   <button disabled={busy} onClick={()=>act({action:"check_overdue"},"Overdue check complete.")}><TriangleAlert size={15}/> Check overdue</button></div></article>
  <FormCard title="Register a backup target" open={!data.targets.length}><form className="stack" onSubmit={e=>{e.preventDefault();act({action:"create_target",...form,rpo_minutes:+form.rpo_minutes,rto_minutes:+form.rto_minutes,schedule_days:+form.schedule_days},"DR target registered.");}}>
   
   <div className="field-grid">
    <label>Name<input required value={form.name} onChange={set("name")} placeholder="prod-postgres"/></label>
    <label>Kind<select value={form.kind} onChange={set("kind")}><option value="database">Database</option><option value="kubernetes">Kubernetes</option><option value="object-storage">Object storage</option><option value="vm">VM</option><option value="files">Files</option><option value="saas">SaaS</option><option value="other">Other</option></select></label>
    <label>Service<input value={form.service} onChange={set("service")} placeholder="checkout"/></label>
    <label>Environment<input value={form.environment} onChange={set("environment")}/></label>
    <label>Owner<input value={form.owner} onChange={set("owner")} placeholder="platform"/></label>
    <label>Backup location<input value={form.backup_location} onChange={set("backup_location")} placeholder="s3://backups/prod"/></label>
    <label>RPO minutes<input type="number" min="1" value={form.rpo_minutes} onChange={set("rpo_minutes")}/></label>
    <label>RTO minutes<input type="number" min="1" value={form.rto_minutes} onChange={set("rto_minutes")}/></label>
    <label>Drill every days<input type="number" min="1" max="365" value={form.schedule_days} onChange={set("schedule_days")}/></label>
   </div><button className="primary" disabled={busy}>Register target</button></form></FormCard>
  {!data.targets.length&&<p className="card empty-state">No DR targets yet. Register your first backup target above.</p>}
  {data.targets.map(t=><article className="card stack dr-target" key={t.id}>
   <div className="row wrap"><strong>{t.name}</strong><span className="dr-pill">{words(t.kind)}</span>
   {t.last_result&&<span className={"dr-pill dr-"+t.last_result}>{t.last_result}</span>}
   {t.overdue&&<span className="dr-pill dr-overdue">overdue</span>}
   <small className="right">{t.service} · {t.environment}{t.owner?" · "+t.owner:""}</small></div>
   <div className="row wrap"><span>RPO {t.rpo_minutes}m</span><span>RTO {t.rto_minutes}m</span><span>every {t.schedule_days}d</span>
   <span>next {t.next_drill_at?fmtDay(t.next_drill_at):"—"}</span>
   {t.backup_location&&<code>{t.backup_location}</code>}</div>
   <div className="row wrap"><button className="primary" disabled={busy} onClick={()=>act({action:"start_drill",target_id:t.id},"Drill started — restore in an isolated environment.")}>Start drill</button>
   {data.admin&&<button disabled={busy} onClick={()=>act({action:"delete_target",id:t.id},"Target deleted.")}>Delete</button>}</div>
  </article>)}
  {data.drills.map(d=><article className="card stack dr-drill" key={d.id}>
   <div className="row wrap"><ShieldCheck/><strong>Drill · {d.target_name}</strong><span className="dr-pill">{words(d.status)}</span>
   {d.result&&<span className={"dr-pill dr-"+d.result}>{d.result}</span>}
   {d.duration_minutes!=null&&<span>{d.duration_minutes} min {d.within_rto?"· within RTO":"· over RTO"}</span>}
   <small className="right">{fmtDate(d.created_at)}</small></div>
   <div className="check-grid">{(d.checklist||[]).map((c,i)=><label key={i} className="check"><input type="checkbox" checked={!!c.done} disabled={d.status!=="running"||busy}
     onChange={()=>act({action:"toggle_step",id:d.id,index:i})}/>{c.label}</label>)}</div>
   {d.status==="running"&&<><label>Restore evidence<textarea rows={5} value={evidence[d.id]||""} placeholder={SAMPLE}
     onChange={e=>setEvidence({...evidence,[d.id]:e.target.value})}/></label>
    <div className="row wrap"><button type="button" onClick={()=>setEvidence({...evidence,[d.id]:SAMPLE})}>Load sample evidence</button>
    <button className="primary" disabled={busy} onClick={()=>act({action:"finish_drill",id:d.id,evidence:evidence[d.id]||""},"Drill finished.")}>Finish drill</button></div></>}
   {d.evidence?.excerpt&&<small><pre>{d.evidence.excerpt}</pre></small>}
  </article>)}
 </section>;
}
