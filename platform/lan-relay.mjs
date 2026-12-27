// LAN connector relay agent: outbound-only relay for sites Virgo cannot
// reach directly. The agent polls Virgo over HTTPS, heartbeats, claims
// queued jobs and posts results. Jobs are fixed connector read profiles
// against operator-allowlisted CIDR/host/port targets only — arbitrary
// shell, argv, URLs and proxying are refused everywhere. Results are
// normalized into Connector Hub assets/events. See docs/lan-relay-agent.md.
import {createHash,randomBytes} from "node:crypto";
import {rateLimiter} from "./rate-limit.mjs";
import express from "express";
import {verifyDispatchProvenance} from "./executor-provenance.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const hash=v=>createHash("sha256").update(v).digest("hex");
export const RELAY_PROFILES={
 "snmp-system":{label:"SNMP system",default_port:161,
  description:"sysDescr, sysName, uptime and interface count (read-only)"},
 "snmp-interfaces":{label:"SNMP interfaces",default_port:161,
  description:"Interface table walk: name, status, speed (read-only)"},
 "https-health":{label:"HTTPS health",default_port:443,
  description:"TLS certificate and HTTP status of an internal service"},
 "tcp-service-banner":{label:"TCP service banner",default_port:22,
  description:"Connect and read the service banner only, send nothing"},
 "dns-records":{label:"DNS records",default_port:53,
  description:"Resolve A/AAAA/CNAME records via the site resolver"},
 "device-inventory":{label:"Device inventory",default_port:443,
  description:"Composite live read: SNMP system+interfaces, HTTPS health or TCP banner, plus DNS"}};
const FORBIDDEN=["command","shell","argv","script","url","proxy","exec","cmd",
 "community","password","passwd","secret","credential","credentials",
 "authorization","api_key"];
function refuseForbidden(input={}){
 for(const k of FORBIDDEN)
  if(input[k]!==undefined&&String(input[k]).trim()!=="")
   bad(`Relay jobs are fixed read profiles only; "${k}" is not accepted`);}
export function parseIpv4(v){
 const parts=String(v||"").trim().split(".");
 if(parts.length!==4)return null;
 const nums=parts.map(p=>/^\d{1,3}$/.test(p)?Number(p):NaN);
 if(nums.some(n=>!Number.isInteger(n)||n>255))return null;
 return nums.reduce((a,n)=>(a*256+n)>>>0,0);}
export function ipInCidr(ip,cidr){
 const base=parseIpv4(ip);if(base===null)return false;
 const [net,bitsRaw]=String(cidr||"").split("/");
 const network=parseIpv4(net),bits=Number(bitsRaw);
 if(network===null||!Number.isInteger(bits)||bits<0||bits>32)return false;
 if(bits===0)return true;
 const mask=(0xffffffff<<(32-bits))>>>0;
 return (base&mask)===(network&mask);}
export function validateCidr(cidr){
 const v=str(cidr,64);if(!v)return "";
 const [net,bitsRaw]=v.split("/");
 if(parseIpv4(net)===null||!/^\d{1,2}$/.test(bitsRaw||"")||
    Number(bitsRaw)>32)
  bad("CIDR must look like 192.168.10.0/24");
 return v;}
export function validateRelay(input={}){
 refuseForbidden(input);
 const name=str(input.name,120);if(!name)bad("Relay name is required");
 const days=Math.min(365,Math.max(1,Number(input.token_days)||90));
 return {name,site:str(input.site,160),token_days:days};}
