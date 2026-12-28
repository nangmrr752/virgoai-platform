import { words } from "../text.mjs";
import { fmtDate } from "./format.js";
import React,{useEffect,useState} from "react";
import { FormCard, PageIntro, StatBar, count } from "./page.jsx";
import {Archive,CloudUpload,Download,FileText,Play,RefreshCw,
 ShieldCheck,Trash2,Upload} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";
import "./ai-defense.css";import "./backup-dr.css";
function download(name,body,type="application/json"){
 const blob=new Blob([body],{type});
 const a=document.createElement("a");
 a.href=URL.createObjectURL(blob);a.download=name;a.click();
 URL.revokeObjectURL(a.href);}
const TARGET_LABELS={name:"Target name",endpoint:"Endpoint",bucket:"Bucket",
 prefix:"Prefix",region:"Region",credential_ref:"Credential reference",
 base_backup_ref:"Base backup reference",wal_archive_ref:"WAL archive reference"};
export function BackupDr({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false),
 [pass,setPass]=useState(""),
 [target,setTarget]=useState({name:"offsite-s3",
  endpoint:"https://s3.example.com",bucket:"virgo-backups",
  prefix:"virgo/prod",region:"us-east-1",
  credential_ref:"env:BACKUP_S3_MAIN",base_backup_ref:"",
  wal_archive_ref:""}),
 [policy,setPolicy]=useState(null),[targetId,setTargetId]=useState("");
 async function load(){try{const d=await api("operations/backup");
   setData(d);setPolicy(d.policy||{enabled:false,cadence_hours:24,
    keep_count:14,rpo_minutes:1440,rto_minutes:240,
    passphrase_ref:"env:BACKUP_PASSPHRASE_MAIN",target_id:null});}
  catch(e){warn(e.message);setData({targets:[],artifacts:[],
   runs:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/backup",body);
   if(r.artifacts){setData(r);if(r.policy)setPolicy(r.policy);}
   if(r.bundle)download(r.filename||"virgo-backup.vbackup.json",
    r.bundle);
   if(r.evidence_export?.body)
    download("backup-dr-evidence.md",r.evidence_export.body,
     "text/markdown");
   say(msg+(r.upload_error?" Upload failed: "+r.upload_error:""));
   return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 async function importFile(file){
  if(!file)return;
  const text=await file.text();
  await act({action:"import_backup",name:file.name,bundle:text,
   passphrase:pass},"Encrypted backup imported and verified.");}
 if(!data)return <p>Loading backup &amp; DR…</p>;
 const s=data.summary||{};
 return <section className="stack alert-noise log-anomaly ai-defense backup-dr">
  <PageIntro note="admin">Real encrypted workspace backups: logical snapshot sealed
   with AES-256-GCM from your passphrase (never stored), export /
   import, S3-compatible upload by env credential reference,
   scheduled backups, PITR metadata, and isolated restore dry-runs
   into TEMP tables in a rolled-back transaction — production is
   never overwritten. PITR beyond the snapshot instant still needs
   database WAL archiving.</PageIntro>
  
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <StatBar>
   <span className={"an-pill "+(s.within_rpo?"an-ok":
    s.within_rpo===false?"an-bad":"")}>
    RPO age {s.rpo_age_minutes??"—"}m / target {s.rpo_target_minutes||1440}m</span>
   <span className={"an-pill "+(s.within_rto?"an-ok":
    s.within_rto===false?"an-bad":"")}>
    RTO measured {s.rto_measured_minutes??"—"}m / target {s.rto_target_minutes||240}m</span>
   <span className="an-pill">{count(s.succeeded||0, "backup(s)")}</span>
   <span className="an-pill">{count(s.targets||0, "S3 target(s)")}</span>
   <span className="an-pill an-ok">{count(s.restore_passed||0, "restore proof(s)")}</span>
   {s.restore_failed>0&&<span className="an-pill an-bad">
    {count(s.restore_failed, "failed dry-run(s)")}</span>}
   <button disabled={busy} onClick={load}>
    <RefreshCw size={15}/> Refresh</button>
   <button disabled={busy} onClick={()=>act({action:"sample"},
    "Sample S3 target and schedule policy registered.")}>
    <Play size={15}/> Sample target</button>
   <button disabled={busy} onClick={()=>act(
    {action:"export_evidence"},"Evidence exported and downloaded.")}>
    <FileText size={14}/> Export evidence</button>
  </StatBar>
  <FormCard title={<><ShieldCheck size={15}/> Create / import encrypted backup</>} open={!(data.targets||[]).length}>
   
   <div className="fields">
    <label className="field"><span>Backup passphrase</span><input type="password"
     placeholder="Passphrase (12+ chars, never stored)" value={pass}
     onChange={e=>setPass(e.target.value)}/></label>
    <label className="field"><span>Upload target</span><select value={targetId}
     onChange={e=>setTargetId(e.target.value)}>
     <option value="">No S3 upload</option>
     {(data.targets||[]).map(t=>
      <option key={t.id} value={t.id}>{t.name}</option>)}
    </select></label>
    <button disabled={busy||pass.length<12} onClick={()=>act(
     {action:"create_backup",passphrase:pass,
      target_id:targetId?Number(targetId):null,
      upload:!!targetId},
     "Encrypted backup created and downloaded.")}>
     <Download size={14}/> Create + download</button>
    <label className="backup-file"><Upload size={14}/> Import bundle
     <input hidden aria-label="Import backup bundle" type="file"
      accept=".json,application/json" disabled={busy||pass.length<12}
      onChange={e=>importFile(e.target.files?.[0])}/></label>
   </div>
   <small>Sessions and credential columns are stripped. Logical
    backups cap at 8 MB plaintext; larger databases use the
    pg_dump scripts / Helm CronJob.</small>
  </FormCard>
  <h2>S3-compatible targets</h2>
  <article className="card stack an-card">
   <div className="fields">
    {["name","endpoint","bucket","prefix","region","credential_ref",
     "base_backup_ref","wal_archive_ref"].map(k=>
     <label key={k} className="field"><span>{TARGET_LABELS[k]}</span>
      <input value={target[k]}
       onChange={e=>setTarget({...target,[k]:e.target.value})}/></label>)}
    <button disabled={busy} onClick={()=>act(
     {action:"create_target",...target},"S3 target saved.")}>
     Save target</button>
   </div>
   <small>Keys live only in env: credential_ref env:BACKUP_S3_MAIN
    reads BACKUP_S3_MAIN_ACCESS_KEY_ID and
    BACKUP_S3_MAIN_SECRET_ACCESS_KEY.</small>
  </article>
  {(data.targets||[]).map(t=><article key={t.id}
   className="card stack an-card">
   <div className="row wrap"><CloudUpload size={15}/>
    <strong>{t.name}</strong>
    <span className="an-pill">{t.bucket}/{t.prefix}</span>
    <span className="an-pill">{t.region}</span>
    <span className="an-pill">{t.credential_ref}</span>
    {t.last_upload_at&&<small>last upload{" "}
     {fmtDate(t.last_upload_at)}</small>}
    {t.last_error&&<span className="an-pill an-bad">{t.last_error}</span>}
    <button disabled={busy} onClick={()=>act(
     {action:"delete_target",target_id:t.id},"Target deleted.")}>
     <Trash2 size={14}/> Delete</button></div>
   <small>{t.endpoint}
    {t.base_backup_ref?` · base ${t.base_backup_ref}`:""}
    {t.wal_archive_ref?` · WAL ${t.wal_archive_ref}`:""}</small>
  </article>)}
  <h2>Schedule &amp; objectives</h2>
  {policy&&<article className="card stack an-card">
   <div className="fields">
    <label><input type="checkbox" checked={!!policy.enabled}
     onChange={e=>setPolicy({...policy,enabled:e.target.checked})}/>
     {" "}scheduled</label>
    {[["cadence_hours","Cadence hours"],["keep_count","Keep count"],
     ["rpo_minutes","RPO minutes"],["rto_minutes","RTO minutes"]]
     .map(([k,label])=><label key={k}>{label}
      <input type="number" min="1" value={policy[k]}
       onChange={e=>setPolicy({...policy,[k]:Number(e.target.value)})}/>
      </label>)}
    <label className="field"><span>Passphrase reference</span><input placeholder="env:BACKUP_PASSPHRASE_MAIN"
     value={policy.passphrase_ref||""}
     onChange={e=>setPolicy({...policy,passphrase_ref:e.target.value})}/></label>
    <label className="field"><span>Schedule target</span><select value={policy.target_id||""}
     onChange={e=>setPolicy({...policy,
      target_id:e.target.value?Number(e.target.value):null})}>
     <option value="">Store in Virgo only</option>
     {(data.targets||[]).map(t=>
      <option key={t.id} value={t.id}>{t.name}</option>)}
    </select></label>
    <button disabled={busy} onClick={()=>act(
     {action:"save_policy",...policy},"Backup schedule saved.")}>
     Save schedule</button>
   </div>
   <small>{policy.enabled?
    `Next run ${policy.next_run_at?
     fmtDate(policy.next_run_at):"pending"} · `+
    `last ${policy.last_status||"never"}`:
    "Schedule disabled. Passphrase comes from the env reference, "+
    "never from the database."}
    {policy.last_error?" · "+policy.last_error:""}</small>
  </article>}
  <h2>Artifacts</h2>
  {!(data.artifacts||[]).length&&<p className="card empty-state">Nothing here yet.</p>}
  {(data.artifacts||[]).map(a=><article key={a.id}
   className={"card stack an-card ad-actor ai-"+
    (a.status==="succeeded"?"low":"critical")}>
   <div className="row wrap"><strong>#{a.id} {a.name}</strong>
    <span className={"an-pill "+(a.status==="succeeded"?"an-ok":"an-bad")}>
     {words(a.status)}</span>
    <span className="an-pill">{a.source}</span>
    <span className="an-pill">{a.table_count} tables · {a.row_count} rows</span>
    <span className="an-pill">{Math.round(a.size_bytes/1024)} KB</span>
    {a.object_key&&<span className="an-pill an-ok">
     S3 {a.object_key}</span>}
    <small>captured {fmtDate(a.captured_at||a.created_at)} · sha256 {a.plaintext_sha256.slice(0,16)}…</small>
   </div>
   {a.manifest?.pitr&&<small>PITR target{" "}
    {a.manifest.pitr.recovery_target_time}
    {a.manifest.pitr.wal_lsn?` · WAL ${a.manifest.pitr.wal_lsn}`:""}
    {a.manifest.migration?` · migration ${a.manifest.migration}`:""}
   </small>}
   {a.error&&<small>{a.error}</small>}
   <div className="row wrap">
    <button disabled={busy||!a.downloadable} onClick={()=>act(
     {action:"download_artifact",artifact_id:a.id},
     "Encrypted bundle downloaded.")}>
     <Download size={14}/> Download</button>
    <button disabled={busy||pass.length<12} onClick={()=>act(
     {action:"dry_run_restore",artifact_id:a.id,passphrase:pass},
     "Isolated restore dry-run passed; production untouched.")}>
     <ShieldCheck size={14}/> Restore dry-run</button>
    {(data.targets||[]).map(t=>
     <button key={t.id} disabled={busy} onClick={()=>act(
      {action:"upload_s3",artifact_id:a.id,target_id:t.id},
      "Uploaded to "+t.name+".")}>
      <CloudUpload size={14}/> Upload {t.name}</button>)}
   </div>
  </article>)}
  <h2>Restore dry-run evidence</h2>
  {!(data.runs||[]).length&&<p className="card empty-state">Nothing here yet.</p>}
  {(data.runs||[]).map(r=><article key={r.id}
   className={"card stack an-card ad-actor ai-"+
    (r.status==="passed"?"low":"critical")}>
   <div className="row wrap"><strong>#{r.id} artifact {r.artifact_id}</strong>
    <span className={"an-pill "+(r.status==="passed"?"an-ok":"an-bad")}>
     {words(r.status)}</span>
    <span className="an-pill">{r.duration_ms}ms</span>
    <span className="an-pill">{r.table_count} tables · {r.row_count} rows</span>
    <span className="an-pill">RPO {r.within_rpo==null?"—":
     r.within_rpo?"within":"missed"}</span>
    <span className="an-pill">RTO {r.within_rto==null?"—":
     r.within_rto?"within":"missed"}</span>
    <small>{fmtDate(r.created_at)}</small></div>
   {r.detail?.skipped?.length>0&&<small>Skipped:{" "}
    {r.detail.skipped.map(x=>x.table).join(", ")}</small>}
   {r.error&&<small>{r.error}</small>}
  </article>)}
 </section>;}
