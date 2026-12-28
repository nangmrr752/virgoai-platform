// Retention policies + legal hold (Govern -> Retention).
// A policy sets keep-days per data class. Deletion is never automatic:
// a dry-run counts eligible rows per class, a different administrator
// approves that exact run, execution re-checks legal holds, and an
// active hold (one class or all) overrides every policy. Scheduled
// policies only create a pending-approval run. The audit log is
// append-only and deliberately has no purge target. Table and column
// names below are a hardcoded allowlist, never user input.
// See docs/retention-legal-hold.md.
import { many } from "./text.mjs";
import {createHash} from "node:crypto";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const num=v=>Number(v)||0;
// Each target: rows in $1 team older than $2 cutoff, extra guard SQL.
const T=(table,time,extra="")=>({table,time,extra});
export const DATA_CLASSES=[
 {key:"security_events",label:"Security events",default_days:365,
  description:"Normalized security events behind incidents.",
  targets:[T("security_events","coalesce(occurred_at,created_at)")]},
 {key:"connector_events",label:"Connector events",default_days:180,
  description:"Events synced from Connector Hub sources.",
  targets:[T("connector_events","occurred_at")]},
 {key:"log_anomaly_events",label:"Log anomaly events",default_days:180,
  description:"Ingested application/network/security log events.",
  targets:[T("log_anomaly_events","occurred_at")]},
 {key:"ai_guard_evaluations",label:"AI guard evaluations",default_days:365,
  description:"Prompt firewall, output guard, MCP gateway and agent "+
   "identity decisions. Pending approvals are never purged.",
  targets:["prompt_firewall_evaluations","output_guard_evaluations",
   "mcp_gateway_evaluations","agent_identity_evaluations"]
   .map(t=>T(t,"created_at","and status<>'pending_approval'"))},
 {key:"honeypot_hits",label:"Honeypot hits",default_days:365,
  description:"Decoy and canary-token touches.",
  targets:[T("honeypot_hits","created_at")]},
 {key:"monitoring_checks",label:"Monitoring checks",default_days:90,
  description:"Uptime, browser journey and SLO snapshot history.",
  targets:[T("uptime_checks","checked_at"),T("journey_runs","checked_at"),
   T("slo_snapshots","checked_at")]},
 {key:"model_usage",label:"Model usage",default_days:730,
  description:"Token usage and cost accounting rows.",
  targets:[T("model_usage","created")]},
 {key:"pentest_traffic",label:"Pentest traffic",default_days:365,
  description:"Captured ARTEX engagement traffic (headers/quotes).",
  targets:[T("pentest_traffic","created_at")]},
 {key:"chat_turns",label:"Chat turns",default_days:730,
  description:"AI chat prompts/answers for people in this workspace. "+
   "Favourites are never purged.",
  targets:[{table:"turns",time:"t.created",chat:true}]},
];
export const PROTECTED_CLASSES=[
 {key:"audit_log",label:"Audit log",
  description:"Append-only by database trigger; retention can report "+
   "it but never purge it."}];
export const classByKey=key=>
 DATA_CLASSES.find(c=>c.key===key)||null;
export function validatePolicy(input={}){
 const data_class=str(input.data_class,60);
 if(!classByKey(data_class))
  bad(`Unknown data class "${data_class}" — pick from the catalog`);
 const keep_days=Math.round(Number(input.keep_days));
 if(!Number.isFinite(keep_days)||keep_days<1||keep_days>36500)
  bad("keep_days must be between 1 and 36500");
 const cadence=Math.round(Number(input.schedule_cadence_days)||7);
 if(cadence<1||cadence>365)
  bad("schedule_cadence_days must be between 1 and 365");
 return {data_class,keep_days,enabled:input.enabled!==false,
  schedule_enabled:input.schedule_enabled===true,
  schedule_cadence_days:cadence,notes:str(input.notes,1000)};}
export function validateHold(input={}){
 const matter=str(input.matter,200);
 if(matter.length<2)bad("Legal hold matter name is required");
 const data_class=str(input.data_class||"all",60);
 if(data_class!=="all"&&!classByKey(data_class))
  bad(`Unknown data class "${data_class}" — use all or a catalog class`);
 const reason=str(input.reason,1000);
 if(reason.length<10)
  bad("Legal hold reason (10+ chars) is required");
 return {matter,custodian:str(input.custodian,200),data_class,reason};}
export function holdCovers(holds,dataClass){
 return (holds||[]).some(h=>h.status==="active"&&
  (h.data_class==="all"||h.data_class===dataClass));}
