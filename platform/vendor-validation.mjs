// Live vendor validation pack (Connect -> Vendor validation).
// Read-only identity/health probes for Slack, Jira, ServiceNow, Splunk
// and cloud/network/security vendors. Credentials are referenced by
// server environment variable name only (credential_ref); the value is
// read at probe time, sent only to the declared vendor endpoint, and
// never stored, logged or returned. Proof labels are honest:
// live-verified requires a 2xx response whose shape matches the vendor
// probe; anything else is live-reachable, auth-failed, failed, expired
// or simulated. Simulated evidence never counts as live proof, and no
// vendor is claimed live without a real endpoint answering.
import { many } from "./text.mjs";
import {createHash} from "node:crypto";
import https from "node:https";
import http from "node:http";
import {lookup} from "node:dns/promises";
import {isIP} from "node:net";
import {isPrivateIp} from "./pentest.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
export const VENDOR_PROBES={
 slack:{label:"Slack",category:"application",auth_type:"bearer",
  default_endpoint:"https://slack.com/api",probe_path:"/auth.test",
  method:"POST",expect_keys:["ok","team"],scope_hint:"workspace",
  description:"auth.test identity probe with a bot/user token ref."},
 jira:{label:"Jira Cloud",category:"application",auth_type:"basic",
  default_endpoint:"https://your-site.atlassian.net",probe_path:"/rest/api/3/myself",
  method:"GET",expect_keys:["accountId"],scope_hint:"site",
  description:"myself identity probe; credential ref holds email:api_token."},
 servicenow:{label:"ServiceNow",category:"application",auth_type:"basic",
  default_endpoint:"https://your-instance.service-now.com",
  probe_path:"/api/now/table/sys_user?sysparm_limit=1&sysparm_fields=user_name",
  method:"GET",expect_keys:["result"],scope_hint:"instance",
  description:"Bounded sys_user read; credential ref holds user:password."},
 splunk:{label:"Splunk",category:"security",auth_type:"bearer",
  default_endpoint:"https://your-splunk.example.com:8089",
  probe_path:"/services/server/info?output_mode=json",
  method:"GET",expect_keys:["entry"],scope_hint:"deployment",
  description:"Server info read with a Splunk auth token ref."},
 "aws-cloud":{label:"AWS (cloud)",category:"cloud",auth_type:"api_key_header",
  default_endpoint:"https://sts.amazonaws.com",probe_path:"/?Action=GetCallerIdentity&Version=2011-06-15",
  method:"GET",expect_keys:["GetCallerIdentity"],scope_hint:"account",
  description:"STS caller identity shape check; signed requests stay with the cloud connector."},
 "azure-cloud":{label:"Azure (cloud)",category:"cloud",auth_type:"bearer",
  default_endpoint:"https://management.azure.com",
  probe_path:"/subscriptions?api-version=2022-12-01",
  method:"GET",expect_keys:["value"],scope_hint:"subscription",
  description:"Subscription list read with an Entra access token ref."},
 "gcp-cloud":{label:"Google Cloud",category:"cloud",auth_type:"bearer",
  default_endpoint:"https://cloudresourcemanager.googleapis.com",
  probe_path:"/v1/projects?pageSize=1",
  method:"GET",expect_keys:["projects"],scope_hint:"project",
  description:"Project list read with an OAuth access token ref."},
 fortinet:{label:"Fortinet FortiGate",category:"network",auth_type:"bearer",
  default_endpoint:"https://fortigate.example.com",
  probe_path:"/api/v2/monitor/system/status",
  method:"GET",expect_keys:["results"],scope_hint:"device",
  description:"System status monitor read with an API token ref."},
 "palo-alto":{label:"Palo Alto PAN-OS",category:"network",auth_type:"api_key_header",
  default_endpoint:"https://panorama.example.com",
  probe_path:"/api/?type=op&cmd=<show><system><info/></system></show>",
  method:"GET",expect_keys:["response"],scope_hint:"device",
  description:"System info op read; key sent as X-PAN-KEY header ref."},
 crowdstrike:{label:"CrowdStrike Falcon",category:"security",auth_type:"bearer",
  default_endpoint:"https://api.crowdstrike.com",
  probe_path:"/devices/queries/devices/v1?limit=1",
  method:"GET",expect_keys:["resources"],scope_hint:"tenant",
  description:"Device query read with an OAuth token ref."},
 defender:{label:"Microsoft Defender",category:"security",auth_type:"bearer",
  default_endpoint:"https://api.security.microsoft.com",
  probe_path:"/api/machines?$top=1",
  method:"GET",expect_keys:["value"],scope_hint:"tenant",
  description:"Machine list read with an Entra access token ref."},
 nessus:{label:"Tenable / Nessus",category:"security",auth_type:"api_key_header",
  default_endpoint:"https://cloud.tenable.com",probe_path:"/scans?limit=1",
  method:"GET",expect_keys:["scans"],scope_hint:"tenant",
  description:"Scan list read; ref holds accessKey=..;secretKey=.. header value."},
 "generic-https":{label:"Generic vendor HTTPS",category:"application",
  auth_type:"bearer",default_endpoint:"https://vendor.example.com",
  probe_path:"/health",method:"GET",expect_keys:[],
  scope_hint:"tenant",
  description:"Any vendor identity/health endpoint; 2xx JSON shape recorded."}};
