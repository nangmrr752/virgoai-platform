// Real backup / restore DR (Admin -> Backup & DR).
// A backup is a workspace-scoped logical snapshot (rows of every table
// carrying this workspace, sessions and credential columns stripped)
// sealed in an AES-256-GCM envelope whose key is derived from an
// operator passphrase that is never stored. Artifacts can be exported,
// imported, uploaded to an S3-compatible target (SigV4, credentials
// only from env refs) and verified by an isolated restore dry-run:
// rows are inserted into TEMP tables inside a transaction that is
// always rolled back, so production is never overwritten. PITR
// metadata (capture time, WAL LSN when available, base-backup and
// WAL-archive refs) travels in the manifest; true point-in-time
// recovery still needs WAL archiving at the database layer.
// See docs/backup-restore-dr.md.
import {createHash,createHmac,randomBytes,scryptSync,
 createCipheriv,createDecipheriv,timingSafeEqual} from "node:crypto";
import {pinnedFetch,LOOPBACK_CIDRS} from "./outbound-fetch.mjs";
function bad(m,s=400){throw Object.assign(Error(m),{status:s,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const num=v=>Number(v)||0;
export const MAX_PLAINTEXT=8*1024*1024;
export const MAX_ENVELOPE=12*1024*1024;
const IDENT=/^[a-z_][a-z0-9_]{0,62}$/;
const SENSITIVE=/(^|_)(hash|secrets?|sealed|tokens?|password|passwd|credentials?|private|totp|verifier|api_key|access_key|auth|hook|vapid|cookie|session)($|_)/i;
const USAGE_TOKENS=new Set(["input_tokens","output_tokens","total_tokens","tokens_used"]);
export const stripSensitive=row=>{
 const out={};
 for(const [k,v] of Object.entries(row||{}))
  // *_ref columns hold env-var names, not secret values; usage token
  // counts are metrics, not credentials.
  if(k.endsWith("_ref")||USAGE_TOKENS.has(k)||!SENSITIVE.test(k))out[k]=v;
 return out;};
function passphrase(v){
 const p=String(v??"");
 if(p.length<12||p.length>256)
  bad("Backup passphrase must be 12-256 characters");
 return p;}
const sha256=data=>createHash("sha256").update(data).digest("hex");
export function encryptBundle(snapshot,pass){
 const plain=Buffer.from(JSON.stringify(snapshot),"utf8");
 if(plain.length>MAX_PLAINTEXT)
  bad("Workspace snapshot exceeds 8 MB logical-backup cap; "+
   "use the pg_dump backup scripts for this database",413);
 const salt=randomBytes(16),iv=randomBytes(12);
 const key=scryptSync(passphrase(pass),salt,32,
  {N:32768,r:8,p:1,maxmem:64*1024*1024});
 const cipher=createCipheriv("aes-256-gcm",key,iv);
 const body=Buffer.concat([cipher.update(plain),cipher.final()]);
 const envelope={format:"virgo-backup-v1",
  algorithm:"aes-256-gcm",kdf:"scrypt-n32768-r8-p1",
  manifest:snapshot.manifest,
  plaintext_sha256:sha256(plain),
  salt:salt.toString("base64"),iv:iv.toString("base64"),
  tag:cipher.getAuthTag().toString("base64"),
  ciphertext:body.toString("base64")};
 return {envelope,text:JSON.stringify(envelope),
  plaintext_sha256:envelope.plaintext_sha256,
  size_bytes:Buffer.byteLength(JSON.stringify(envelope))};}
export function parseEnvelope(input){
 let env=input;
 if(typeof input==="string"){
  if(Buffer.byteLength(input)>MAX_ENVELOPE)
   bad("Backup bundle exceeds 12 MB import cap",413);
  try{env=JSON.parse(input);}catch{bad("Backup bundle is not JSON");}}
 if(!env||typeof env!=="object"||env.format!=="virgo-backup-v1")
  bad("Not a virgo-backup-v1 bundle");
 for(const k of ["salt","iv","tag","ciphertext","plaintext_sha256"])
  if(typeof env[k]!=="string"||!env[k])bad("Bundle is missing "+k);
 if(JSON.stringify(env).length>MAX_ENVELOPE)
  bad("Backup bundle exceeds 12 MB import cap",413);
 return env;}
export function decryptBundle(input,pass){
 const env=parseEnvelope(input);
 let plain;
 try{
  const key=scryptSync(passphrase(pass),
   Buffer.from(env.salt,"base64"),32,
   {N:32768,r:8,p:1,maxmem:64*1024*1024});
  const decipher=createDecipheriv("aes-256-gcm",key,
   Buffer.from(env.iv,"base64"));
  decipher.setAuthTag(Buffer.from(env.tag,"base64"));
  plain=Buffer.concat([decipher.update(
   Buffer.from(env.ciphertext,"base64")),decipher.final()]);
 }catch{bad("Backup decrypt failed: wrong passphrase or tampered bundle");}
 const digest=sha256(plain);
 const expected=Buffer.from(env.plaintext_sha256,"hex");
 const actual=Buffer.from(digest,"hex");
 if(expected.length!==actual.length||
  !timingSafeEqual(expected,actual))
  bad("Backup checksum mismatch; bundle is corrupt");
 let snapshot;
 try{snapshot=JSON.parse(plain.toString("utf8"));}
 catch{bad("Backup plaintext is not valid JSON");}
 if(!snapshot?.manifest||!snapshot.tables||
  typeof snapshot.tables!=="object")
  bad("Backup snapshot shape is invalid");
 return {envelope:env,snapshot,plaintext_sha256:digest};}
const ENV_REF=/^env:(BACKUP_[A-Z0-9_]{2,80})$/;
export function validateTarget(input={}){
 const name=str(input.name,120);
 if(name.length<2)bad("Target name is required");
 let url;
 try{url=new URL(str(input.endpoint,300));}
 catch{bad("S3 endpoint must be a valid URL");}
 const local=["127.0.0.1","localhost","::1"].includes(url.hostname);
 if(url.protocol!=="https:"&&
  !(local&&url.protocol==="http:"&&
   process.env.BACKUP_ALLOW_LOCAL_S3==="true"))
  bad("S3 endpoint must be https");
 if(url.username||url.password)
  bad("S3 endpoint must not carry credentials");
 if(url.search||url.hash)
  bad("S3 endpoint must not carry a query or fragment");
 const bucket=str(input.bucket,63).toLowerCase();
 if(!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket))
  bad("Bucket name is invalid");
 const prefix=str(input.prefix,200).replace(/^\/+|\/+$/g,"");
 if(prefix&&(!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(prefix)||
   prefix.split("/").some(seg=>seg==="."||seg===".."||seg==="")))
  bad("Prefix contains unsupported characters or path traversal");
 const credential_ref=str(input.credential_ref,100);
 if(!ENV_REF.test(credential_ref))
  bad("credential_ref must look like env:BACKUP_S3_MAIN "+
   "(keys live in BACKUP_S3_MAIN_ACCESS_KEY_ID / "+
   "BACKUP_S3_MAIN_SECRET_ACCESS_KEY)");
 const region=str(input.region||"us-east-1",40);
 if(!/^[a-z0-9-]{3,40}$/.test(region))bad("Region is invalid");
 return {name,endpoint:url.toString().replace(/\/$/,""),bucket,prefix,
  region,credential_ref,
  base_backup_ref:str(input.base_backup_ref,300),
  wal_archive_ref:str(input.wal_archive_ref,300),
  enabled:input.enabled!==false};}
export function validatePolicy(input={}){
 const cadence_hours=Math.round(Number(input.cadence_hours)||24);
 if(cadence_hours<1||cadence_hours>720)
  bad("cadence_hours must be 1-720");
 const keep_count=Math.round(Number(input.keep_count)||14);
 if(keep_count<1||keep_count>365)bad("keep_count must be 1-365");
 const rpo_minutes=Math.round(Number(input.rpo_minutes)||1440);
 if(rpo_minutes<5||rpo_minutes>43200)
  bad("rpo_minutes must be 5-43200");
 const rto_minutes=Math.round(Number(input.rto_minutes)||240);
 if(rto_minutes<5||rto_minutes>10080)
  bad("rto_minutes must be 5-10080");
 const passphrase_ref=str(input.passphrase_ref,100);
 if(passphrase_ref&&!ENV_REF.test(passphrase_ref))
  bad("passphrase_ref must look like env:BACKUP_PASSPHRASE_MAIN");
 const target_id=input.target_id==null||input.target_id===""?null:
  Math.round(Number(input.target_id));
 if(target_id!==null&&(!Number.isSafeInteger(target_id)||target_id<1))
  bad("Invalid target_id");
 return {enabled:input.enabled===true,cadence_hours,keep_count,
  rpo_minutes,rto_minutes,passphrase_ref,target_id};}
export function rpoRto({latest_captured_at,latest_restore_ms,
 policy={},now=new Date()}={}){
 const age=latest_captured_at?
  Math.max(0,(now-new Date(latest_captured_at))/60000):null;
 const restoreMinutes=latest_restore_ms==null?null:
  latest_restore_ms/60000;
 return {rpo_age_minutes:age==null?null:Math.round(age*10)/10,
  rpo_target_minutes:policy.rpo_minutes||1440,
  within_rpo:age==null?null:age<=(policy.rpo_minutes||1440),
  rto_measured_minutes:restoreMinutes==null?null:
   Math.round(restoreMinutes*100)/100,
  rto_target_minutes:policy.rto_minutes||240,
  within_rto:restoreMinutes==null?null:
   restoreMinutes<=(policy.rto_minutes||240)};}
const hmac=(key,data)=>createHmac("sha256",key).update(data).digest();
export function signS3({method="PUT",url,region="us-east-1",
 accessKey,secretKey,payloadHash,date=new Date()}){
 const u=new URL(url);
 const stamp=date.toISOString().replace(/[:-]|\.\d{3}/g,"");
 const day=stamp.slice(0,8);
 const headers={host:u.host,"x-amz-content-sha256":payloadHash,
  "x-amz-date":stamp};
 const signed=Object.keys(headers).sort().join(";");
 const canonical=[method,u.pathname,u.searchParams.toString(),
  Object.keys(headers).sort().map(k=>`${k}:${headers[k]}\n`).join(""),
  signed,payloadHash].join("\n");
 const scope=`${day}/${region}/s3/aws4_request`;
 const toSign=["AWS4-HMAC-SHA256",stamp,scope,
  sha256(canonical)].join("\n");
 let key=hmac("AWS4"+secretKey,day);
 key=hmac(key,region);key=hmac(key,"s3");key=hmac(key,"aws4_request");
 const signature=createHmac("sha256",key).update(toSign).digest("hex");
 return {...headers,authorization:
  `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, `+
  `SignedHeaders=${signed}, Signature=${signature}`};}
async function uploadS3(target,key,body){
 if(String(key).split("/").some(seg=>seg==="."||seg===".."||seg===""))
  bad("Backup object key contains path traversal");
 const base=ENV_REF.exec(target.credential_ref)?.[1];
 const accessKey=base&&process.env[base+"_ACCESS_KEY_ID"];
 const secretKey=base&&process.env[base+"_SECRET_ACCESS_KEY"];
 if(!accessKey||!secretKey)
  bad(`S3 credentials not set in env (${base}_ACCESS_KEY_ID / `+
   `${base}_SECRET_ACCESS_KEY)`,409);
 const url=`${target.endpoint}/${target.bucket}/`+
  key.split("/").map(encodeURIComponent).join("/");
 const payloadHash=sha256(body);
 const headers=signS3({method:"PUT",url,region:target.region,
  accessKey,secretKey,payloadHash});
 let response;
 try{response=await pinnedFetch(url,{method:"PUT",body,redirect:"error",
   headers:{...headers,"content-type":"application/json"},
   timeoutMs:30000,maxBodyBytes:262144,label:"Backup S3 target",
   allowPrivateCidrs:process.env.BACKUP_ALLOW_LOCAL_S3==="true"?
    LOOPBACK_CIDRS:null});}
 catch(e){bad("S3 upload failed: "+str(e.message,200),502);}
 const etag=response.headers.get("etag")||"";
 await response.body?.cancel().catch(()=>{});
 if(!response.ok)
  bad(`S3 upload refused with HTTP ${response.status}`,502);
 return {url,etag,size_bytes:Buffer.byteLength(body)};}
const EXCLUDE=new Set(["sessions","challenges","usage_reservations",
 "backup_artifacts","backup_restore_runs","virgo_schema_migrations"]);
async function snapshotWorkspace(db,team,target=null){
 const columns=await db.rows(
  `select table_name,column_name,data_type,udt_name,is_generated
   from information_schema.columns
   where table_schema='public' order by table_name,ordinal_position`);
 const byTable=new Map();
 for(const c of columns){
  if(!IDENT.test(c.table_name)||EXCLUDE.has(c.table_name))continue;
  if(!byTable.has(c.table_name))byTable.set(c.table_name,[]);
  byTable.get(c.table_name).push(c);}
 const tables={},schema={};
 let rowCount=0;
 for(const [table,cols] of byTable){
  const names=cols.map(c=>c.column_name);
  let where=null;
  if(names.includes("team"))where="team=$1";
  else if(table==="people")where="team=$1";
  else if(table==="teams")where="name=$1";
  else if(table==="org"&&team==="General")where="true";
  else if(names.includes("knowledge_team"))where="knowledge_team=$1";
  else if((table==="events"||table==="turns"))
   where="person in (select id from people where team=$1)";
  else continue;
  const params=where==="true"?[]:[team];
  const found=await db.rows(
   `select to_jsonb(t) as row from public."${table}" t where ${where}`,
   ...params);
  const clean=found.map(r=>stripSensitive(r.row));
  tables[table]=clean;rowCount+=clean.length;
  schema[table]=cols.map(c=>({name:c.column_name,type:c.data_type,
   udt:c.udt_name,generated:c.is_generated==="ALWAYS"}));}
 let pitr={wal_lsn:null,txid:null};
 try{pitr=await db.one(
  `select pg_current_wal_lsn()::text wal_lsn,
   txid_current()::text txid`);}catch{pitr={wal_lsn:null,txid:null};}
 const migration=await db.one(
  `select version from virgo_schema_migrations
   order by version desc limit 1`).catch(()=>null);
 const captured=new Date().toISOString();
 return {manifest:{team,captured_at:captured,
   format:"virgo-workspace-logical-v1",
   migration:migration?.version||null,
   table_count:Object.keys(tables).length,row_count:rowCount,
   excluded:[...EXCLUDE],
   credential_columns_stripped:true,
   pitr:{recovery_target_time:captured,
    wal_lsn:pitr?.wal_lsn||null,txid:pitr?.txid||null,
    base_backup_ref:target?.base_backup_ref||"",
    wal_archive_ref:target?.wal_archive_ref||"",
    note:"Logical snapshot point; PITR beyond this instant "+
     "requires database WAL archiving."}},
  schema,tables};}
async function verifyIsolated(pool,snapshot){
 const started=Date.now();
 const client=await pool.connect();
 const verified=[],skipped=[];
 let rowsInserted=0;
 try{
  await client.query("begin");
  await client.query("set local statement_timeout='60s'");
  const current=await client.query(
   `select table_name,column_name,data_type,udt_name,is_generated
    from information_schema.columns where table_schema='public'`);
  const byTable=new Map();
  for(const c of current.rows){
   if(!byTable.has(c.table_name))byTable.set(c.table_name,[]);
   byTable.get(c.table_name).push(c);}
  let index=0;
  for(const [table,rows] of Object.entries(snapshot.tables)){
   index++;
   if(!IDENT.test(table)||!byTable.has(table)){
    skipped.push({table,reason:"table not in current schema"});
    continue;}
   const cols=byTable.get(table);
   if(cols.some(c=>c.data_type==="USER-DEFINED"||
    c.data_type==="ARRAY")){
    skipped.push({table,reason:"custom/array column type"});
    continue;}
   const insertCols=cols.filter(c=>c.is_generated!=="ALWAYS")
    .map(c=>c.column_name).filter(n=>IDENT.test(n));
   const temp=`bv_${index}`;
   await client.query(
    `create temp table "${temp}" (like public."${table}"
     including defaults) on commit drop`);
   // Credential columns were stripped from the snapshot; their
   // NOT NULL must not fail the isolated verify.
   for(const c of cols)
    if(SENSITIVE.test(c.column_name)&&
     !c.column_name.endsWith("_ref")&&IDENT.test(c.column_name))
     await client.query(
      `alter table "${temp}" alter column "${c.column_name}"
       drop not null`);
   if(rows.length){
    const colList=insertCols.map(n=>`"${n}"`).join(",");
    const result=await client.query(
     `insert into "${temp}" (${colList})
      select ${colList} from
      jsonb_populate_recordset(null::public."${table}",$1::jsonb)`,
     [JSON.stringify(rows)]);
    rowsInserted+=result.rowCount;}
   verified.push({table,rows:rows.length});}
  await client.query("rollback");
 }catch(error){
  await client.query("rollback").catch(()=>{});
  throw error;
 }finally{client.release();}
 return {duration_ms:Date.now()-started,verified,skipped,
  tables_verified:verified.length,rows_inserted:rowsInserted};}
const pubTarget=r=>({id:Number(r.id),name:r.name,endpoint:r.endpoint,
 bucket:r.bucket,prefix:r.prefix,region:r.region,
 credential_ref:r.credential_ref,
 base_backup_ref:r.base_backup_ref,wal_archive_ref:r.wal_archive_ref,
 enabled:r.enabled,last_upload_at:r.last_upload_at,
 last_error:r.last_error,created_at:r.created_at});
const pubArtifact=r=>({id:Number(r.id),name:r.name,source:r.source,
 status:r.status,target_id:r.target_id?Number(r.target_id):null,
 object_key:r.object_key,manifest:r.manifest,
 plaintext_sha256:r.plaintext_sha256,
 envelope_sha256:r.envelope_sha256,
 size_bytes:Number(r.size_bytes),table_count:r.table_count,
 row_count:Number(r.row_count),captured_at:r.captured_at,
 uploaded_at:r.uploaded_at,error:r.error,created_at:r.created_at,
 downloadable:!!r.envelope});
const pubRun=r=>({id:Number(r.id),
 artifact_id:r.artifact_id?Number(r.artifact_id):null,
 status:r.status,duration_ms:r.duration_ms,
 table_count:r.table_count,row_count:Number(r.row_count),
 rpo_age_minutes:r.rpo_age_minutes==null?null:
  Number(r.rpo_age_minutes),
 within_rpo:r.within_rpo,within_rto:r.within_rto,detail:r.detail,
 evidence_sha256:r.evidence_sha256,error:r.error,
 created_at:r.created_at});
export function evidenceMarkdown({team,policy,artifacts,runs,summary}){
 const lines=[`# Backup & DR evidence — ${team}`,"",
  `Generated ${new Date().toISOString()}`,"",
  `- RPO: age ${summary.rpo_age_minutes??"unknown"} min `+
   `(target ${summary.rpo_target_minutes}, within: `+
   `${summary.within_rpo??"unknown"})`,
  `- RTO: measured ${summary.rto_measured_minutes??"unknown"} min `+
   `(target ${summary.rto_target_minutes}, within: `+
   `${summary.within_rto??"unknown"})`,
  `- Schedule: ${policy?.enabled?
   `every ${policy.cadence_hours}h`:"disabled"}`,"",
  "## Artifacts"];
 for(const a of artifacts.slice(0,20))
  lines.push(`- #${a.id} ${a.name} ${a.status} ${a.source} `+
   `${a.table_count} tables ${a.row_count} rows `+
   `sha256 ${a.plaintext_sha256.slice(0,16)}… `+
   `captured ${a.captured_at||a.created_at}`+
   (a.object_key?` object ${a.object_key}`:""));
 lines.push("","## Isolated restore dry-runs");
 for(const r of runs.slice(0,20))
  lines.push(`- #${r.id} artifact ${r.artifact_id??"-"} ${r.status} `+
   `${r.duration_ms}ms ${r.table_count} tables ${r.row_count} rows `+
   `within RPO ${r.within_rpo??"unknown"} / RTO `+
   `${r.within_rto??"unknown"}`);
 lines.push("","Restore dry-runs insert into TEMP tables in a "+
  "rolled-back transaction; production is never overwritten. "+
  "PITR beyond the snapshot instant requires WAL archiving.");
 return lines.join("\n");}
export function installBackupDr(app,{one,rows,pool,allow,check,event}){
 const db={one,rows},base="/api/operations/backup";
 async function state(team){
  const targets=(await rows(
   "select * from backup_targets where team=$1 order by id desc",
   team)).map(pubTarget);
  const policy=await one(
   "select * from backup_policies where team=$1",team);
  const artifacts=(await rows(
   `select id,team,name,source,status,target_id,object_key,manifest,
    plaintext_sha256,envelope_sha256,size_bytes,table_count,row_count,
    captured_at,uploaded_at,error,created_at,
    envelope is not null as envelope
    from backup_artifacts where team=$1
    order by id desc limit 50`,team)).map(pubArtifact);
  const runs=(await rows(
   `select * from backup_restore_runs where team=$1
    order by id desc limit 50`,team)).map(pubRun);
  const latest=artifacts.find(a=>a.status==="succeeded");
  const latestRun=runs.find(r=>r.status==="passed");
  const summary=rpoRto({
   latest_captured_at:latest?.captured_at||latest?.created_at,
   latest_restore_ms:latestRun?.duration_ms,policy:policy||{}});
  return {targets,policy:policy?{...policy,
    id:Number(policy.id),
    target_id:policy.target_id?Number(policy.target_id):null}:null,
   artifacts,runs,summary:{...summary,
    artifacts:artifacts.length,
    succeeded:artifacts.filter(a=>a.status==="succeeded").length,
    targets:targets.length,
    restore_passed:runs.filter(r=>r.status==="passed").length,
    restore_failed:runs.filter(r=>r.status==="failed").length}};}
 async function createArtifact({team,pass,source,userId,target=null,
  upload=false}){
  const snapshot=await snapshotWorkspace(db,team,target);
  const sealed=encryptBundle(snapshot,pass);
  const stamp=snapshot.manifest.captured_at.replace(/[:.]/g,"-");
  const name=`virgo-${team}-${stamp}.vbackup.json`
   .replace(/[^A-Za-z0-9._-]/g,"-");
  const key=target?[target.prefix,name].filter(Boolean).join("/"):"";
  let uploaded=null,uploadError="";
  if(upload&&target){
   try{uploaded=await uploadS3(target,key,sealed.text);}
   catch(e){uploadError=str(e.message,300);}}
  const row=await one(
   `insert into backup_artifacts(team,name,source,status,target_id,
    object_key,envelope,manifest,plaintext_sha256,envelope_sha256,
    size_bytes,table_count,row_count,captured_at,uploaded_at,error,
    created_by)
    values($1,$2,$3,'succeeded',$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,
    $13,$14,$15,$16) returning *`,
   team,name,source,target?.id||null,uploaded?key:"",
   sealed.text,JSON.stringify(snapshot.manifest),
   sealed.plaintext_sha256,sha256(sealed.text),sealed.size_bytes,
   snapshot.manifest.table_count,snapshot.manifest.row_count,
   snapshot.manifest.captured_at,uploaded?new Date():null,
   uploadError,userId);
  if(target)
   await rows(
    `update backup_targets set last_upload_at=$3,last_error=$4,
     updated_at=now() where id=$1 and team=$2 returning id`,
    target.id,team,uploaded?new Date():target.last_upload_at,
    uploadError);
  return {row,bundle:sealed.text,uploaded,uploadError};}
 async function runScheduled(){
  const due=await rows(
   `select * from backup_policies where enabled
    and next_run_at is not null and next_run_at<=now() limit 20`);
  for(const policy of due){
   const claimed=await one(
    `update backup_policies
     set next_run_at=now()+($2||' hours')::interval,last_run_at=now(),
     updated_at=now()
     where id=$1 and enabled and next_run_at<=now() returning id`,
    policy.id,String(policy.cadence_hours));
   if(!claimed)continue;
   try{
    const ref=ENV_REF.exec(policy.passphrase_ref||"")?.[1];
    const pass=ref&&process.env[ref];
    if(!pass)bad("Scheduled backup passphrase env is not set",409);
    const target=policy.target_id?await one(
     `select * from backup_targets where id=$1 and team=$2 and enabled`,
     policy.target_id,policy.team):null;
    const out=await createArtifact({team:policy.team,pass,
     source:"scheduled",userId:null,target,upload:!!target});
    if(out.uploadError)bad(out.uploadError,502);
    await rows(
     `update backup_policies set last_status='succeeded',
      last_error='' where id=$1 returning id`,policy.id);
    await rows(
     `delete from backup_artifacts where team=$1 and source='scheduled'
      and id not in (select id from backup_artifacts
       where team=$1 and source='scheduled'
       order by id desc limit $2) returning id`,
     policy.team,policy.keep_count);
   }catch(e){
    await rows(
     `update backup_policies set last_status='failed',last_error=$2
      where id=$1 returning id`,policy.id,str(e.message,300))
     .catch(()=>[]);}}}
 if(process.env.BACKUP_SCHEDULER_ENABLED!=="false"){
  const timer=setInterval(()=>runScheduled().catch(()=>{}),
   Math.max(5000,Number(process.env.BACKUP_TICK_MS)||60000));
  timer.unref?.();}
 app.get(base,allow("Operations"),async(req,res)=>{
  try{check(req.user.role==="admin","Administrator required",403);
   const s=await state(req.user.team);s.admin=true;res.json(s);}
  catch(e){res.status(e.status||500).json(
   {error:e.public?e.message:"Backup console failed"});}});
 app.post(base,allow("Operations"),async(req,res)=>{
  const team=req.user.team,action=req.body?.action;
  const reply=async(extra={},status=200)=>{
   const s=await state(team);s.admin=true;
   return res.status(status).json({...extra,...s});};
  try{
   check(req.user.role==="admin","Administrator required",403);
   if(action==="sample"){
    const target=validateTarget({name:"offsite-s3",
     endpoint:"https://s3.example.com",bucket:"virgo-backups",
     prefix:"virgo/prod",region:"us-east-1",
     credential_ref:"env:BACKUP_S3_MAIN",
     base_backup_ref:"basebackup-2026-12-26",
     wal_archive_ref:"s3://virgo-backups/wal"});
    await one(
     `insert into backup_targets(team,name,endpoint,bucket,prefix,
      region,credential_ref,base_backup_ref,wal_archive_ref,enabled,
      created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10)
      on conflict(team,name) do update set endpoint=excluded.endpoint,
      bucket=excluded.bucket,prefix=excluded.prefix,
      credential_ref=excluded.credential_ref,
      base_backup_ref=excluded.base_backup_ref,
      wal_archive_ref=excluded.wal_archive_ref,updated_at=now()
      returning id`,team,target.name,target.endpoint,target.bucket,
     target.prefix,target.region,target.credential_ref,
     target.base_backup_ref,target.wal_archive_ref,req.user.id);
    const t=await one(
     "select id from backup_targets where team=$1 and name=$2",
     team,target.name);
    const p=validatePolicy({enabled:false,cadence_hours:24,
     keep_count:14,rpo_minutes:1440,rto_minutes:240,
     passphrase_ref:"env:BACKUP_PASSPHRASE_MAIN",target_id:Number(t.id)});
    await one(
     `insert into backup_policies(team,enabled,cadence_hours,target_id,
      passphrase_ref,keep_count,rpo_minutes,rto_minutes,next_run_at,
      updated_by) values($1,$2,$3,$4,$5,$6,$7,$8,
      now()+interval '24 hours',$9)
      on conflict(team) do update set cadence_hours=excluded.cadence_hours,
      target_id=excluded.target_id,
      passphrase_ref=excluded.passphrase_ref,
      keep_count=excluded.keep_count,rpo_minutes=excluded.rpo_minutes,
      rto_minutes=excluded.rto_minutes,updated_at=now() returning id`,
     team,p.enabled,p.cadence_hours,p.target_id,p.passphrase_ref,
     p.keep_count,p.rpo_minutes,p.rto_minutes,req.user.id);
    await event(req,"Admin","Registered sample backup target and policy");
    return reply({sampled:true});}
   if(action==="create_target"){
    const t=validateTarget(req.body);
    const row=await one(
     `insert into backup_targets(team,name,endpoint,bucket,prefix,
      region,credential_ref,base_backup_ref,wal_archive_ref,enabled,
      created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      on conflict(team,name) do update set endpoint=excluded.endpoint,
      bucket=excluded.bucket,prefix=excluded.prefix,
      region=excluded.region,credential_ref=excluded.credential_ref,
      base_backup_ref=excluded.base_backup_ref,
      wal_archive_ref=excluded.wal_archive_ref,
      enabled=excluded.enabled,updated_at=now() returning id`,
     team,t.name,t.endpoint,t.bucket,t.prefix,t.region,
     t.credential_ref,t.base_backup_ref,t.wal_archive_ref,t.enabled,
     req.user.id);
    await event(req,"Admin","Saved backup target "+t.name);
    return reply({target_id:Number(row.id)},201);}
   if(action==="delete_target"){
    const id=Math.round(Number(req.body.target_id));
    const row=await one(
     "delete from backup_targets where id=$1 and team=$2 returning name",
     id,team);
    check(row,"Target not found",404);
    await event(req,"Admin","Deleted backup target "+row.name);
    return reply({deleted:true});}
   if(action==="save_policy"){
    const p=validatePolicy(req.body);
    if(p.enabled&&!p.passphrase_ref)
     bad("Scheduled backups need passphrase_ref env:NAME");
    if(p.target_id){
     const t=await one(
      "select id from backup_targets where id=$1 and team=$2",
      p.target_id,team);
     check(t,"Target not found",404);}
    await one(
     `insert into backup_policies(team,enabled,cadence_hours,target_id,
      passphrase_ref,keep_count,rpo_minutes,rto_minutes,next_run_at,
      updated_by) values($1,$2,$3,$4,$5,$6,$7,$8,
      case when $2 then now()+make_interval(hours=>$3) end,$9)
      on conflict(team) do update set enabled=excluded.enabled,
      cadence_hours=excluded.cadence_hours,
      target_id=excluded.target_id,
      passphrase_ref=excluded.passphrase_ref,
      keep_count=excluded.keep_count,rpo_minutes=excluded.rpo_minutes,
      rto_minutes=excluded.rto_minutes,
      next_run_at=case when excluded.enabled
       then coalesce(backup_policies.next_run_at,
        now()+make_interval(hours=>excluded.cadence_hours))
       else null end,
      updated_by=excluded.updated_by,updated_at=now() returning id`,
     team,p.enabled,p.cadence_hours,p.target_id,p.passphrase_ref,
     p.keep_count,p.rpo_minutes,p.rto_minutes,req.user.id);
    await event(req,"Admin","Saved backup schedule policy");
    return reply({saved:true});}
   if(action==="create_backup"){
    const target=req.body.target_id?await one(
     `select * from backup_targets where id=$1 and team=$2 and enabled`,
     Math.round(Number(req.body.target_id)),team):null;
    if(req.body.target_id)check(target,"Target not found",404);
    const out=await createArtifact({team,pass:req.body.passphrase,
     source:"manual",userId:req.user.id,target,
     upload:req.body.upload===true&&!!target});
    await event(req,"Admin",
     `Created encrypted backup #${out.row.id} `+
     `(${out.row.table_count} tables, ${out.row.row_count} rows)`+
     (out.uploaded?" and uploaded to S3":""));
    return reply({artifact_id:Number(out.row.id),
     bundle:out.bundle,filename:out.row.name,
     uploaded:!!out.uploaded,upload_error:out.uploadError},201);}
   if(action==="import_backup"){
    const env=parseEnvelope(req.body.bundle);
    const opened=decryptBundle(env,req.body.passphrase);
    const m=opened.snapshot.manifest;
    const row=await one(
     `insert into backup_artifacts(team,name,source,status,envelope,
      manifest,plaintext_sha256,envelope_sha256,size_bytes,table_count,
      row_count,captured_at,created_by)
      values($1,$2,'imported','succeeded',$3,$4::jsonb,$5,$6,$7,$8,$9,
      $10,$11) returning *`,
     team,str(req.body.name||"imported-backup.vbackup.json",200),
     JSON.stringify(env),JSON.stringify(m),
     opened.plaintext_sha256,sha256(JSON.stringify(env)),
     Buffer.byteLength(JSON.stringify(env)),
     num(m.table_count),num(m.row_count),
     m.captured_at||null,req.user.id);
    await event(req,"Admin","Imported encrypted backup #"+row.id);
    return reply({artifact_id:Number(row.id)},201);}
   if(action==="download_artifact"){
    const row=await one(
     `select name,envelope from backup_artifacts
      where id=$1 and team=$2`,
     Math.round(Number(req.body.artifact_id)),team);
    check(row?.envelope,"Artifact not found",404);
    await event(req,"Admin","Downloaded encrypted backup "+row.name);
    return reply({bundle:row.envelope,filename:row.name});}
   if(action==="upload_s3"){
    const artifact=await one(
     "select * from backup_artifacts where id=$1 and team=$2",
     Math.round(Number(req.body.artifact_id)),team);
    check(artifact?.envelope,"Artifact not found",404);
    const target=await one(
     `select * from backup_targets where id=$1 and team=$2 and enabled`,
     Math.round(Number(req.body.target_id)),team);
    check(target,"Target not found",404);
    const key=[target.prefix,artifact.name].filter(Boolean).join("/");
    const uploaded=await uploadS3(target,key,artifact.envelope);
    await rows(
     `update backup_artifacts set target_id=$3,object_key=$4,
      uploaded_at=now(),error='' where id=$1 and team=$2 returning id`,
     artifact.id,team,target.id,key);
    await rows(
     `update backup_targets set last_upload_at=now(),last_error='',
      updated_at=now() where id=$1 and team=$2 returning id`,
     target.id,team);
    await event(req,"Admin",
     `Uploaded backup #${artifact.id} to S3 target ${target.name}`);
    return reply({uploaded:true,object_key:key,etag:uploaded.etag});}
   if(action==="dry_run_restore"){
    const artifact=await one(
     "select * from backup_artifacts where id=$1 and team=$2",
     Math.round(Number(req.body.artifact_id)),team);
    check(artifact?.envelope,"Artifact not found",404);
    const policy=await one(
     "select * from backup_policies where team=$1",team);
    const started=Date.now();
    try{
     const opened=decryptBundle(artifact.envelope,
      req.body.passphrase);
     const verified=await verifyIsolated(pool,opened.snapshot);
     const measured=rpoRto({
      latest_captured_at:artifact.captured_at||artifact.created_at,
      latest_restore_ms:verified.duration_ms,policy:policy||{}});
     const detail={...verified,manifest:opened.snapshot.manifest,
      isolated:"TEMP tables in rolled-back transaction"};
     const evidence=evidenceMarkdown({team,policy,
      artifacts:[pubArtifact(artifact)],
      runs:[{id:0,artifact_id:Number(artifact.id),status:"passed",
       duration_ms:verified.duration_ms,
       table_count:verified.tables_verified,
       row_count:verified.rows_inserted,
       within_rpo:measured.within_rpo,
       within_rto:measured.within_rto}],summary:measured});
     const run=await one(
      `insert into backup_restore_runs(team,artifact_id,status,
       duration_ms,table_count,row_count,rpo_age_minutes,within_rpo,
       within_rto,detail,evidence_sha256,created_by)
       values($1,$2,'passed',$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11)
       returning id`,team,artifact.id,verified.duration_ms,
      verified.tables_verified,verified.rows_inserted,
      measured.rpo_age_minutes,measured.within_rpo,
      measured.within_rto,JSON.stringify(detail),sha256(evidence),
      req.user.id);
     await event(req,"Admin",
      `Isolated restore dry-run passed for backup #${artifact.id} `+
      `(${verified.tables_verified} tables, `+
      `${verified.rows_inserted} rows, ${verified.duration_ms}ms)`);
     return reply({run_id:Number(run.id),result:"passed",
      ...measured,detail},201);
    }catch(e){
     await one(
      `insert into backup_restore_runs(team,artifact_id,status,
       duration_ms,error,created_by)
       values($1,$2,'failed',$3,$4,$5) returning id`,
      team,artifact.id,Date.now()-started,str(e.message,500),
      req.user.id).catch(()=>null);
     throw e;}}
   if(action==="export_evidence"){
    const s=await state(team);
    const body=evidenceMarkdown({team,policy:s.policy,
     artifacts:s.artifacts,runs:s.runs,summary:s.summary});
    await event(req,"Admin","Exported backup DR evidence");
    return reply({evidence_export:{body,sha256:sha256(body)}});}
   bad(`Unknown action "${str(action,60)}"`);
  }catch(error){
   return res.status(error.status||500).json(
    {error:error.public?error.message:"Backup DR failed"});}});}