export function validateTarget(input={}){
 refuseForbidden(input);
 const name=str(input.name,120);if(!name)bad("Target name is required");
 const host=str(input.host,255).toLowerCase();
 if(!host||/\s|:\/\/|@/.test(host))
  bad("Target host must be a hostname or IP address, without scheme or credentials");
 if(!/^[a-z0-9._-]+$/.test(host))bad("Target host has invalid characters");
 const cidr=validateCidr(input.cidr);
 if(cidr&&parseIpv4(host)!==null&&!ipInCidr(host,cidr))
  bad("Target IP is outside its allowed CIDR");
 const rawPorts=Array.isArray(input.ports)?input.ports:
  String(input.ports??"").split(/[,\s]+/).filter(Boolean);
 const ports=[...new Set(rawPorts.map(Number))];
 if(!ports.length||ports.length>20||
    ports.some(p=>!Number.isInteger(p)||p<1||p>65535))
  bad("Target ports must be 1–20 port numbers between 1 and 65535");
 const rawProfiles=Array.isArray(input.profiles)?input.profiles:
  String(input.profiles??"").split(/[,\s]+/).filter(Boolean);
 const profiles=[...new Set(rawProfiles.map(p=>str(p,60)))];
 if(!profiles.length||profiles.some(p=>!RELAY_PROFILES[p]))
  bad(`Target profiles must be chosen from: ${Object.keys(RELAY_PROFILES).join(", ")}`);
 return {name,host,cidr,ports,profiles,enabled:input.enabled!==false};}
export function validateJobRequest(input={},target){
 refuseForbidden(input);
 if(!target)bad("Relay target not found");
 if(target.enabled===false)bad("Relay target is disabled");
 const profile=str(input.profile,60);
 if(!RELAY_PROFILES[profile])
  bad(`Profile must be one of: ${Object.keys(RELAY_PROFILES).join(", ")}`);
 const allowed=Array.isArray(target.profiles)?target.profiles:
  JSON.parse(target.profiles||"[]");
 if(!allowed.includes(profile))
  bad(`Profile ${profile} is not allowlisted for target ${target.name}`);
 const ports=Array.isArray(target.ports)?target.ports:
  JSON.parse(target.ports||"[]");
 const port=input.port===undefined||input.port===""?
  RELAY_PROFILES[profile].default_port:Number(input.port);
 if(!ports.includes(port))
  bad(`Port ${port} is not allowlisted for target ${target.name}`);
 if(target.cidr&&parseIpv4(target.host)!==null&&
    !ipInCidr(target.host,target.cidr))
  bad("Target IP is outside its allowed CIDR");
 const ttl=Math.min(120,Math.max(5,Number(input.ttl_minutes)||15));
 return {profile,port,ttl_minutes:ttl,
  payload_hash:hash(`${target.host}|${profile}|${port}`)};}