export function cutoffFor(keepDays,now=new Date()){
 return new Date(now.getTime()-keepDays*864e5).toISOString();}
export function runState(run,now=new Date()){
 if(!run)return "none";
 if(["dry_run","pending_approval","approved"].includes(run.status)&&
   run.expires_at&&new Date(run.expires_at)<=now)return "expired";
 return run.status;}
export function evidenceMarkdown({team,policies,holds,runs,generated}){
 const line=(k,v)=>`- ${k}: ${v}`;
 return [`# Retention & legal hold evidence — ${team}`,``,
  `Generated: ${generated}`,``,`## Policies`,
  ...(policies.length?policies.map(p=>line(p.data_class,
   `keep ${p.keep_days} days, ${p.enabled?"enabled":"disabled"}`+
   (p.schedule_enabled?
    `, scheduled every ${p.schedule_cadence_days} days `+
    "(approval still required)":""))):["- none configured"]),
  ``,`## Legal holds`,
  ...(holds.length?holds.map(h=>line(`#${h.id} ${h.matter}`,
   `${h.status}, class ${h.data_class}`+
   (h.custodian?`, custodian ${h.custodian}`:"")+` — ${h.reason}`+
   (h.status==="released"?` (released: ${h.release_reason})`:""))):
   ["- none"]),
  ``,`## Purge runs`,
  ...(runs.length?runs.map(r=>line(`#${r.id} ${r.trigger}/${r.status}`,
   `${num(r.eligible_rows)} eligible, ${num(r.deleted_rows)} deleted, `+
   `${num(r.held_rows)} held`)):["- none"]),
  ``,`Audit log is append-only and is never purged by retention.`,
  `Legal holds override every policy; scheduled purges still need a `+
  `different administrator's approval before anything is deleted.`,``]
  .join("\n");}
export const evidenceDigest=body=>
 createHash("sha256").update(body).digest("hex");
async function countTarget({one},target,team,cutoff){
 const sql=target.chat?
  `select count(*)::int n from turns t join people p on p.id=t.person
   where p.team=$1 and t.created<$2 and t.favorite=false`:
  `select count(*)::int n from ${target.table}
   where team=$1 and ${target.time}<$2 ${target.extra}`;
 const row=await one(sql,team,cutoff).catch(()=>null);
 return row?num(row.n):0;}
async function deleteTarget({one},target,team,cutoff,limit){
 const sql=target.chat?
  `delete from turns where id in (select t.id from turns t
    join people p on p.id=t.person where p.team=$1 and t.created<$2
    and t.favorite=false limit $3) returning id`:
  `delete from ${target.table} where id in
    (select id from ${target.table} where team=$1
     and ${target.time}<$2 ${target.extra} limit $3) returning id`;
 const row=await one(
  `with d as (${sql}) select count(*)::int n from d`,team,cutoff,limit);
 return row?num(row.n):0;}
async function classCounts(db,team,policy,holds){
 const cls=classByKey(policy.data_class);
 const cutoff=cutoffFor(policy.keep_days);
 let eligible=0;const tables={};
 for(const target of cls.targets){
  const n=await countTarget(db,target,team,cutoff);
  tables[target.table]=n;eligible+=n;}
 const held=holdCovers(holds,policy.data_class);
 return {data_class:policy.data_class,label:cls.label,
  keep_days:policy.keep_days,cutoff,eligible,
  held:held?eligible:0,deletable:held?0:eligible,
  hold:held,tables};}
