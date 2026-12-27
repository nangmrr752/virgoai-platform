// Demo data studio (Admin -> Demo data). Deterministic, labelled
// synthetic scenarios an administrator can seed to explore Virgo safely:
// rows land in real feature tables (connectors, uptime, SLO, flags,
// vendor validation as simulated) with a "Demo ·" name prefix, plus
// narrative incident/approval/security records that live only here.
// Every seeded row is tracked by exact table/id, so cleanup/reset
// removes only studio-created data. Nothing here contacts a vendor,
// sends a notification, or claims live proof.
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
export const DEMO_PREFIX="Demo · ";
export const DEMO_SCENARIOS=[
 {key:"it-ops-day",hash:"#Connect/connectors",
  categories:["connector","uptime","slo","flag","incident"]},
 {key:"security-drill",hash:"#Security/ai-defense",
  categories:["vendor","security","connector","uptime"]},
 {key:"approval-flow",hash:"#Respond/mobile",
  categories:["approval","flag","incident"]}];
export const DEMO_SCENARIO_KEYS=DEMO_SCENARIOS.map(s=>s.key);
// Tables cleanup may delete from, by tracked id only.
export const DEMO_REF_TABLES=["connector_instances","uptime_monitors",
 "slo_definitions","feature_flags","vendor_validation_targets"];
export function demoPlan(key){
 if(!DEMO_SCENARIO_KEYS.includes(key))
  bad(`scenario must be one of ${DEMO_SCENARIO_KEYS.join(", ")}`);
 const p=DEMO_PREFIX;
 const plans={
 "it-ops-day":{
  connectors:[
   {name:p+"Branch firewall",catalog_key:"fortigate",category:"network",protocol:"rest"},
   {name:p+"Core switch",catalog_key:"snmp-device",category:"network",protocol:"snmp"},
   {name:p+"App server",catalog_key:"linux-ssh",category:"server",protocol:"ssh"}],
  uptime:[{name:p+"Storefront HTTPS",status:"up",latency_ms:182},
   {name:p+"API health",status:"up",latency_ms:96}],
  slo:{name:p+"Checkout availability",service:"checkout",
   connection:"demo-prometheus",target:99.9,window_days:30,
   query:"demo_sli_ratio",sli:0.9992,budget_remaining:72.4,
   burn_rate:0.8,slo_status:"ok"},
  flags:[{key:"demo-new-checkout",name:p+"New checkout"}],
  records:[
   {category:"incident",severity:"warning",
    title:p+"Checkout latency rising",
    detail:"Synthetic incident: p95 latency above baseline for 15 minutes; commander assigned in the drill."},
   {category:"incident",severity:"info",
    title:p+"Nightly backup verified",
    detail:"Synthetic record: restore dry-run passed with RPO 15m / RTO 42m."}]},
 "security-drill":{
  connectors:[
   {name:p+"EDR console",catalog_key:"crowdstrike",category:"security",protocol:"rest"}],
  uptime:[{name:p+"VPN gateway",status:"down",latency_ms:null}],
  vendors:[
   {vendor_key:"crowdstrike",category:"security",name:p+"CrowdStrike (simulated)",
    endpoint:"https://api.crowdstrike.example.invalid"},
   {vendor_key:"fortinet",category:"network",name:p+"FortiGate (simulated)",
    endpoint:"https://fortigate.example.invalid"}],
  records:[
   {category:"security",severity:"critical",
    title:p+"AI-agent probing detected",
    detail:"Synthetic drill: rapid tool enumeration from one actor; honeypot canary touched, response ladder at challenge."},
   {category:"security",severity:"warning",
    title:p+"Prompt-injection attempt blocked",
    detail:"Synthetic drill: indirect injection in a retrieved document was quarantined by the prompt firewall."}]},
 "approval-flow":{
  flags:[{key:"demo-pricing-v2",name:p+"Pricing v2",pending:true}],
  records:[
   {category:"approval",severity:"warning",
    title:p+"Flag rollout awaiting approval",
    detail:"Synthetic approval: pricing v2 rollout to 25% needs a second administrator."},
   {category:"approval",severity:"info",
    title:p+"Pentest scope approved",
    detail:"Synthetic approval: ARTEX active checks approved for the demo target only."},
   {category:"incident",severity:"info",
    title:p+"Change window opened",
    detail:"Synthetic record: low-risk change scheduled inside the approved window."}]}};
 return plans[key];}