export const PROOF_LABELS=["unvalidated","live-verified","live-reachable",
 "auth-failed","failed","simulated","expired"];
const CREDENTIAL_KEYS=new Set(["password","api_key","apikey","access_token",
 "token","secret","secret_value","credential","credential_value",
 "private_key","authorization","bearer"]);
export function validateVendorTarget(input={}){
 for(const key of Object.keys(input||{})){
  const normalized=key.toLowerCase().replace(/[^a-z0-9_]/g,"_");
  if(CREDENTIAL_KEYS.has(normalized))
   bad(`Credential values are never accepted — set credential_ref to a server environment variable name instead of ${key}`);}
 const vendor_key=str(input.vendor_key,80).toLowerCase();
 const probe=VENDOR_PROBES[vendor_key];
 if(!probe)bad(`Unknown vendor_key; choose one of ${Object.keys(VENDOR_PROBES).join(", ")}`);
 const name=str(input.name,160);
 if(name.length<2)bad("name is required");
 const endpointRaw=str(input.endpoint,500)||probe.default_endpoint;
 let url;try{url=new URL(endpointRaw);}catch{bad("endpoint must be a valid URL");}
 if(url.username||url.password)bad("endpoint must be credential-free");
 const allowLocal=process.env.VENDOR_VALIDATION_ALLOW_LOCAL==="1";
 const host=url.hostname.toLowerCase();
 const local=host==="localhost"||host==="127.0.0.1"||host==="::1";
 if(url.protocol!=="https:"&&!(allowLocal&&local&&url.protocol==="http:"))
  bad("endpoint must be https (private endpoints belong behind the LAN relay)");
 if(!local&&(host.endsWith(".local")||host.endsWith(".internal")||
  (isIP(host.replace(/^\[|\]$/g,""))&&
   isPrivateIp(host.replace(/^\[|\]$/g,"")))))
  bad("endpoint must use a public hostname; private endpoints belong behind the LAN relay");
 if(local&&!allowLocal)
  bad("endpoint must use a public hostname; private endpoints belong behind the LAN relay");
 const credential_ref=str(input.credential_ref,128);
 if(credential_ref&&!/^[A-Z][A-Z0-9_]{2,127}$/.test(credential_ref))
  bad("credential_ref must name a server environment variable, e.g. SLACK_BOT_TOKEN");
 if(credential_ref&&!/^VENDOR_CREDENTIAL_[A-Z0-9_]+$/.test(credential_ref))
  bad("credential_ref must use the VENDOR_CREDENTIAL_ prefix, e.g. VENDOR_CREDENTIAL_SLACK");
 const auth_type=str(input.auth_type,30)||probe.auth_type;
 if(!["bearer","basic","api_key_header","none"].includes(auth_type))
  bad("auth_type must be bearer, basic, api_key_header or none");
 if(auth_type!=="none"&&!credential_ref)
  bad("credential_ref is required unless auth_type is none");
 const days=Number(input.revalidate_days??30);
 if(!Number.isFinite(days)||days<1||days>365)
  bad("revalidate_days must be between 1 and 365");
 return {vendor_key,category:probe.category,name,
  endpoint:url.toString().replace(/\/$/,""),credential_ref,auth_type,
  scope_ref:str(input.scope_ref,160),revalidate_days:Math.round(days),
  fixture:local};}