const SECRET_RE=/(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|passwd|secret|bearer)\s*[:=]?\s*["']?[^\s"',;]{6,}|virgo_(?:relay|canary|pf|mcp|og|ff|sh)_[A-Za-z0-9_-]{8,}|[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
export function redactRelayText(v,max=500){
 return str(v,max).replace(SECRET_RE,"[redacted]");}
export function normalizeRelayResult(input={},job={}){
 refuseForbidden(input);
 // Proof label: only an explicit stub executor may claim "simulated";
 // a real executor result is a live read of the allowlisted target.
 const simulated=!!input.simulated;
 const proof=simulated?"simulated":
  (input.proof==="live-read"?"live-read":"relay-result");
 const executor=simulated?"stub":
  (input.executor==="real"?"real":"unknown");
 const assets=(Array.isArray(input.assets)?input.assets:[]).slice(0,100)
  .map((a,i)=>({external_id:str(a.external_id||`relay-asset-${i+1}`,200),
   name:redactRelayText(a.name||a.external_id||`asset-${i+1}`,240),
   kind:str(a.kind||"device",60)||"device",
   address:str(a.address,255),status:str(a.status||"unknown",60),
   detail:{relay:true,profile:job.profile||"",
    simulated,proof,executor,
    note:redactRelayText(a.note||a.detail?.note||"",300)}}));
 const severities=["critical","high","medium","low","info"];
 const events=(Array.isArray(input.events)?input.events:[]).slice(0,100)
  .map((e,i)=>({external_id:str(e.external_id||`relay-event-${i+1}`,200),
   severity:severities.includes(e.severity)?e.severity:"info",
   title:redactRelayText(e.title||"Relay event",240),
   summary:redactRelayText(e.summary||"",500),
   detail:{relay:true,profile:job.profile||"",
    simulated,proof,executor}}));
 return {assets,events,simulated,proof,executor,
  summary:redactRelayText(input.summary||"",500)};}
export function sampleRelayData(){
 return {relay:{name:"branch-relay-1",site:"Branch office LAN",token_days:90},
  target:{name:"core-switch",host:"192.168.10.2",cidr:"192.168.10.0/24",
   ports:[161,443],profiles:["snmp-system","snmp-interfaces","https-health"]},
  job:{profile:"snmp-system",port:161}};}
async function relayState({one,rows},team){
 const [relays,targets,jobs]=await Promise.all([
  rows("select * from lan_relays where team=$1 order by id desc limit 100",team).catch(()=>[]),
  rows("select * from lan_relay_targets where team=$1 order by id desc limit 200",team).catch(()=>[]),
  rows(`select j.*,t.name as target_name,t.host as target_host,r.name as relay_name
   from lan_relay_jobs j join lan_relay_targets t on t.id=j.target_id
   join lan_relays r on r.id=j.relay_id
   where j.team=$1 order by j.id desc limit 100`,team).catch(()=>[])]);
 const now=Date.now();
 return {profiles:Object.entries(RELAY_PROFILES).map(([id,p])=>({id,...p})),
  relays:relays.map(r=>({id:Number(r.id),name:r.name,site:r.site,
   status:r.status,killed:r.killed,
   token_configured:!!r.enrollment_token_hash,
   token_expires_at:r.token_expires_at,agent_version:r.agent_version,
   heartbeat_count:r.heartbeat_count,last_heartbeat_at:r.last_heartbeat_at,
   online:!!r.last_heartbeat_at&&now-new Date(r.last_heartbeat_at)<120000,
   connector_instance_id:r.connector_instance_id?
    Number(r.connector_instance_id):null,created_at:r.created_at})),
  targets:targets.map(t=>({id:Number(t.id),relay_id:Number(t.relay_id),
   name:t.name,host:t.host,cidr:t.cidr,ports:t.ports,profiles:t.profiles,
   enabled:t.enabled})),
  jobs:jobs.map(j=>({id:Number(j.id),relay_id:Number(j.relay_id),
   relay_name:j.relay_name,target_id:Number(j.target_id),
   target_name:j.target_name,target_host:j.target_host,profile:j.profile,
   port:j.port,status:j.status,assets_count:j.assets_count,
   events_count:j.events_count,error:j.error,expires_at:j.expires_at,
   claimed_at:j.claimed_at,completed_at:j.completed_at,
   created_at:j.created_at,...j.detail})),
  summary:{relays:relays.length,
   online:relays.filter(r=>r.last_heartbeat_at&&
    now-new Date(r.last_heartbeat_at)<120000&&!r.killed).length,
   killed:relays.filter(r=>r.killed).length,targets:targets.length,
   queued:jobs.filter(j=>j.status==="queued").length,
   completed:jobs.filter(j=>j.status==="completed").length,
   failed:jobs.filter(j=>j.status==="failed").length},admin:false};}
async function ensureConnectorInstance({one},relay){
 if(relay.connector_instance_id)return relay.connector_instance_id;
 const inst=await one(`insert into connector_instances
  (team,name,catalog_key,category,protocol,status,detail,last_status,created_by)
  values($1,$2,'lan-relay-agent','network','rest','active',$3,'ok',$4)
  on conflict(team,name) do update set last_status='ok',updated_at=now()
  returning id`,relay.team,`relay:${relay.name}`.slice(0,160),
  JSON.stringify({relay_id:Number(relay.id),site:relay.site,outbound_only:true}),
  relay.created_by||null);
 await one("update lan_relays set connector_instance_id=$1 where id=$2 returning id",
  inst.id,relay.id).catch(()=>null);
 return inst.id;}
async function storeResult({one},relay,job,result){
 const instanceId=await ensureConnectorInstance({one},relay);
 for(const a of result.assets)
  await one(`insert into connector_assets(team,instance_id,external_id,name,kind,address,status,detail)
   values($1,$2,$3,$4,$5,$6,$7,$8)
   on conflict(instance_id,external_id) do update set name=excluded.name,
    kind=excluded.kind,address=excluded.address,status=excluded.status,
    detail=excluded.detail,last_seen=now() returning id`,
   relay.team,instanceId,a.external_id,a.name,a.kind,a.address,a.status,
   JSON.stringify(a.detail));
 for(const e of result.events)
  await one(`insert into connector_events(team,instance_id,external_id,severity,title,summary,detail)
   values($1,$2,$3,$4,$5,$6,$7)
   on conflict(instance_id,external_id) do update set severity=excluded.severity,
    title=excluded.title,summary=excluded.summary,detail=excluded.detail,
    occurred_at=now() returning id`,
   relay.team,instanceId,e.external_id,e.severity,e.title,e.summary,
   JSON.stringify(e.detail));
 await one(`update connector_instances set last_status='ok',last_error=null,
  last_sync_at=now(),updated_at=now() where id=$1 returning id`,instanceId)
  .catch(()=>null);
 return {instance_id:Number(instanceId),assets:result.assets.length,
  events:result.events.length};}
function newToken(){return "virgo_relay_"+randomBytes(24).toString("base64url");}
export function installLanRelay(app,{one,rows,allow,check,event}){
 const base="/api/operations/lan-relay";
 app.get(base,allow("Operations"),async(req,res)=>{
  const s=await relayState({one,rows},req.user.team);
  s.admin=req.user.role==="admin";res.json(s);});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,team=req.user.team;
  const reply=async(extra={},status=200)=>{
   const s=await relayState({one,rows},team);s.admin=req.user.role==="admin";
   return res.status(status).json({...extra,...s});};
  const admin=()=>check(req.user.role==="admin","Administrator required",403);
  const getRelay=async id=>{
   const r=await one("select * from lan_relays where team=$1 and id=$2",
    team,Number(id)||0);check(r,"Relay not found",404);return r;};
  async function createRelay(input){
   const v=validateRelay(input),token=newToken();
   const row=await one(`insert into lan_relays
    (team,name,site,enrollment_token_hash,token_created_at,token_expires_at,created_by)
    values($1,$2,$3,$4,now(),now()+make_interval(days=>$5),$6)
    on conflict(team,name) do update set site=excluded.site,
     status='active',updated_at=now() returning *`,
    team,v.name,v.site,hash(token),v.token_days,req.user.id);
   const fresh=row.enrollment_token_hash===hash(token);
   await event(req,"Connect",
    `LAN relay "${v.name}" ${fresh?"enrolled":"already existed"}`);
   return {relay:row,token:fresh?token:null};}
  async function createTarget(relayId,input){
   const v=validateTarget(input);
   const row=await one(`insert into lan_relay_targets
    (team,relay_id,name,host,cidr,ports,profiles,enabled,created_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9)
    on conflict(relay_id,name) do update set host=excluded.host,
     cidr=excluded.cidr,ports=excluded.ports,profiles=excluded.profiles,
     enabled=excluded.enabled,updated_at=now() returning *`,
    team,relayId,v.name,v.host,v.cidr,JSON.stringify(v.ports),
    JSON.stringify(v.profiles),v.enabled,req.user.id);
   await event(req,"Connect",
    `LAN relay target "${v.name}" allowlisted (${v.host} ${v.cidr||""} ports ${v.ports.join(",")})`);
   return row;}
  async function createJob(relay,target,input){
   check(!relay.killed,"Relay kill switch is on",409);
   check(relay.status==="active","Relay is not active",409);
   const v=validateJobRequest(input,target);
   const nonce=randomBytes(18).toString("base64url");
   const row=await one(`insert into lan_relay_jobs
    (team,relay_id,target_id,profile,port,nonce,payload_hash,expires_at,created_by)
    values($1,$2,$3,$4,$5,$6,$7,now()+make_interval(mins=>$8),$9) returning *`,
    team,relay.id,target.id,v.profile,v.port,nonce,v.payload_hash,
    v.ttl_minutes,req.user.id);
   await event(req,"Connect",
    `LAN relay job #${row.id} queued: ${v.profile} → ${target.host}:${v.port}`);
   return row;}
  if(action==="sample"){admin();const s=sampleRelayData();
   const {relay,token}=await createRelay(s.relay);
   const target=await createTarget(relay.id,s.target);
   const job=await createJob(relay,target,s.job);
   return reply({relay_id:Number(relay.id),target_id:Number(target.id),
    job_id:Number(job.id),enrollment_token:token,
    endpoint:"POST /api/relay/heartbeat · /api/relay/jobs/claim · /api/relay/jobs/:id/result"},201);}
  if(action==="create_relay"){admin();
   const {relay,token}=await createRelay(req.body||{});
   return reply({relay_id:Number(relay.id),enrollment_token:token,
    endpoint:"POST /api/relay/heartbeat"},201);}
  if(action==="create_target"){admin();
   const relay=await getRelay(req.body?.relay_id);
   const target=await createTarget(relay.id,req.body||{});
   return reply({target_id:Number(target.id)},201);}
  if(action==="create_job"){admin();refuseForbidden(req.body||{});
   const relay=await getRelay(req.body?.relay_id);
   const target=await one(
    "select * from lan_relay_targets where team=$1 and relay_id=$2 and id=$3",
    team,relay.id,Number(req.body?.target_id)||0);
   check(target,"Relay target not found",404);
   const job=await createJob(relay,target,req.body||{});
   return reply({job_id:Number(job.id)},201);}
  if(action==="rotate_token"){admin();
   const relay=await getRelay(req.body?.id);
   const days=Math.min(365,Math.max(1,Number(req.body?.token_days)||90));
   const token=newToken();
   await one(`update lan_relays set enrollment_token_hash=$1,
    token_created_at=now(),token_expires_at=now()+make_interval(days=>$2),
    updated_at=now() where id=$3 returning id`,hash(token),days,relay.id);
   await event(req,"Connect",`LAN relay "${relay.name}" enrollment token rotated`);
   return reply({enrollment_token:token});}
  if(action==="revoke_token"){admin();
   const relay=await getRelay(req.body?.id);
   await one(`update lan_relays set enrollment_token_hash=null,
    token_expires_at=null,updated_at=now() where id=$1 returning id`,relay.id);
   await event(req,"Connect",`LAN relay "${relay.name}" enrollment token revoked`);
   return reply({revoked:true});}
  if(action==="kill"||action==="resume"){admin();
   const relay=await getRelay(req.body?.id);
   const killed=action==="kill";
   await one("update lan_relays set killed=$1,updated_at=now() where id=$2 returning id",
    killed,relay.id);
   if(killed)await one(`update lan_relay_jobs set status='cancelled',
    error='Relay kill switch',updated_at=now()
    where relay_id=$1 and status in ('queued','claimed') returning id`,
    relay.id).catch(()=>null);
   await event(req,"Connect",
    `LAN relay "${relay.name}" kill switch ${killed?"ON — queued jobs cancelled":"released"}`);
   return reply({killed});}
  if(action==="cancel_job"){admin();
   const row=await one(`update lan_relay_jobs set status='cancelled',
    updated_at=now() where team=$1 and id=$2 and status in ('queued','claimed')
    returning id`,team,Number(req.body?.id)||0);
   check(row,"Job is not cancellable",409);
   await event(req,"Connect",`LAN relay job #${row.id} cancelled`);
   return reply({job_id:Number(row.id)});}
  if(action==="simulate"){admin();
   // Labelled simulation: heartbeat + claim + stub result for the oldest
   // queued job, proving the pipeline without a real LAN device.
   const relay=await getRelay(req.body?.id);
   check(!relay.killed,"Relay kill switch is on",409);
   await one(`update lan_relays set last_heartbeat_at=now(),
    heartbeat_count=heartbeat_count+1,agent_version='simulated-1.0',
    updated_at=now() where id=$1 returning id`,relay.id);
   const job=await one(`update lan_relay_jobs set status='claimed',
    claimed_at=now(),updated_at=now() where id=(
     select id from lan_relay_jobs where relay_id=$1 and status='queued'
      and expires_at>now() order by id limit 1) returning *`,relay.id)
    .catch(()=>null);
   if(!job)return reply({simulated:true,claimed:false});
   const target=await one("select * from lan_relay_targets where id=$1",
    job.target_id);
   const result=normalizeRelayResult({simulated:true,
    summary:`Simulated ${job.profile} read of ${target.host}`,
    assets:[{external_id:`${target.host}`,name:target.name,kind:"network-device",
     address:target.host,status:"up",
     note:"Simulated relay result — no real device was contacted"}],
    events:[{external_id:`relay-job-${job.id}`,severity:"info",
     title:`Relay ${job.profile} completed (simulated)`,
     summary:`${target.name} ${target.host}:${job.port} reported up`}]},job);
   const stored=await storeResult({one},relay,job,result);
   await one(`insert into lan_relay_receipts(team,relay_id,job_id,nonce)
    values($1,$2,$3,$4) on conflict(relay_id,nonce) do nothing returning id`,
    team,relay.id,job.id,job.nonce).catch(()=>null);
   await one(`update lan_relay_jobs set status='completed',
    assets_count=$1,events_count=$2,completed_at=now(),
    detail=$3,updated_at=now() where id=$4 returning id`,
    stored.assets,stored.events,
    JSON.stringify({simulated:true,proof:"simulated",executor:"stub",summary:result.summary}),job.id);
   await event(req,"Connect",
    `LAN relay "${relay.name}" simulated job #${job.id} completed`);
   return reply({simulated:true,claimed:true,job_id:Number(job.id),...stored});}
  bad("Unknown action");});}