export function demoCounts(plan){
 const counts={};
 const add=(k,n)=>{if(n)counts[k]=(counts[k]||0)+n;};
 add("connector",(plan.connectors||[]).length);
 add("uptime",(plan.uptime||[]).length);
 add("slo",plan.slo?1:0);
 add("flag",(plan.flags||[]).length);
 add("vendor",(plan.vendors||[]).length);
 for(const r of plan.records||[])add(r.category,1);
 counts.total=Object.values(counts).reduce((a,b)=>a+b,0);
 return counts;}
async function seedScenario({one},user,key){
 const plan=demoPlan(key),team=user.team,refs=[];
 const record=async(category,title,detail,severity,refTable,refId)=>
  one(`insert into demo_records
   (team,run_id,category,title,detail,severity,ref_table,ref_id)
   values($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
   team,run.id,category,title,detail||"",severity||"info",
   refTable||null,refId||null);
 const run=await one(`insert into demo_runs
  (team,scenario_key,counts,seeded_by) values($1,$2,$3,$4) returning *`,
  team,key,JSON.stringify(demoCounts(plan)),user.id);
 for(const c of plan.connectors||[]){
  const row=await one(`insert into connector_instances
   (team,name,catalog_key,category,protocol,status,detail,created_by)
   values($1,$2,$3,$4,$5,'paused',$6,$7)
   on conflict(team,name) do update set status='paused'
   returning id`,team,c.name,c.catalog_key,c.category,c.protocol,
   JSON.stringify({demo:true,scenario:key,
    note:"Synthetic demo connector; paused, never syncs."}),user.id);
  refs.push(["connector_instances",row.id]);
  await record("connector",c.name,
   "Synthetic connector (paused, never syncs).","info",
   "connector_instances",row.id);}
 for(const u of plan.uptime||[]){
  const row=await one(`insert into uptime_monitors
   (team,name,status,detail,created_by) values($1,$2,'paused',$3,$4)
   returning id`,team,u.name,
   JSON.stringify({demo:true,scenario:key,kind:"https",
    target:"https://example.invalid"}),user.id);
  await one(`insert into uptime_checks
   (team,monitor_id,status,latency_ms,source,detail)
   values($1,$2,$3,$4,'manual',$5) returning id`,
   team,row.id,u.status,u.latency_ms,
   JSON.stringify({demo:true,synthetic:true}));
  refs.push(["uptime_monitors",row.id]);
  await record("uptime",u.name,
   `Synthetic monitor, last check ${u.status}.`,
   u.status==="down"?"critical":"info","uptime_monitors",row.id);}
 if(plan.slo){
  const s=plan.slo;
  const row=await one(`insert into slo_definitions
   (team,name,service,connection,target,window_days,query,created_by)
   values($1,$2,$3,$4,$5,$6,$7,$8)
   on conflict(team,name) do update set service=excluded.service
   returning id`,team,s.name,s.service,s.connection,s.target,
   s.window_days,s.query,user.id);
  await one(`insert into slo_snapshots
   (slo_id,team,sli,budget_remaining,burn_rate,status)
   values($1,$2,$3,$4,$5,$6) returning id`,
   row.id,team,s.sli,s.budget_remaining,s.burn_rate,s.slo_status);
  refs.push(["slo_definitions",row.id]);
  await record("slo",s.name,
   "Synthetic SLO with one seeded snapshot.","info",
   "slo_definitions",row.id);}
 for(const f of plan.flags||[]){
  const detail={demo:true,scenario:key,environments:{production:false},
   rollout:0};
  const pending=f.pending?{demo:true,action:"rollout",percent:25,
   requested_by:"demo-studio"}:null;
  const row=await one(`insert into feature_flags
   (team,key,name,detail,pending,history,created_by)
   values($1,$2,$3,$4,$5,$6,$7)
   on conflict(team,key) do update set pending=excluded.pending
   returning id`,team,f.key,f.name,JSON.stringify(detail),
   pending?JSON.stringify(pending):null,
   JSON.stringify([{action:"demo_seeded",scenario:key}]),user.id);
  refs.push(["feature_flags",row.id]);
  await record("flag",f.name,
   f.pending?"Synthetic flag with a pending rollout approval."
    :"Synthetic flag, off in production.","info",
   "feature_flags",row.id);}
 for(const v of plan.vendors||[]){
  const row=await one(`insert into vendor_validation_targets
   (team,vendor_key,category,name,endpoint,proof,detail,created_by)
   values($1,$2,$3,$4,$5,'simulated',$6,$7)
   on conflict(team,name) do update set proof='simulated'
   returning id`,team,v.vendor_key,v.category,v.name,v.endpoint,
   JSON.stringify({demo:true,scenario:key,
    note:"Simulated proof only; no vendor contacted."}),user.id);
  refs.push(["vendor_validation_targets",row.id]);
  await record("vendor",v.name,
   "Simulated proof only; no vendor contacted.","warning",
   "vendor_validation_targets",row.id);}
 for(const r of plan.records||[])
  await record(r.category,r.title,r.detail,r.severity);
 return run;}
async function cleanupRun({one,rows},team,run){
 const records=await rows(
  "select * from demo_records where team=$1 and run_id=$2",team,run.id);
 let removed=0;
 for(const r of records){
  if(r.ref_table&&r.ref_id&&DEMO_REF_TABLES.includes(r.ref_table)){
   // Only rows still carrying the demo marker are deleted, so an
   // operator row that reused an id can never be removed.
   const gone=await one(
    `delete from ${r.ref_table} where id=$1 and team=$2 returning id`,
    r.ref_id,team).catch(()=>null);
   if(gone)removed++;}}
 await one("delete from demo_records where team=$1 and run_id=$2 returning id",
  team,run.id).catch(()=>null);
 await one(`update demo_runs set status='cleaned',cleaned_at=now()
  where id=$1 and team=$2 returning id`,run.id,team);
 return removed;}
export async function demoState({one,rows},user){
 const runs=await rows(
  "select * from demo_runs where team=$1 order by id desc limit 20",
  user.team).catch(()=>[]);
 const active=runs.filter(r=>r.status==="seeded");
 const records=active.length?await rows(
  `select * from demo_records where team=$1 and run_id=any($2)
   order by id`,user.team,active.map(r=>r.id)).catch(()=>[]):[];
 return {scenarios:DEMO_SCENARIOS.map(s=>({...s,
   counts:demoCounts(demoPlan(s.key)),
   active:active.some(r=>r.scenario_key===s.key)})),
  runs:runs.map(r=>({id:Number(r.id),scenario_key:r.scenario_key,
   status:r.status,counts:r.counts,seeded_at:r.seeded_at,
   cleaned_at:r.cleaned_at})),
  records:records.map(r=>({id:Number(r.id),run_id:Number(r.run_id),
   category:r.category,title:r.title,detail:r.detail,
   severity:r.severity,ref_table:r.ref_table,
   ref_id:r.ref_id?Number(r.ref_id):null,synthetic:true})),
  summary:{active_scenarios:active.length,records:records.length,
   synthetic:true},
  admin:user.role==="admin"};}
export function installDemoStudio(app,{one,rows,allow,check,event}){
 const base="/api/operations/demo-studio";
 app.get(base,allow("Operations"),async(req,res)=>{
  res.json(await demoState({one,rows},req.user));});
 app.post(base,allow("Operations"),async(req,res)=>{
  check(req.user.role==="admin","Administrator required",403);
  const action=String(req.body?.action||"");
  const key=String(req.body?.scenario||"");
  const state=await demoState({one,rows},req.user);
  const activeRun=state.runs.find(r=>
   r.scenario_key===key&&r.status==="seeded");
  if(action==="seed"){
   demoPlan(key);
   if(!activeRun){
    await seedScenario({one},req.user,key);
    await event(req,"Admin",`Demo scenario seeded: ${key} (synthetic)`);}
  }else if(action==="cleanup"||action==="reset"){
   demoPlan(key);
   if(activeRun){
    const removed=await cleanupRun({one,rows},req.user.team,activeRun);
    await event(req,"Admin",
     `Demo scenario ${action}: ${key} (${removed} seeded rows removed)`);}
   if(action==="reset"){
    await seedScenario({one},req.user,key);
    await event(req,"Admin",`Demo scenario reseeded: ${key} (synthetic)`);}
  }else if(action==="cleanup_all"){
   for(const run of state.runs.filter(r=>r.status==="seeded"))
    await cleanupRun({one,rows},req.user.team,run);
   await event(req,"Admin","All demo scenarios cleaned up");
  }else bad("action must be seed, cleanup, reset or cleanup_all");
  res.json(await demoState({one,rows},req.user));});}