export function classifyProof({status,bodyText,expectKeys=[]}){
 if(status===401||status===403)return "auth-failed";
 if(status<200||status>=300)return "failed";
 if(!expectKeys.length)return "live-verified";
 let parsed=null;try{parsed=JSON.parse(bodyText);}catch{/* text shape */}
 const hay=parsed&&typeof parsed==="object"?Object.keys(parsed):[];
 const hit=expectKeys.some(k=>hay.includes(k)||
  String(bodyText||"").includes(k));
 return hit?"live-verified":"live-reachable";}
export function proofState(target,now=new Date()){
 if(!target||target.proof==="unvalidated")return "unvalidated";
 if(target.proof==="simulated")return "simulated";
 if(target.proof_expires_at&&new Date(target.proof_expires_at)<=now&&
  ["live-verified","live-reachable"].includes(target.proof))
  return "expired";
 return target.proof;}
export function redactEvidence(text,secret=""){
 let out=String(text||"").slice(0,4000);
 if(secret)out=out.split(secret).join("[redacted]");
 out=out.replace(/(authorization|api[_-]?key|access[_-]?token|password|secret)["'\s:=]+[^\s"',}]+/gi,
  "$1=[redacted]");
 out=out.replace(/\b(?:xox[baprs]-[A-Za-z0-9-]+|sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]+)\b/g,
  "[redacted]");
 return out;}
export function evidenceDigest(evidence){
 return createHash("sha256").update(JSON.stringify(evidence)).digest("hex");}
async function pinnedProbe(urlText,{method,headers,timeoutMs,allowLocal}){
 const url=new URL(urlText);
 const host=url.hostname.replace(/^\[|\]$/g,"");
 const records=isIP(host)?[{address:host}]:
  await lookup(host,{all:true,verbatim:true});
 if(!records.length)throw Error("DNS lookup returned no addresses");
 for(const r of records)
  if(isPrivateIp(r.address)&&!(allowLocal&&
   ["127.0.0.1","::1"].includes(r.address)))
   throw Error(`Endpoint resolves to private/reserved ${r.address}; private endpoints belong behind the LAN relay`);
 const ip=records.find(r=>r.family===4)?.address||records[0].address;
 return await new Promise((resolve,reject)=>{
  const req=(url.protocol==="https:"?https:http).request({
   host:ip,port:url.port||(url.protocol==="https:"?443:80),
   path:url.pathname+url.search,method,
   headers:{...headers,host:url.host},timeout:timeoutMs,
   servername:url.protocol==="https:"&&!isIP(host)?host:undefined,
   rejectUnauthorized:true},resp=>{
   const chunks=[];let size=0;
   resp.on("data",c=>{size+=c.length;
    if(size>262144){req.destroy(Error("Vendor response exceeded 256 KB cap"));return;}
    chunks.push(c);});
   resp.on("end",()=>resolve({status:resp.statusCode,
    text:async()=>Buffer.concat(chunks).toString("utf8")}));
  });
  req.once("timeout",()=>req.destroy(Error("Vendor probe timed out")));
  req.once("error",reject);req.end();});}