async function retentionState(db,team){
 const [policies,holds,runs,evidence]=await Promise.all([
  db.rows(`select * from retention_policies where team=$1
   order by data_class`,team).catch(()=>[]),
  db.rows(`select * from legal_holds where team=$1
   order by id desc limit 100`,team).catch(()=>[]),
  db.rows(`select * from retention_runs where team=$1
   order by id desc limit 50`,team).catch(()=>[]),
  db.rows(`select id,title,digest,created_at from retention_evidence
   where team=$1 order by id desc limit 20`,team).catch(()=>[])]);
 const active=holds.filter(h=>h.status==="active");
 const classes=[];
 for(const cls of DATA_CLASSES){
  const policy=policies.find(p=>p.data_class===cls.key);
  const counts=policy&&policy.enabled?
   await classCounts(db,team,policy,active):null;
  classes.push({key:cls.key,label:cls.label,
   description:cls.description,default_days:cls.default_days,
   policy:policy?{id:Number(policy.id),keep_days:policy.keep_days,
    enabled:policy.enabled,schedule_enabled:policy.schedule_enabled,
    schedule_cadence_days:policy.schedule_cadence_days,
    next_run_at:policy.next_run_at,last_run_at:policy.last_run_at,
    notes:policy.notes}:null,
   hold:holdCovers(active,cls.key),
   eligible:counts?.eligible??null,held:counts?.held??null,
   deletable:counts?.deletable??null,cutoff:counts?.cutoff??null});}
 return {classes,protected:PROTECTED_CLASSES,
  holds:holds.map(h=>({id:Number(h.id),matter:h.matter,
   custodian:h.custodian,data_class:h.data_class,reason:h.reason,
   status:h.status,release_reason:h.release_reason,
   created_at:h.created_at,released_at:h.released_at})),
  runs:runs.map(r=>({id:Number(r.id),trigger:r.trigger,
   status:runState(r),detail:r.detail,
   eligible_rows:num(r.eligible_rows),deleted_rows:num(r.deleted_rows),
   held_rows:num(r.held_rows),expires_at:r.expires_at,
   executed_at:r.executed_at,created_at:r.created_at})),
  evidence:evidence.map(e=>({id:Number(e.id),title:e.title,
   digest:e.digest,created_at:e.created_at})),
  summary:{policies:policies.length,
   enabled:policies.filter(p=>p.enabled).length,
   scheduled:policies.filter(p=>p.enabled&&p.schedule_enabled).length,
   active_holds:active.length,
   eligible:classes.reduce((n,c)=>n+num(c.eligible),0),
   held:classes.reduce((n,c)=>n+num(c.held),0),
   deletable:classes.reduce((n,c)=>n+num(c.deletable),0),
   pending_runs:runs.filter(r=>runState(r)==="pending_approval").length,
   deleted_total:runs.reduce((n,r)=>n+num(r.deleted_rows),0)},
  admin:false};}
async function makeRun(db,team,{trigger,status,requestedBy}){
 const policies=await db.rows(
  `select * from retention_policies where team=$1 and enabled
   order by data_class`,team).catch(()=>[]);
 const holds=await db.rows(
  `select * from legal_holds where team=$1 and status='active'`,team)
  .catch(()=>[]);
 const detail={classes:[]};let eligible=0,held=0;
 for(const policy of policies){
  const counts=await classCounts(db,team,policy,holds);
  detail.classes.push(counts);eligible+=counts.eligible;
  held+=counts.held;}
 const row=await db.one(`insert into retention_runs
  (team,trigger,status,detail,eligible_rows,held_rows,requested_by)
  values($1,$2,$3,$4,$5,$6,$7) returning *`,
  team,trigger,status,JSON.stringify(detail),eligible,held,requestedBy);
 return row;}
