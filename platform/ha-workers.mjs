// HA scale-out workers (Admin -> HA workers).
// PostgreSQL is the coordination store, so every replica can serve
// traffic and run background work without a second broker: workers
// register + heartbeat, a named lease with a fencing token elects
// one scheduler leader per workspace, and durable jobs are claimed
// atomically with FOR UPDATE SKIP LOCKED. A job lease expiry makes a
// crashed worker's job reclaimable, while the fencing token stops a
// stale worker from completing a job another worker now owns.
// Retries back off exponentially; exhausted jobs go to dead-letter
// for an operator to retry or purge. Job kinds are a fixed catalog —
// payloads never carry shell, code, URLs or credentials.
// See docs/ha-scale-workers.md.
import {createHash,randomUUID} from "node:crypto";
import {hostname} from "node:os";
function bad(m,s=400){throw Object.assign(Error(m),{status:s,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const num=v=>Number(v)||0;
export const JOB_KINDS={
 echo:{label:"Echo",description:"Returns the bounded text unchanged."},
 digest:{label:"Digest",description:"SHA-256 digest of bounded text."},
 delay:{label:"Delay",description:"Waits a bounded number of milliseconds."},
 flaky:{label:"Flaky (proof)",description:"Fails until the named attempt, proving retry."},
 fail:{label:"Fail (proof)",description:"Always fails, proving dead-letter."}};
const SECRET_KEY=/password|passwd|secret|token|api[_-]?key|authorization|credential|private[_-]?key/i;
function scanPayload(value,depth=0){
 if(depth>6)bad("Job payload is nested too deeply");
 if(Array.isArray(value)){value.forEach(v=>scanPayload(v,depth+1));return;}
 if(value&&typeof value==="object")
  for(const [k,v] of Object.entries(value)){
   if(SECRET_KEY.test(k))
    bad("Job payloads must not carry credentials or secrets");
   scanPayload(v,depth+1);}}
export function validateJob(input={}){
 const kind=str(input.kind||"digest",60);
 if(!JOB_KINDS[kind])bad(`Unknown job kind "${kind}" — fixed catalog only`);
 const queue=str(input.queue||"default",60).toLowerCase();
 if(!/^[a-z0-9][a-z0-9_-]{1,59}$/.test(queue))
  bad("queue must be 2-60 chars of a-z, 0-9, dash or underscore");
 const payload=input.payload&&typeof input.payload==="object"&&
  !Array.isArray(input.payload)?input.payload:{};
 scanPayload(payload);
 if(JSON.stringify(payload).length>8000)
  bad("Job payload exceeds 8000 bytes");
 const clean={};
 if(kind==="echo"||kind==="digest")
  clean.text=str(payload.text||"virgo-ha-proof",2000);
 if(kind==="delay"){
  clean.ms=Math.round(Number(payload.ms)||100);
  if(clean.ms<0||clean.ms>5000)bad("delay ms must be 0-5000");}
 if(kind==="flaky"){
  clean.succeed_on_attempt=Math.round(
   Number(payload.succeed_on_attempt)||2);
  if(clean.succeed_on_attempt<1||clean.succeed_on_attempt>10)
   bad("succeed_on_attempt must be 1-10");}
 if(kind==="fail")clean.message=str(payload.message||"proof failure",200);
 const priority=Math.round(Number(input.priority)||0);
 if(priority<-100||priority>100)bad("priority must be -100..100");
 const max_attempts=Math.round(Number(input.max_attempts)||3);
 if(max_attempts<1||max_attempts>10)bad("max_attempts must be 1-10");
 const delay_seconds=Math.round(Number(input.delay_seconds)||0);
 if(delay_seconds<0||delay_seconds>86400)
  bad("delay_seconds must be 0-86400");
 const idempotency_key=str(input.idempotency_key,120)||null;
 return {kind,queue,payload:clean,priority,max_attempts,
  delay_seconds,idempotency_key};}
export function validatePolicy(input={}){
 const min_replicas=Math.round(Number(input.min_replicas)||1);
 const max_replicas=Math.round(Number(input.max_replicas)||10);
 const target_queue_per_worker=Math.round(
  Number(input.target_queue_per_worker)||20);
 const target_oldest_seconds=Math.round(
  Number(input.target_oldest_seconds)||60);
 if(min_replicas<1||min_replicas>50)bad("min_replicas must be 1-50");
 if(max_replicas<min_replicas||max_replicas>100)
  bad("max_replicas must be >= min_replicas and <= 100");
 if(target_queue_per_worker<1||target_queue_per_worker>10000)
  bad("target_queue_per_worker must be 1-10000");
 if(target_oldest_seconds<5||target_oldest_seconds>86400)
  bad("target_oldest_seconds must be 5-86400");
 return {enabled:input.enabled!==false,min_replicas,max_replicas,
  target_queue_per_worker,target_oldest_seconds};}
export const backoffSeconds=attempt=>
 Math.min(3600,5*2**Math.max(0,attempt-1));
export function workerState(worker,now=new Date()){
 if(!worker)return "offline";
 if(worker.status==="draining")return "draining";
 const age=(now-new Date(worker.heartbeat_at))/1000;
 return age<=30?"online":age<=120?"stale":"offline";}
export function scalingSignal({depth=0,oldest_seconds=0,active=0,
 policy={}}={}){
 const p={enabled:true,min_replicas:1,max_replicas:10,
  target_queue_per_worker:20,target_oldest_seconds:60,...policy};
 if(!p.enabled)return {desired_replicas:active,action:"disabled",
  reason:"Autoscaling policy is disabled",depth,oldest_seconds,active};
 let desired=Math.max(p.min_replicas,
  Math.ceil(depth/Math.max(1,p.target_queue_per_worker)));
 const reasons=[];
 if(depth>0)reasons.push(
  `${depth} queued / ${p.target_queue_per_worker} per worker`);
 else reasons.push("queue empty");
 if(depth>0&&oldest_seconds>p.target_oldest_seconds){
  desired=Math.max(desired,active+1);
  reasons.push(`oldest job ${Math.round(oldest_seconds)}s exceeds `+
   `${p.target_oldest_seconds}s target`);}
 desired=Math.min(p.max_replicas,Math.max(p.min_replicas,desired));
 return {desired_replicas:desired,depth,oldest_seconds,active,
  action:desired>active?"scale_up":desired<active?"scale_down":"steady",
  reason:reasons.join("; ")};}
export async function executeJob(job){
 const p=job.payload||{};
 if(job.kind==="echo")return {echo:str(p.text,2000)};
 if(job.kind==="digest")return {sha256:createHash("sha256")
  .update(str(p.text,2000)).digest("hex"),bytes:Buffer.byteLength(
  str(p.text,2000))};
 if(job.kind==="delay"){
  await new Promise(r=>setTimeout(r,Math.min(5000,num(p.ms))));
  return {waited_ms:num(p.ms)};}
 if(job.kind==="flaky"){
  if(num(job.attempts)<num(p.succeed_on_attempt||2))
   throw Error(`flaky proof failure on attempt ${job.attempts}`);
  return {succeeded_on_attempt:num(job.attempts)};}
 if(job.kind==="fail")throw Error(str(p.message,200)||"proof failure");
 throw Error(`Unknown job kind ${job.kind}`);}
export const CLAIM_SQL=`update ha_jobs set status='running',
 attempts=attempts+1,lease_owner=$3,
 lease_expires_at=now()+($4||' seconds')::interval,
 fencing_token=fencing_token+1,started_at=now(),updated_at=now()
 where id=(select id from ha_jobs where team=$1 and queue=any($2)
  and run_after<=now()
  and (status='queued'
   or (status='running' and lease_expires_at<now()))
  order by priority desc,run_after,id
  for update skip locked limit 1)
 returning *`;
export async function claimJob(db,team,queues,workerId,leaseSeconds=30){
 const job=await db.one(CLAIM_SQL,team,queues,workerId,
  String(Math.max(5,Math.min(600,leaseSeconds)))).catch(()=>null);
 if(!job)return null;
 await db.one(`insert into ha_job_attempts
  (team,job_id,attempt,worker_id,fencing_token)
  values($1,$2,$3,$4,$5) returning id`,
  team,job.id,job.attempts,workerId,job.fencing_token).catch(()=>null);
 return job;}
async function finishAttempt(db,job,status,error=""){
 await db.one(`update ha_job_attempts set status=$4,error=$5,
  finished_at=now() where job_id=$1 and worker_id=$2
  and fencing_token=$3 and status='running' returning id`,
  job.id,job.lease_owner,job.fencing_token,status,str(error,500))
  .catch(()=>null);}
export async function completeJob(db,job,result){
 const done=await db.one(`update ha_jobs set status='succeeded',
  result=$4,last_error='',lease_owner=null,lease_expires_at=null,
  completed_at=now(),updated_at=now()
  where id=$1 and team=$2 and status='running'
   and lease_owner=$3 and fencing_token=$5 returning *`,
  job.id,job.team,job.lease_owner,JSON.stringify(result||{}),
  job.fencing_token).catch(()=>null);
 if(done)await finishAttempt(db,job,"succeeded");
 else await finishAttempt(db,job,"lost_lease","fencing token stale");
 return done;}
export async function failJob(db,job,error){
 const dead=num(job.attempts)>=num(job.max_attempts);
 const done=await db.one(`update ha_jobs set
  status=$4,last_error=$5,lease_owner=null,lease_expires_at=null,
  run_after=case when $4='dead' then run_after
   else now()+($6||' seconds')::interval end,
  completed_at=case when $4='dead' then now() else null end,
  updated_at=now()
  where id=$1 and team=$2 and status='running'
   and lease_owner=$3 and fencing_token=$7 returning *`,
  job.id,job.team,job.lease_owner,dead?"dead":"queued",
  str(error?.message||error,500),String(backoffSeconds(job.attempts)),
  job.fencing_token).catch(()=>null);
 if(done)await finishAttempt(db,job,"failed",error?.message||error);
 else await finishAttempt(db,job,"lost_lease","fencing token stale");
 return done;}
export async function acquireLease(db,team,name,owner,ttlSeconds=30){
 return db.one(`insert into ha_leases(team,name,owner,expires_at)
  values($1,$2,$3,now()+($4||' seconds')::interval)
  on conflict(team,name) do update set owner=excluded.owner,
   fencing_token=ha_leases.fencing_token+1,acquired_at=now(),
   renewed_at=now(),expires_at=excluded.expires_at
   where ha_leases.expires_at<now() or ha_leases.owner=excluded.owner
  returning *`,team,name,owner,
  String(Math.max(5,Math.min(600,ttlSeconds)))).catch(()=>null);}
export async function renewLease(db,lease,ttlSeconds=30){
 if(!lease)return null;
 return db.one(`update ha_leases set renewed_at=now(),
  expires_at=now()+($5||' seconds')::interval
  where team=$1 and name=$2 and owner=$3 and fencing_token=$4
  returning *`,lease.team,lease.name,lease.owner,lease.fencing_token,
  String(Math.max(5,Math.min(600,ttlSeconds)))).catch(()=>null);}
export function createHaWorker({one,rows,workerId,role="all",
 queues=["default"],capacity=1,version="virgo-ha-1"}){
 const db={one,rows};let leader={};
 async function register(team){
  await one(`insert into ha_workers
   (team,worker_id,hostname,version,role,queues,capacity,status,
    heartbeat_at)
   values($1,$2,$3,$4,$5,$6,$7,'online',now())
   on conflict(team,worker_id) do update set hostname=excluded.hostname,
    version=excluded.version,role=excluded.role,queues=excluded.queues,
    capacity=excluded.capacity,
    status=case when ha_workers.status='draining'
     then 'draining' else 'online' end,
    heartbeat_at=now(),updated_at=now() returning id`,
   team,workerId,hostname(),version,role,JSON.stringify(queues),
   capacity).catch(()=>null);}
 async function tickTeam(team){
  await register(team);
  if(role!=="api"){
   const held=leader[team];
   leader[team]=held?await renewLease(db,held)||
    await acquireLease(db,team,"scheduler",workerId)
    :await acquireLease(db,team,"scheduler",workerId);}
  if(role==="api"||role==="scheduler")return {claimed:0,leader:!!leader[team]};
  const draining=await one(`select status from ha_workers
   where team=$1 and worker_id=$2`,team,workerId).catch(()=>null);
  if(draining?.status==="draining")return {claimed:0,draining:true};
  let claimed=0;
  for(let i=0;i<capacity;i++){
   const job=await claimJob(db,team,queues,workerId);
   if(!job)break;
   claimed++;
   try{
    const result=await executeJob(job);
    const done=await completeJob(db,job,result);
    if(done)await one(`update ha_workers set jobs_done=jobs_done+1,
     heartbeat_at=now() where team=$1 and worker_id=$2 returning id`,
     team,workerId).catch(()=>null);
   }catch(error){
    const done=await failJob(db,job,error);
    if(done)await one(`update ha_workers
     set jobs_failed=jobs_failed+1,heartbeat_at=now()
     where team=$1 and worker_id=$2 returning id`,
     team,workerId).catch(()=>null);}}
  return {claimed,leader:!!leader[team]};}
 async function tick(){
  const teams=await rows(`select name from teams order by name limit 100`)
   .catch(()=>[]);
  const out=[];
  for(const t of teams)out.push({team:t.name,...await tickTeam(t.name)});
  return out;}
 return {workerId,tick,tickTeam,leader:()=>leader};}
async function haState(db,team){
 const [workers,leases,jobs,policyRow,agg]=await Promise.all([
  db.rows(`select * from ha_workers where team=$1
   order by heartbeat_at desc limit 100`,team).catch(()=>[]),
  db.rows(`select * from ha_leases where team=$1 order by name`,team)
   .catch(()=>[]),
  db.rows(`select * from ha_jobs where team=$1
   order by id desc limit 60`,team).catch(()=>[]),
  db.one(`select * from ha_scaling_policies where team=$1`,team)
   .catch(()=>null),
  db.one(`select
   count(*) filter(where status='queued')::int queued,
   count(*) filter(where status='running')::int running,
   count(*) filter(where status='succeeded')::int succeeded,
   count(*) filter(where status='dead')::int dead,
   count(*) filter(where status='cancelled')::int cancelled,
   coalesce(extract(epoch from now()-min(created_at)
    filter(where status='queued')),0)::float oldest_seconds,
   count(*) filter(where status='succeeded'
    and completed_at>now()-interval '1 hour')::int done_1h
   from ha_jobs where team=$1`,team).catch(()=>null)]);
 const now=new Date();
 const mapped=workers.map(w=>({id:Number(w.id),worker_id:w.worker_id,
  hostname:w.hostname,version:w.version,role:w.role,queues:w.queues,
  capacity:w.capacity,status:w.status,state:workerState(w,now),
  synthetic:!!w.detail?.synthetic,jobs_done:num(w.jobs_done),
  jobs_failed:num(w.jobs_failed),started_at:w.started_at,
  heartbeat_at:w.heartbeat_at}));
 const active=mapped.filter(w=>w.state==="online").length;
 const policy=policyRow?{enabled:policyRow.enabled,
  min_replicas:policyRow.min_replicas,max_replicas:policyRow.max_replicas,
  target_queue_per_worker:policyRow.target_queue_per_worker,
  target_oldest_seconds:policyRow.target_oldest_seconds}
  :{enabled:true,min_replicas:1,max_replicas:10,
   target_queue_per_worker:20,target_oldest_seconds:60};
 const depth=num(agg?.queued),oldest=num(agg?.oldest_seconds);
 return {kinds:Object.entries(JOB_KINDS).map(([key,v])=>({key,...v})),
  workers:mapped,
  leases:leases.map(l=>({name:l.name,owner:l.owner,
   fencing_token:num(l.fencing_token),expires_at:l.expires_at,
   active:new Date(l.expires_at)>now})),
  jobs:jobs.map(j=>({id:Number(j.id),queue:j.queue,kind:j.kind,
   payload:j.payload,status:j.status,priority:j.priority,
   attempts:j.attempts,max_attempts:j.max_attempts,
   lease_owner:j.lease_owner,lease_expires_at:j.lease_expires_at,
   fencing_token:num(j.fencing_token),result:j.result,
   last_error:j.last_error,run_after:j.run_after,
   created_at:j.created_at,completed_at:j.completed_at})),
  policy,signal:scalingSignal({depth,oldest_seconds:oldest,active,policy}),
  summary:{workers:mapped.length,active,
   draining:mapped.filter(w=>w.state==="draining").length,
   leader:leases.find(l=>l.name==="scheduler"&&
    new Date(l.expires_at)>now)?.owner||null,
   queued:depth,running:num(agg?.running),
   succeeded:num(agg?.succeeded),dead:num(agg?.dead),
   cancelled:num(agg?.cancelled),done_1h:num(agg?.done_1h),
   oldest_seconds:Math.round(oldest)},
  admin:false};}
async function enqueue(db,team,input,userId){
 const job=validateJob(input);
 const row=await db.one(`insert into ha_jobs
  (team,queue,kind,payload,priority,max_attempts,run_after,
   idempotency_key,created_by)
  values($1,$2,$3,$4,$5,$6,now()+($7||' seconds')::interval,$8,$9)
  on conflict(team,idempotency_key) where idempotency_key is not null
  do nothing returning *`,team,job.queue,job.kind,
  JSON.stringify(job.payload),job.priority,job.max_attempts,
  String(job.delay_seconds),job.idempotency_key,userId);
 if(row)return {job:row,deduped:false};
 const existing=await db.one(`select * from ha_jobs
  where team=$1 and idempotency_key=$2`,team,job.idempotency_key);
 return {job:existing,deduped:true};}
export function installHaWorkers(app,{one,rows,allow,check,event}){
 const db={one,rows},base="/api/operations/ha";
 const workerId=str(process.env.WORKER_ID||
  `${hostname()}-${process.pid}-${randomUUID().slice(0,8)}`,120);
 const role=["all","api","worker","scheduler"].includes(
  process.env.HA_ROLE)?process.env.HA_ROLE:"all";
 const queues=(process.env.HA_QUEUES||"default").split(",")
  .map(q=>q.trim().toLowerCase()).filter(Boolean).slice(0,10);
 const capacity=Math.max(1,Math.min(16,
  Math.round(Number(process.env.HA_CAPACITY)||2)));
 const runtime=createHaWorker({one,rows,workerId,role,queues,capacity});
 if(process.env.HA_WORKER_ENABLED!=="false"){
  const timer=setInterval(()=>runtime.tick().catch(()=>{}),
   Math.max(1000,Number(process.env.HA_TICK_MS)||5000));
  timer.unref?.();
  setTimeout(()=>runtime.tick().catch(()=>{}),1500).unref?.();
  process.once("SIGTERM",()=>{
   rows(`update ha_workers set status='draining',heartbeat_at=now()
    where worker_id=$1 returning id`,workerId).catch(()=>[]);});}
 app.get(base,allow("Operations"),async(req,res)=>{
  const s=await haState(db,req.user.team);
  s.admin=req.user.role==="admin";s.this_worker=workerId;res.json(s);});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,team=req.user.team;
  const reply=async(extra={},status=200)=>{
   const s=await haState(db,team);
   s.admin=req.user.role==="admin";s.this_worker=workerId;
   return res.status(status).json({...extra,...s});};
  try{
   check(req.user.role==="admin","Administrator required",403);
   if(action==="enqueue"){
    const out=await enqueue(db,team,req.body,req.user.id);
    await event(req,"Operations",
     `HA job #${out.job.id} (${out.job.kind}) ${out.deduped?"already queued":"queued"}`);
    return reply({job_id:Number(out.job.id),deduped:out.deduped},
     out.deduped?200:201);}
   if(action==="sample"){
    for(const [id,roleName] of [["sample-worker-a","worker"],
     ["sample-worker-b","worker"]])
     await one(`insert into ha_workers
      (team,worker_id,hostname,version,role,queues,capacity,detail,
       heartbeat_at)
      values($1,$2,'sample-host','virgo-ha-1',$3,'["default"]',2,
       '{"synthetic":true}',now())
      on conflict(team,worker_id) do update set heartbeat_at=now(),
       status='online',detail='{"synthetic":true}' returning id`,
      team,id,roleName);
    await acquireLease(db,team,"scheduler","sample-worker-a");
    const stamp=Date.now();
    for(let i=1;i<=8;i++)
     await enqueue(db,team,{kind:"digest",queue:"default",
      payload:{text:`virgo-ha-sample-${i}`},
      idempotency_key:`sample-${stamp}-${i}`},req.user.id);
    await enqueue(db,team,{kind:"flaky",max_attempts:3,
     payload:{succeed_on_attempt:2},
     idempotency_key:`sample-${stamp}-flaky`},req.user.id);
    await enqueue(db,team,{kind:"fail",max_attempts:2,
     payload:{message:"sample dead-letter proof"},
     idempotency_key:`sample-${stamp}-fail`},req.user.id);
    await event(req,"Operations","HA sample cluster loaded");
    return reply({sampled:true});}
   if(action==="save_policy"){
    const p=validatePolicy(req.body);
    await one(`insert into ha_scaling_policies
     (team,enabled,min_replicas,max_replicas,target_queue_per_worker,
      target_oldest_seconds,updated_by)
     values($1,$2,$3,$4,$5,$6,$7)
     on conflict(team) do update set enabled=excluded.enabled,
      min_replicas=excluded.min_replicas,
      max_replicas=excluded.max_replicas,
      target_queue_per_worker=excluded.target_queue_per_worker,
      target_oldest_seconds=excluded.target_oldest_seconds,
      updated_by=excluded.updated_by,updated_at=now() returning id`,
     team,p.enabled,p.min_replicas,p.max_replicas,
     p.target_queue_per_worker,p.target_oldest_seconds,req.user.id);
    await event(req,"Operations","HA scaling policy saved");
    return reply({saved:true});}
   if(action==="drain_worker"||action==="resume_worker"){
    const id=str(req.body.worker_id,120);
    const row=await one(`update ha_workers set status=$3,
     heartbeat_at=now(),updated_at=now()
     where team=$1 and worker_id=$2 returning worker_id`,
     team,id,action==="drain_worker"?"draining":"online");
    check(row,"Worker not found",404);
    await event(req,"Operations",`HA worker ${id} ${action==="drain_worker"?"draining":"resumed"}`);
    return reply({worker_id:id});}
   if(action==="cancel_job"||action==="retry_dead"){
    const id=Math.round(Number(req.body.job_id));
    const row=action==="cancel_job"
     ?await one(`update ha_jobs set status='cancelled',
       lease_owner=null,lease_expires_at=null,completed_at=now(),
       updated_at=now() where team=$1 and id=$2
       and status in ('queued','dead') returning id`,team,id)
     :await one(`update ha_jobs set status='queued',attempts=0,
       last_error='',run_after=now(),completed_at=null,updated_at=now()
       where team=$1 and id=$2 and status='dead' returning id`,team,id);
    check(row,"Job not in a state for that action",409);
    await event(req,"Operations",`HA job #${id} ${action==="cancel_job"?"cancelled":"requeued"}`);
    return reply({job_id:id});}
   if(action==="purge_dead"){
    const row=await one(`with d as (delete from ha_jobs
     where team=$1 and status in ('dead','cancelled') returning id)
     select count(*)::int n from d`,team);
    await event(req,"Operations",`HA dead jobs purged: ${num(row?.n)}`);
    return reply({purged:num(row?.n)});}
   bad(`Unknown action "${str(action,60)}"`);
  }catch(error){
   return res.status(error.status||500).json(
    {error:error.public?error.message:"HA workers failed"});}});}