export async function runVendorProbe(target,{fetchImpl=null,
 env=process.env,timeoutMs=8000}={}){
 const probe=VENDOR_PROBES[target.vendor_key];
 if(!probe)bad("Unknown vendor");
 const secret=target.credential_ref?env[target.credential_ref]:"";
 if(target.auth_type!=="none"&&!secret)
  return {proof:"failed",http_status:null,latency_ms:0,
   evidence:{reason:`credential_ref ${target.credential_ref} is not set in the server environment`,
    endpoint:target.endpoint,probe_path:probe.probe_path}};
 const headers={accept:"application/json","user-agent":"Virgo-VendorValidation/1.0"};
 if(target.auth_type==="bearer")headers.authorization=`Bearer ${secret}`;
 else if(target.auth_type==="basic")
  headers.authorization="Basic "+Buffer.from(secret).toString("base64");
 else if(target.auth_type==="api_key_header"){
  if(target.vendor_key==="nessus")headers["x-apikeys"]=secret;
  else if(target.vendor_key==="palo-alto")headers["x-pan-key"]=secret;
  else headers["x-api-key"]=secret;}
 const url=target.endpoint+probe.probe_path;
 const started=Date.now();
 let response,bodyText="";
 try{
  response=fetchImpl?await fetchImpl(url,{method:probe.method,headers,
   redirect:"manual",signal:AbortSignal.timeout(timeoutMs)}):
   await pinnedProbe(url,{method:probe.method,headers,timeoutMs,
    allowLocal:env.VENDOR_VALIDATION_ALLOW_LOCAL==="1"});
  bodyText=String(await response.text()).slice(0,262144);
 }catch(error){
  return {proof:"failed",http_status:null,
   latency_ms:Date.now()-started,
   evidence:{reason:redactEvidence(error?.message||"probe failed",secret),
    endpoint:target.endpoint,probe_path:probe.probe_path}};}
 const latency=Date.now()-started;
 const proof=classifyProof({status:response.status,bodyText,
  expectKeys:probe.expect_keys});
 let keys=[];try{const parsed=JSON.parse(bodyText);
  if(parsed&&typeof parsed==="object")keys=Object.keys(parsed).slice(0,24);}
 catch{/* non-JSON */}
 return {proof,http_status:response.status,latency_ms:latency,
  evidence:{endpoint:target.endpoint,probe_path:probe.probe_path,
   method:probe.method,expect_keys:probe.expect_keys,
   response_keys:keys,
   excerpt:redactEvidence(bodyText.slice(0,600),secret),
   fixture:!!target.detail?.fixture}};}
function sampleTargets(){
 return [
  {vendor_key:"slack",name:"Slack workspace (sample)",
   endpoint:"https://slack.com/api",credential_ref:"VENDOR_CREDENTIAL_SLACK",
   scope_ref:"sample-workspace"},
  {vendor_key:"jira",name:"Jira site (sample)",
   endpoint:"https://your-site.atlassian.net",
   credential_ref:"VENDOR_CREDENTIAL_JIRA",scope_ref:"sample-site"},
  {vendor_key:"servicenow",name:"ServiceNow instance (sample)",
   endpoint:"https://your-instance.service-now.com",
   credential_ref:"VENDOR_CREDENTIAL_SERVICENOW",scope_ref:"sample-instance"},
  {vendor_key:"splunk",name:"Splunk deployment (sample)",
   endpoint:"https://your-splunk.example.com:8089",
   credential_ref:"VENDOR_CREDENTIAL_SPLUNK",scope_ref:"sample-deployment"},
  {vendor_key:"crowdstrike",name:"CrowdStrike tenant (sample)",
   endpoint:"https://api.crowdstrike.com",
   credential_ref:"VENDOR_CREDENTIAL_CROWDSTRIKE",scope_ref:"sample-tenant"}];}