export function installRetention(app,{one,rows,allow,check,event}){
 const db={one,rows},base="/api/operations/retention";
 app.get(base,allow("Operations"),async(req,res)=>{
  const s=await retentionState(db,req.user.team);
  s.admin=req.user.role==="admin";res.json(s);});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,team=req.user.team;
  const reply=async(extra={},status=200)=>{
   const s=await retentionState(db,team);
   s.admin=req.user.role==="admin";
   return res.status(status).json({...extra,...s});};
  const admin=()=>check(req.user.role==="admin",
   "Administrator required",403);
  if(action==="sample"){admin();
   const defaults={security_events:365,connector_events:180,
    log_anomaly_events:180,ai_guard_evaluations:365,
    monitoring_checks:90,model_usage:730};
   for(const [data_class,keep_days] of Object.entries(defaults))
    await one(`insert into retention_policies
     (team,data_class,keep_days,notes,created_by)
     values($1,$2,$3,'Sample policy (review before scheduling)',$4)
     on conflict(team,data_class) do nothing returning id`,
     team,data_class,keep_days,req.user.id).catch(()=>null);
   // Synthetic aged rows so dry-run/hold proof is visible; labelled.
   await one(`insert into security_events
    (team,source,fingerprint,occurred_at,severity,category,summary,
     message,created_at)
    values($1,'retention-sample','retention-sample-old',
     now()-interval '400 days','info','retention',
     'Synthetic aged event (retention sample)','sample',
     now()-interval '400 days')
    on conflict do nothing returning id`,team).catch(()=>null);
   await one(`insert into connector_events
    (team,instance_id,external_id,severity,title,summary,occurred_at)
    select $1,id,'retention-sample-old','info',
     'Synthetic aged connector event','retention sample',
     now()-interval '200 days' from connector_instances
     where team=$1 order by id limit 1
    on conflict do nothing returning id`,team).catch(()=>null);
   const run=await makeRun(db,team,
    {trigger:"sample",status:"dry_run",requestedBy:req.user.id});
   await event(req,"Governance",
    "Retention sample policies registered and dry-run counted "+
    `${many(num(run.eligible_rows), "eligible row(s)")}; nothing deleted`);
   return reply({sample:true,run_id:Number(run.id)},201);}
  if(action==="save_policy"){admin();
   const v=validatePolicy(req.body||{});
   const row=await one(`insert into retention_policies
    (team,data_class,keep_days,enabled,schedule_enabled,
     schedule_cadence_days,next_run_at,notes,created_by)
    values($1,$2,$3,$4,$5,$6,
     case when $5 then now()+make_interval(days=>$6) end,$7,$8)
    on conflict(team,data_class) do update set
     keep_days=excluded.keep_days,enabled=excluded.enabled,
     schedule_enabled=excluded.schedule_enabled,
     schedule_cadence_days=excluded.schedule_cadence_days,
     next_run_at=case when excluded.schedule_enabled
      then now()+make_interval(days=>excluded.schedule_cadence_days)
      else null end,
     notes=excluded.notes,updated_at=now() returning *`,
    team,v.data_class,v.keep_days,v.enabled,v.schedule_enabled,
    v.schedule_cadence_days,v.notes,req.user.id);
   await event(req,"Governance",
    `Retention policy ${v.data_class}: keep ${v.keep_days} days`+
    `${v.enabled?"":" (disabled)"}`+
    `${v.schedule_enabled?
      `, scheduled every ${v.schedule_cadence_days} days `+
      "(approval still required)":""}`);
   return reply({policy_id:Number(row.id)},201);}
  if(action==="place_hold"){admin();
   const v=validateHold(req.body||{});
   const row=await one(`insert into legal_holds
    (team,matter,custodian,data_class,reason,placed_by)
    values($1,$2,$3,$4,$5,$6) returning *`,
    team,v.matter,v.custodian,v.data_class,v.reason,req.user.id);
   await event(req,"Governance",
    `Legal hold placed: "${v.matter}" on ${v.data_class} — ${v.reason}`);
   return reply({hold_id:Number(row.id)},201);}
  if(action==="release_hold"){admin();
   const hold=await one(`select * from legal_holds
    where team=$1 and id=$2`,team,Number(req.body?.hold_id)||0)
    .catch(()=>null);
   check(hold,"Legal hold not found",404);
   check(hold.status==="active","Legal hold is not active",409);
   check(Number(hold.placed_by)!==Number(req.user.id),
    "A legal hold must be released by a different administrator",403);
   const reason=str(req.body?.reason,500);
   if(reason.length<4)bad("Release reason is required");
   await one(`update legal_holds set status='released',
    released_by=$1,release_reason=$2,released_at=now(),updated_at=now()
    where id=$3 returning id`,req.user.id,reason,hold.id);
   await event(req,"Governance",
    `Legal hold released: "${hold.matter}" (${hold.data_class}) — ${reason}`);
   return reply({hold_id:Number(hold.id),status:"released"});}
  if(action==="dry_run"){admin();
   const run=await makeRun(db,team,
    {trigger:"manual",status:"dry_run",requestedBy:req.user.id});
   await event(req,"Governance",
    `Retention dry-run #${run.id}: ${num(run.eligible_rows)} eligible, `+
    `${num(run.held_rows)} held; nothing deleted`);
   return reply({run_id:Number(run.id),
    eligible_rows:num(run.eligible_rows),
    held_rows:num(run.held_rows)},201);}
  if(action==="request_purge"){admin();
   const run=await makeRun(db,team,
    {trigger:"manual",status:"dry_run",requestedBy:req.user.id});
   check(num(run.eligible_rows)>num(run.held_rows),
    "Nothing deletable: every eligible row is under legal hold "+
    "or no rows are past their keep-days window",409);
   await one(`update retention_runs set status='pending_approval',
    updated_at=now() where id=$1 returning id`,run.id);
   await event(req,"Governance",
    `Retention purge requested (run #${run.id}): `+
    `${many(num(run.eligible_rows)-num(run.held_rows), "deletable row(s)")}, `+
    `${num(run.held_rows)} held; a different administrator must approve`);
   return reply({run_id:Number(run.id)},201);}
  if(action==="decide_purge"){admin();
   const run=await one(`select * from retention_runs
    where team=$1 and id=$2`,team,Number(req.body?.run_id)||0)
    .catch(()=>null);
   check(run,"Purge run not found",404);
   check(runState(run)==="pending_approval",
    `Purge run is ${runState(run)}, not pending approval`,409);
   check(Number(run.requested_by)!==Number(req.user.id),
    "A purge must be approved by a different administrator",403);
   const approve=req.body?.approve===true;
   await one(`update retention_runs set status=$1,approved_by=$2,
    decided_at=now(),updated_at=now() where id=$3 returning id`,
    approve?"approved":"rejected",req.user.id,run.id);
   await event(req,"Governance",
    `Retention purge run #${run.id} ${approve?"approved":"rejected"}`);
   return reply({run_id:Number(run.id),
    status:approve?"approved":"rejected"});}
  if(action==="execute_purge"){admin();
   const run=await one(`select * from retention_runs
    where team=$1 and id=$2`,team,Number(req.body?.run_id)||0)
    .catch(()=>null);
   check(run,"Purge run not found",404);
   check(runState(run)==="approved",
    `Purge run is ${runState(run)}; only an approved, unexpired run `+
    "can execute",409);
   // Re-check holds at execution time: a hold placed after approval
   // still wins. Cutoffs come from the approved dry-run detail.
   const holds=await rows(`select * from legal_holds
    where team=$1 and status='active'`,team).catch(()=>[]);
   let deleted=0,heldNow=0;const perClass={};
   for(const entry of run.detail?.classes||[]){
    const cls=classByKey(entry.data_class);if(!cls)continue;
    if(holdCovers(holds,entry.data_class)){
     heldNow+=num(entry.eligible);
     perClass[entry.data_class]={deleted:0,held:num(entry.eligible)};
     continue;}
    let classDeleted=0;
    for(const target of cls.targets){
     let batch;
     do{batch=await deleteTarget(db,target,team,entry.cutoff,5000);
      classDeleted+=batch;}while(batch>=5000);}
    deleted+=classDeleted;
    perClass[entry.data_class]={deleted:classDeleted,held:0};}
   const status=deleted===0&&heldNow>0?"blocked_hold":"executed";
   await one(`update retention_runs set status=$1,deleted_rows=$2,
    held_rows=$3,detail=$4,executed_at=now(),updated_at=now()
    where id=$5 returning id`,status,deleted,heldNow,
    JSON.stringify({...run.detail,executed:perClass}),run.id);
   await event(req,"Governance",
    `Retention purge run #${run.id} ${status}: ${many(deleted, "row(s)")} `+
    `deleted, ${heldNow} held by legal hold`);
   return reply({run_id:Number(run.id),status,
    deleted_rows:deleted,held_rows:heldNow});}
  if(action==="export_evidence"){admin();
   const [policies,holds,runs]=await Promise.all([
    rows(`select * from retention_policies where team=$1
     order by data_class`,team).catch(()=>[]),
    rows(`select * from legal_holds where team=$1
     order by id desc limit 100`,team).catch(()=>[]),
    rows(`select * from retention_runs where team=$1
     order by id desc limit 50`,team).catch(()=>[])]);
   const title=`Retention & legal hold evidence — ${team}`;
   const body=evidenceMarkdown({team,policies,holds,runs,
    generated:new Date().toISOString()});
   const digest=evidenceDigest(body);
   const row=await one(`insert into retention_evidence
    (team,title,body,digest,created_by) values($1,$2,$3,$4,$5)
    returning *`,team,title,body,digest,req.user.id);
   await event(req,"Governance",
    `Retention evidence exported (#${row.id}, sha256 ${digest.slice(0,12)}…)`);
   return reply({evidence_export:{id:Number(row.id),title,body,digest}},201);}
  bad("Unknown action");});
 // Scheduled policies create a pending-approval run only; deletion
 // still needs a different administrator. Atomic claim via next_run_at.
 const timer=setInterval(async()=>{
  try{
   const due=await rows(`update retention_policies
     set next_run_at=now()+make_interval(days=>schedule_cadence_days),
         last_run_at=now(),updated_at=now()
     where id in (select id from retention_policies
       where enabled and schedule_enabled and next_run_at<=now()
       order by next_run_at limit 20 for update skip locked)
     returning *`).catch(()=>[]);
   const teams=[...new Set(due.map(p=>p.team))];
   for(const team of teams)
    await makeRun(db,team,{trigger:"schedule",
     status:"pending_approval",
     requestedBy:due.find(p=>p.team===team)?.created_by||null})
     .catch(()=>null);
  }catch{}
 },60000);
 timer.unref?.();
 return {makeRun};}