export function installLanRelayAgent(app,{one,rows,event}){
 async function authRelay(req,res){
  const token=str(req.get("authorization"),300).replace(/^Bearer\s+/i,"");
  if(!token.startsWith("virgo_relay_")){
   res.status(401).json({error:"Invalid relay enrollment token"});return null;}
  const relay=await one(
   "select * from lan_relays where enrollment_token_hash=$1",hash(token))
   .catch(()=>null);
  if(!relay){res.status(401).json({error:"Invalid relay enrollment token"});
   return null;}
  if(relay.token_expires_at&&new Date(relay.token_expires_at)<=Date.now()){
   res.status(401).json({error:"Relay enrollment token expired"});return null;}
  if(relay.killed||relay.status!=="active"){
   res.status(403).json({error:"Relay is killed or not active"});return null;}
  return relay;}
 app.post("/api/relay/heartbeat",rateLimiter({limit:1200}),express.json({limit:"64kb"}),async(req,res)=>{
  const relay=await authRelay(req,res);if(!relay)return;
  await one(`update lan_relays set last_heartbeat_at=now(),
   heartbeat_count=heartbeat_count+1,agent_version=$1,updated_at=now()
   where id=$2 returning id`,str(req.body?.agent_version,60),relay.id);
  const queued=await one(`select count(*)::int as n from lan_relay_jobs
   where relay_id=$1 and status='queued' and expires_at>now()`,relay.id)
   .catch(()=>({n:0}));
  res.json({ok:true,relay:relay.name,queued_jobs:queued.n,
   server_time:new Date().toISOString()});});
 app.post("/api/relay/jobs/claim",rateLimiter({limit:1200}),express.json({limit:"64kb"}),async(req,res)=>{
  const relay=await authRelay(req,res);if(!relay)return;
  await one(`update lan_relays set last_heartbeat_at=now(),
   heartbeat_count=heartbeat_count+1,updated_at=now() where id=$1 returning id`,
   relay.id);
  await one(`update lan_relay_jobs set status='expired',updated_at=now()
   where relay_id=$1 and status='queued' and expires_at<=now() returning id`,
   relay.id).catch(()=>null);
  const prov=await verifyDispatchProvenance({one,rows},relay.team,"lan_relay",{via:"relay-claim"});
  if(!prov.allowed)return res.status(403).json({error:"Executor provenance blocked dispatch: "+prov.reason});
  const job=await one(`update lan_relay_jobs set status='claimed',
   claimed_at=now(),updated_at=now() where id=(
    select id from lan_relay_jobs where relay_id=$1 and status='queued'
     and expires_at>now() order by id limit 1
     for update skip locked) returning *`,relay.id).catch(()=>null);
  if(!job)return res.json({job:null});
  const target=await one("select * from lan_relay_targets where id=$1",
   job.target_id);
  res.json({job:{id:Number(job.id),profile:job.profile,port:job.port,
   nonce:job.nonce,payload_hash:job.payload_hash,
   expires_at:job.expires_at,
   target:{name:target.name,host:target.host,cidr:target.cidr}}});});
 app.post("/api/relay/jobs/:id/result",rateLimiter({limit:1200}),express.json({limit:"512kb"}),
  async(req,res)=>{
   const relay=await authRelay(req,res);if(!relay)return;
   try{refuseForbidden(req.body||{});}catch(e){
    return res.status(400).json({error:e.message});}
   const job=await one(
    "select * from lan_relay_jobs where relay_id=$1 and id=$2",
    relay.id,Number(req.params.id)||0).catch(()=>null);
   if(!job)return res.status(404).json({error:"Job not found"});
   if(job.status!=="claimed")
    return res.status(409).json({error:`Job is ${job.status}, not claimed`});
   if(new Date(job.expires_at)<=Date.now()){
    await one(`update lan_relay_jobs set status='expired',updated_at=now()
     where id=$1 returning id`,job.id).catch(()=>null);
    return res.status(409).json({error:"Job has expired"});}
   if(str(req.body?.nonce,200)!==job.nonce)
    return res.status(403).json({error:"Job nonce mismatch"});
   const receipt=await one(`insert into lan_relay_receipts
    (team,relay_id,job_id,nonce) values($1,$2,$3,$4)
    on conflict(relay_id,nonce) do nothing returning id`,
    relay.team,relay.id,job.id,job.nonce).catch(()=>null);
   if(!receipt)
    return res.status(409).json({error:"Result already received (replay refused)"});
   const failed=req.body?.status==="failed";
   const result=normalizeRelayResult(req.body||{},job);
   const stored=failed?{assets:0,events:0}:
    await storeResult({one},relay,job,result);
   await one(`update lan_relay_jobs set status=$1,assets_count=$2,
    events_count=$3,error=$4,detail=$5,completed_at=now(),updated_at=now()
    where id=$6 returning id`,failed?"failed":"completed",stored.assets,
    stored.events,redactRelayText(req.body?.error||"",300),
    JSON.stringify({simulated:result.simulated,proof:result.proof,executor:result.executor,summary:result.summary}),
    job.id);
   const fakeReq={user:{id:null,team:relay.team,role:"admin"}};
   await event(fakeReq,"Connect",
    `LAN relay "${relay.name}" job #${job.id} ${failed?"failed":"completed"} (${stored.assets} assets, ${stored.events} events)`)
    .catch(()=>{});
   res.json({ok:true,job_id:Number(job.id),
    status:failed?"failed":"completed",...stored});});}