async function vendorState({one,rows},team){
 const targets=await rows(`select * from vendor_validation_targets
  where team=$1 order by category,vendor_key,name`,team).catch(()=>[]);
 const runs=await rows(`select * from vendor_validation_runs
  where team=$1 order by checked_at desc limit 60`,team).catch(()=>[]);
 const events=await rows(`select * from vendor_validation_events
  where team=$1 order by id desc limit 40`,team).catch(()=>[]);
 const now=new Date();
 const out=targets.map(t=>{const state=proofState(t,now);
  return {id:Number(t.id),vendor_key:t.vendor_key,
   label:VENDOR_PROBES[t.vendor_key]?.label||t.vendor_key,
   category:t.category,name:t.name,endpoint:t.endpoint,
   credential_ref:t.credential_ref,
   credential_present:!!(t.credential_ref&&process.env[t.credential_ref]),
   auth_type:t.auth_type,scope_ref:t.scope_ref,proof:state,
   stored_proof:t.proof,last_status:t.last_status,
   last_latency_ms:t.last_latency_ms,last_checked_at:t.last_checked_at,
   proof_expires_at:t.proof_expires_at,
   revalidate_days:t.revalidate_days,
   due:state==="expired"||state==="unvalidated"||
    (t.proof_expires_at&&new Date(t.proof_expires_at)-now<7*864e5),
   fixture:!!t.detail?.fixture,updated_at:t.updated_at};});
 return {catalog:Object.entries(VENDOR_PROBES).map(([key,p])=>({key,...p})),
  targets:out,
  runs:runs.map(r=>({id:Number(r.id),target_id:Number(r.target_id),
   vendor_key:r.vendor_key,proof:r.proof,http_status:r.http_status,
   latency_ms:r.latency_ms,evidence:r.evidence,
   evidence_digest:r.evidence_digest,checked_at:r.checked_at,
   expires_at:r.expires_at})),
  events:events.map(e=>({id:Number(e.id),target_id:e.target_id?Number(e.target_id):null,
   action:e.action,actor:e.actor,detail:e.detail,created_at:e.created_at})),
  summary:{targets:out.length,
   live_verified:out.filter(t=>t.proof==="live-verified").length,
   live_reachable:out.filter(t=>t.proof==="live-reachable").length,
   auth_failed:out.filter(t=>t.proof==="auth-failed").length,
   failed:out.filter(t=>t.proof==="failed").length,
   simulated:out.filter(t=>t.proof==="simulated").length,
   expired:out.filter(t=>t.proof==="expired").length,
   due:out.filter(t=>t.due).length,
   categories:[...new Set(out.map(t=>t.category))].length},
  admin:false};}
export function installVendorValidation(app,{one,rows,allow,check,event}){
 const base="/api/operations/vendor-validation";
 app.get(base,allow("Operations"),async(req,res)=>{
  const s=await vendorState({one,rows},req.user.team);
  s.admin=req.user.role==="admin";res.json(s);});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,team=req.user.team;
  const reply=async(extra={},status=200)=>{
   const s=await vendorState({one,rows},team);
   s.admin=req.user.role==="admin";
   return res.status(status).json({...extra,...s});};
  const admin=()=>check(req.user.role==="admin","Administrator required",403);
  const log=async(target_id,act,detail={})=>one(
   `insert into vendor_validation_events(team,target_id,action,actor,detail)
    values($1,$2,$3,$4,$5) returning id`,team,target_id,act,
   req.user.email,JSON.stringify(detail)).catch(()=>null);
  const upsert=async(input)=>{
   const valid=validateVendorTarget(input);
   const row=await one(`insert into vendor_validation_targets
    (team,vendor_key,category,name,endpoint,credential_ref,auth_type,
     scope_ref,revalidate_days,detail,created_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    on conflict(team,name) do update set vendor_key=excluded.vendor_key,
     category=excluded.category,endpoint=excluded.endpoint,
     credential_ref=excluded.credential_ref,auth_type=excluded.auth_type,
     scope_ref=excluded.scope_ref,
     revalidate_days=excluded.revalidate_days,detail=excluded.detail,
     updated_at=now() returning *`,
    team,valid.vendor_key,valid.category,valid.name,valid.endpoint,
    valid.credential_ref,valid.auth_type,valid.scope_ref,
    valid.revalidate_days,JSON.stringify({fixture:valid.fixture}),
    req.user.id);
   return row;};
  const recordRun=async(target,result,simulated=false)=>{
   const expires=new Date(Date.now()+
    target.revalidate_days*864e5).toISOString();
   const evidence={...result.evidence,simulated,
    credential_ref:target.credential_ref||null,
    checked_by:req.user.email};
   const digest=evidenceDigest(evidence);
   const run=await one(`insert into vendor_validation_runs
    (team,target_id,vendor_key,proof,http_status,latency_ms,evidence,
     evidence_digest,checked_by,expires_at)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
    team,target.id,target.vendor_key,result.proof,result.http_status,
    result.latency_ms,JSON.stringify(evidence),digest,req.user.id,
    simulated?null:expires);
   await one(`update vendor_validation_targets set proof=$3,
    last_status=$4,last_latency_ms=$5,last_checked_at=now(),
    proof_expires_at=$6,updated_at=now()
    where team=$1 and id=$2 returning id`,
    team,target.id,result.proof,result.http_status,result.latency_ms,
    simulated?null:expires);
   await log(target.id,simulated?"simulated":"validated",
    {vendor_key:target.vendor_key,proof:result.proof,
     http_status:result.http_status,evidence_digest:digest});
   return run;};
  if(action==="sample"){admin();
   const created=[];
   for(const sample of sampleTargets()){
    const row=await upsert(sample);
    await recordRun(row,{proof:"simulated",http_status:200,latency_ms:42,
     evidence:{endpoint:row.endpoint,
      probe_path:VENDOR_PROBES[row.vendor_key].probe_path,
      note:"Simulated sample evidence — no vendor endpoint was contacted."}},true);
    created.push(Number(row.id));}
   await event(req,"Connect",
    "Vendor validation sample targets created (simulated proof only)");
   return reply({sample:true,target_ids:created},201);}
  if(action==="create_target"){admin();
   const row=await upsert(req.body||{});
   await log(row.id,"target_saved",{vendor_key:row.vendor_key,
    credential_ref:row.credential_ref});
   await event(req,"Connect",
    `Vendor validation target "${row.name}" saved (${row.vendor_key}, credential ref only)`);
   return reply({target_id:Number(row.id)},201);}
  if(action==="validate"||action==="simulate"){admin();
   const target=await one(`select * from vendor_validation_targets
    where team=$1 and id=$2`,team,Number(req.body?.target_id)||0);
   check(target,"Validation target not found",404);
   const result=action==="simulate"
    ?{proof:"simulated",http_status:200,latency_ms:42,
      evidence:{endpoint:target.endpoint,
       probe_path:VENDOR_PROBES[target.vendor_key].probe_path,
       note:"Simulated evidence — no vendor endpoint was contacted."}}
    :await runVendorProbe(target);
   const run=await recordRun(target,result,action==="simulate");
   await event(req,"Connect",
    `Vendor validation ${target.vendor_key} "${target.name}": ${result.proof}`);
   return reply({run_id:Number(run.id),proof:result.proof,
    http_status:result.http_status});}
  if(action==="revalidate_due"){admin();
   const targets=await rows(`select * from vendor_validation_targets
    where team=$1 and proof<>'simulated' order by id`,team);
   const due=targets.filter(t=>proofState(t)==="expired"||
    t.proof==="unvalidated"||["failed","auth-failed"].includes(t.proof));
   const results=[];
   for(const target of due.slice(0,20)){
    const result=await runVendorProbe(target);
    await recordRun(target,result,false);
    results.push({target_id:Number(target.id),proof:result.proof});}
   await event(req,"Connect",
    `Vendor validation revalidated ${many(results.length, "due target(s)")}`);
   return reply({revalidated:results});}
  if(action==="delete_target"){admin();
   const target=await one(`select * from vendor_validation_targets
    where team=$1 and id=$2`,team,Number(req.body?.target_id)||0);
   check(target,"Validation target not found",404);
   await one(`delete from vendor_validation_targets
    where team=$1 and id=$2 returning id`,team,target.id);
   await log(null,"target_deleted",{name:target.name,
    vendor_key:target.vendor_key});
   return reply({deleted:Number(target.id)});}
  if(action==="export_evidence"){
   const s=await vendorState({one,rows},team);
   const lines=["# Vendor validation evidence","",
    `Exported ${new Date().toISOString()} by ${req.user.email}`,"",
    "Proof labels: live-verified = vendor endpoint answered 2xx with the expected shape; simulated = no endpoint contacted.",""];
   for(const t of s.targets)
    lines.push(`- ${t.label} "${t.name}" — ${t.proof}`+
     ` (endpoint ${t.endpoint}, credential_ref ${t.credential_ref||"none"},`+
     ` checked ${t.last_checked_at||"never"}, expires ${t.proof_expires_at||"n/a"})`);
   lines.push("","## Runs","");
   for(const r of s.runs.slice(0,30))
    lines.push(`- ${r.checked_at} ${r.vendor_key} ${r.proof}`+
     ` http=${r.http_status??"n/a"} digest=${r.evidence_digest}`);
   const body=lines.join("\n");
   return reply({evidence_markdown:body,
    evidence_digest:evidenceDigest({body})});}
  bad("Unknown vendor validation action");});}
