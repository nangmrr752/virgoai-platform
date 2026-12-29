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
//
// Connector health auto-revalidation (migration 0118) schedules those
// same probes per workspace policy: only targets that already name a
// credential ref are eligible, simulated targets are always skipped,
// retries back off with a capped attempt count, a per-target lease
// stops overlapping runs, and expiry/auth/repeated-failure alerts are
// deduped into security incidents. A scheduled probe proves the
// credential + endpoint for that fixed read at that moment only.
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
// Endpoint hosts bound to each vendor. A credential is only sent to a
// bound host automatically; self-hosted/generic endpoints are
// "custom" and need approval by a different administrator first
// (approval_status), so one admin cannot point a stored credential
// ref at an attacker host. Local fixtures bypass binding only when
// VENDOR_VALIDATION_ALLOW_LOCAL=1 (never in production).
export const VENDOR_HOST_RULES={
 slack:{hosts:["slack.com","api.slack.com"]},
 jira:{suffixes:[".atlassian.net"]},
 servicenow:{suffixes:[".service-now.com"]},
 splunk:{custom:true},
 "aws-cloud":{hosts:["sts.amazonaws.com"],
  suffixes:[".amazonaws.com"]},
 "azure-cloud":{hosts:["management.azure.com"]},
 "gcp-cloud":{hosts:["cloudresourcemanager.googleapis.com"],
  suffixes:[".googleapis.com"]},
 fortinet:{custom:true},
 "palo-alto":{custom:true},
 crowdstrike:{hosts:["api.crowdstrike.com"],
  suffixes:[".crowdstrike.com"]},
 defender:{hosts:["api.security.microsoft.com"]},
 nessus:{hosts:["cloud.tenable.com"]},
 "generic-https":{custom:true}};
export function vendorHostBinding(vendorKey,endpoint){
 let host="";try{host=new URL(endpoint).hostname.toLowerCase();}
 catch{return {bound:false,custom:true,host:""};}
 const rules=VENDOR_HOST_RULES[vendorKey]||{custom:true};
 const bound=!!(rules.hosts?.includes(host)||
  rules.suffixes?.some(suffix=>host.endsWith(suffix)&&
   host.length>suffix.length));
 return {bound,custom:!bound,host};}
export function vendorApprovalRequired(target){
 if(!target||target.auth_type==="none")return false;
 if(target.detail?.fixture)return false;
 return !vendorHostBinding(target.vendor_key,target.endpoint).bound;}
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
  fixture:local,
  host_binding:local?"fixture":
   vendorHostBinding(vendor_key,url.toString()).bound?"bound":"custom",
  approval_required:!local&&auth_type!=="none"&&
   !vendorHostBinding(vendor_key,url.toString()).bound};}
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
export const HEALTH_ALERT_KINDS=["expiring_soon","expired",
 "auth_failed","repeated_failure"];
export const DEFAULT_HEALTH_POLICY={enabled:false,interval_hours:24,
 due_window_days:7,max_attempts:3,backoff_minutes:15,batch_size:20};
const intIn=(v,lo,hi,label)=>{const n=Math.round(Number(v));
 if(!Number.isFinite(n)||n<lo||n>hi)bad(`${label} must be between ${lo} and ${hi}`);
 return n;};
export function validateHealthPolicy(input={}){
 for(const key of Object.keys(input||{})){
  const normalized=key.toLowerCase().replace(/[^a-z0-9_]/g,"_");
  if(CREDENTIAL_KEYS.has(normalized))
   bad("Credential values are never accepted — targets name a credential_ref env var only");}
 return {enabled:input.enabled===true||input.enabled==="true",
  interval_hours:intIn(input.interval_hours??24,1,720,"interval_hours"),
  due_window_days:intIn(input.due_window_days??7,1,30,"due_window_days"),
  max_attempts:intIn(input.max_attempts??3,1,5,"max_attempts"),
  backoff_minutes:intIn(input.backoff_minutes??15,1,1440,"backoff_minutes"),
  batch_size:intIn(input.batch_size??20,1,50,"batch_size")};}
export function validateTargetHealth(input={}){
 const raw=input.health_interval_hours;
 return {auto_revalidate:input.auto_revalidate!==false&&
   input.auto_revalidate!=="false",
  health_interval_hours:raw===null||raw===""||raw===undefined?null:
   intIn(raw,1,720,"health_interval_hours")};}
// Exponential retry backoff, capped at 24h: attempt 1 waits the base,
// attempt 2 twice the base, and so on.
export function healthBackoffMinutes(attempt,baseMinutes=15){
 const base=Math.min(1440,Math.max(1,Number(baseMinutes)||15));
 return Math.min(1440,base*2**Math.max(0,(Number(attempt)||1)-1));}
// Why a target is (not) auto-revalidated. Simulated proof and missing
// credential refs are hard exclusions, never labelled live.
export function healthEligibility(target){
 if(!target)return {eligible:false,skip_reason:"missing"};
 if(target.proof==="simulated")
  return {eligible:false,skip_reason:"simulated"};
 if(!target.credential_ref)
  return {eligible:false,skip_reason:"no_credential_ref"};
 if(target.auto_revalidate===false)
  return {eligible:false,skip_reason:"target_disabled"};
 if(vendorApprovalRequired(target)&&
  target.approval_status==="pending")
  return {eligible:false,skip_reason:"approval_pending"};
 return {eligible:true,skip_reason:null};}
export function healthIntervalHours(target,policy){
 return target?.health_interval_hours||policy?.interval_hours||24;}
// Next scheduled probe after a success: the interval, pulled earlier so
// proof is refreshed inside the due window before it expires (but never
// sooner than an hour, so a short revalidate window cannot busy-loop).
export function nextDueAfterSuccess(now,intervalHours,expiresAt,dueWindowDays){
 const t=now instanceof Date?now.getTime():Date.parse(now);
 let due=t+Math.max(1,intervalHours||24)*36e5;
 if(expiresAt){
  const early=Date.parse(expiresAt)-(dueWindowDays||7)*864e5;
  if(early>t+36e5&&early<due)due=early;}
 return new Date(due).toISOString();}
export function healthDue(target,policy,now=new Date()){
 if(!policy?.enabled)return {due:false,reason:"policy_disabled"};
 const gate=healthEligibility(target);
 if(!gate.eligible)return {due:false,reason:gate.skip_reason};
 const t=now instanceof Date?now.getTime():Date.parse(now);
 if(target.next_due_at&&Date.parse(target.next_due_at)>t)
  return {due:false,reason:Number(target.attempt_count)>0?"retry_wait":"scheduled",
   next_due_at:target.next_due_at};
 if(target.next_due_at)return {due:true,
  reason:Number(target.attempt_count)>0?"retry":"due"};
 const state=proofState(target,now);
 if(state==="expired"||state==="unvalidated"||
  ["failed","auth-failed"].includes(state))
  return {due:true,reason:state};
 if(target.proof_expires_at&&
  Date.parse(target.proof_expires_at)-t<=(policy.due_window_days||7)*864e5)
  return {due:true,reason:"expiring_soon"};
 if(!target.last_checked_at)return {due:true,reason:"never_checked"};
 if(t-Date.parse(target.last_checked_at)>=
  healthIntervalHours(target,policy)*36e5)
  return {due:true,reason:"interval"};
 return {due:false,reason:"fresh",
  next_due_at:nextDueAfterSuccess(target.last_checked_at,
   healthIntervalHours(target,policy),target.proof_expires_at,
   policy.due_window_days)};}
export function healthAlertKinds(target,policy,now=new Date()){
 if(!healthEligibility(target).eligible&&target?.proof==="simulated")
  return [];
 if(!target?.credential_ref)return [];
 const t=now instanceof Date?now.getTime():Date.parse(now);
 const kinds=[],state=proofState(target,now);
 if(state==="expired")kinds.push("expired");
 else if(["live-verified","live-reachable"].includes(state)&&
  target.proof_expires_at&&
  Date.parse(target.proof_expires_at)-t<=(policy?.due_window_days||7)*864e5)
  kinds.push("expiring_soon");
 if(state==="auth-failed")kinds.push("auth_failed");
 if(Number(target.consecutive_failures||0)>=
  Math.max(2,Number(policy?.max_attempts)||3))
  kinds.push("repeated_failure");
 return kinds;}
// Trend over recorded runs (newest first). Simulated runs never count
// toward success rate or failure streaks.
export function healthTrend(runs=[]){
 const real=runs.filter(r=>r.proof!=="simulated");
 const ok=real.filter(r=>["live-verified","live-reachable"].includes(r.proof));
 let consecutive=0;
 for(const r of real){
  if(["failed","auth-failed","expired"].includes(r.proof))consecutive++;
  else break;}
 const lat=real.map(r=>r.latency_ms).filter(v=>v!=null);
 return {runs:real.length,simulated_runs:runs.length-real.length,
  success_rate:real.length?Math.round(ok.length/real.length*1000)/10:null,
  last_success_at:ok[0]?.checked_at||null,
  consecutive_failures:consecutive,
  avg_latency_ms:lat.length?Math.round(lat.reduce((a,b)=>a+b,0)/lat.length):null,
  last_proofs:runs.slice(0,10).map(r=>r.proof)};}
// Live connector onboarding wizard: a persisted draft that walks
// vendor -> credential ref -> endpoint/scope -> live probe proof ->
// health schedule -> review. Drafts may be partial until the probe
// step, where the full validateVendorTarget contract applies.
// Credential values are refused at every step; only the env-ref name
// and a present/absent boolean are ever stored or returned.
export const WIZARD_STEPS=["vendor","credential","endpoint","probe",
 "schedule","review"];
export function rejectCredentialValues(input={}){
 for(const key of Object.keys(input||{})){
  const normalized=key.toLowerCase().replace(/[^a-z0-9_]/g,"_");
  if(CREDENTIAL_KEYS.has(normalized))
   bad(`Credential values are never accepted — set credential_ref to a server environment variable name instead of ${key}`);}}
export function validateWizardDraft(input={},existing={}){
 rejectCredentialValues(input);
 const merged={...existing,...input};
 const vendor_key=str(merged.vendor_key,80).toLowerCase()||"slack";
 const probe=VENDOR_PROBES[vendor_key];
 if(!probe)bad(`Unknown vendor_key; choose one of ${Object.keys(VENDOR_PROBES).join(", ")}`);
 const step=WIZARD_STEPS.includes(merged.step)?merged.step:"vendor";
 const credential_ref=str(merged.credential_ref,128);
 if(credential_ref&&!/^[A-Z][A-Z0-9_]{2,127}$/.test(credential_ref))
  bad("credential_ref must name a server environment variable, e.g. VENDOR_CREDENTIAL_SLACK");
 if(credential_ref&&!/^VENDOR_CREDENTIAL_[A-Z0-9_]+$/.test(credential_ref))
  bad("credential_ref must use the VENDOR_CREDENTIAL_ prefix, e.g. VENDOR_CREDENTIAL_SLACK");
 const auth_type=str(merged.auth_type,30)||probe.auth_type;
 if(!["bearer","basic","api_key_header","none"].includes(auth_type))
  bad("auth_type must be bearer, basic, api_key_header or none");
 const days=Number(merged.revalidate_days??30);
 if(!Number.isFinite(days)||days<1||days>365)
  bad("revalidate_days must be between 1 and 365");
 const health=validateTargetHealth(merged);
 const draft={vendor_key,step,name:str(merged.name,160),
  endpoint:str(merged.endpoint,500),credential_ref,auth_type,
  scope_ref:str(merged.scope_ref,160),
  revalidate_days:Math.round(days),
  auto_revalidate:health.auto_revalidate,
  health_interval_hours:health.health_interval_hours,
  enable_schedule:merged.enable_schedule===true||
   merged.enable_schedule==="true"};
 // Once the draft is complete enough, run the full target contract so
 // endpoint/scope mistakes surface before the probe step, not during.
 if(draft.name.length>=2&&(draft.credential_ref||auth_type==="none"))
  validateVendorTarget(draft);
 return draft;}
// Plain guidance code for the proof step; the UI translates it. A
// failed probe never blocks saving the draft target, but it is never
// dressed up as live proof either.
export function wizardGuidance({proof=null,credential_present=null}={}){
 if(proof==="live-verified")return "proof_verified";
 if(proof==="live-reachable")return "proof_reachable";
 if(proof==="auth-failed")return "proof_auth_failed";
 if(proof==="failed")
  return credential_present===false?"credential_missing":"proof_failed";
 if(credential_present===false)return "credential_missing";
 if(credential_present===true)return "credential_present";
 return "not_probed";}
export function wizardProgress(session={}){
 const done=[];
 if(session.vendor_key&&VENDOR_PROBES[session.vendor_key])
  done.push("vendor");
 if(session.credential_ref||session.auth_type==="none")
  done.push("credential");
 if(session.name&&session.name.length>=2)done.push("endpoint");
 if(session.proof)done.push("probe");
 if(session.status==="completed")done.push("schedule","review");
 const step=WIZARD_STEPS.includes(session.step)?session.step:"vendor";
 return {steps:WIZARD_STEPS,step,
  step_index:WIZARD_STEPS.indexOf(step),
  completed_steps:done,
  percent:session.status==="completed"?100:
   Math.round(done.length/WIZARD_STEPS.length*100),
  next_step:WIZARD_STEPS.find(s=>!done.includes(s))||"review",
  guidance:wizardGuidance(session)};}
// Non-admin Operations viewers get proof/health shape only: credential
// refs, credential presence and vendor response excerpts are admin-only
// (security batch 4). Applied server-side to every state response, so
// hiding fields in the UI is never the only barrier.
export function vendorStateForViewer(state,admin){
 if(admin||!state)return state;
 const stripDetail=d=>{
  if(!d||typeof d!=="object")return d;
  const out={...d};delete out.credential_ref;delete out.present;
  delete out.excerpt;return out;};
 return {...state,admin:false,
  targets:(state.targets||[]).map(t=>({...t,credential_ref:null,
   credential_present:null})),
  onboarding_sessions:(state.onboarding_sessions||[]).map(s=>{
   const guidance=wizardGuidance({proof:s.proof});
   return {...s,credential_ref:null,credential_present:null,
    credential_checked_at:null,guidance,
    progress:s.progress?{...s.progress,guidance}:s.progress};}),
  runs:(state.runs||[]).map(r=>{
   const evidence=stripDetail(r.evidence);
   if(evidence&&typeof evidence.reason==="string"&&
    /credential_ref/.test(evidence.reason))
    evidence.reason="Credential is not configured on the server";
   return {...r,evidence};}),
  health_alerts:(state.health_alerts||[]).map(a=>
   ({...a,detail:stripDetail(a.detail)})),
  events:(state.events||[]).map(e=>({...e,detail:stripDetail(e.detail)}))};}
// Wizard finish gate (security batch 4): failed/stale proof may only
// finish with an explicit acknowledgement in the finish request, and
// enabling the team-wide health schedule needs its own explicit opt-in
// in that same request — a draft flag saved earlier is not consent to
// change workspace policy as a side effect of finishing.
export function wizardFinishGate({proof=null,proof_expires_at=null,
 identity_matches=true,acknowledge_unverified=false,
 enable_schedule=false,enable_workspace_schedule=false,
 schedule_already_enabled=false,now=new Date()}={}){
 const state=proofState({proof,proof_expires_at},now);
 const live=["live-verified","live-reachable"].includes(state)&&
  identity_matches;
 const reasons=[];
 if(!live&&acknowledge_unverified!==true)
  reasons.push(identity_matches?`proof_${state}`:"proof_stale_identity");
 const wantsSchedule=enable_schedule===true||
  enable_workspace_schedule===true;
 if(wantsSchedule&&!schedule_already_enabled&&
  enable_workspace_schedule!==true)
  reasons.push("schedule_opt_in_required");
 return {ok:reasons.length===0,proof_state:state,live,reasons,
  enable_schedule:wantsSchedule&&enable_workspace_schedule===true&&
   !schedule_already_enabled,
  schedule_already_enabled:!!schedule_already_enabled};}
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
 // Defense in depth: never send a credential to an unbound host
 // without different-admin approval, even if a caller bypasses the
 // route checks or a legacy row predates approval columns.
 const fixture=!!target.detail?.fixture||
  (env.VENDOR_VALIDATION_ALLOW_LOCAL==="1"&&
   ["localhost","127.0.0.1","::1"].includes(
    (()=>{try{return new URL(target.endpoint).hostname;}
     catch{return "";}})()));
 if(!fixture&&target.auth_type!=="none"&&
  !vendorHostBinding(target.vendor_key,target.endpoint).bound&&
  target.approval_status!=="approved")
  return {proof:"failed",http_status:null,latency_ms:0,
   evidence:{reason:"Endpoint host is not bound to this vendor and has not been approved by a different administrator; credential was not sent",
    endpoint:target.endpoint,probe_path:probe.probe_path,
    approval_required:true}};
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
async function healthPolicy({one},team){
 const row=await one(`select * from vendor_health_policies where team=$1`,
  team).catch(()=>null);
 return row?{enabled:!!row.enabled,interval_hours:row.interval_hours,
  due_window_days:row.due_window_days,max_attempts:row.max_attempts,
  backoff_minutes:row.backoff_minutes,batch_size:row.batch_size,
  updated_at:row.updated_at}:{...DEFAULT_HEALTH_POLICY,updated_at:null};}
async function vendorState({one,rows},team){
 const targets=await rows(`select * from vendor_validation_targets
  where team=$1 order by category,vendor_key,name`,team).catch(()=>[]);
 const runs=await rows(`select * from vendor_validation_runs
  where team=$1 order by checked_at desc,id desc limit 300`,team).catch(()=>[]);
 const events=await rows(`select * from vendor_validation_events
  where team=$1 order by id desc limit 40`,team).catch(()=>[]);
 const policy=await healthPolicy({one},team);
 const alerts=await rows(`select a.*,t.name as target_name,
   t.vendor_key from vendor_health_alerts a
  join vendor_validation_targets t on t.id=a.target_id
  where a.team=$1 order by (a.status='open') desc,a.id desc limit 60`,
  team).catch(()=>[]);
 const now=new Date();
 const runsByTarget=new Map();
 for(const r of runs){
  const key=Number(r.target_id);
  if(!runsByTarget.has(key))runsByTarget.set(key,[]);
  runsByTarget.get(key).push(r);}
 const out=targets.map(t=>{const state=proofState(t,now);
  const gate=healthEligibility(t);
  const dueInfo=healthDue(t,policy,now);
  const trend=healthTrend(runsByTarget.get(Number(t.id))||[]);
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
   fixture:!!t.detail?.fixture,updated_at:t.updated_at,
   host_binding:t.detail?.fixture?"fixture":
    vendorHostBinding(t.vendor_key,t.endpoint).bound?"bound":"custom",
   approval_status:t.approval_status||"pending",
   approval_required:vendorApprovalRequired(t),
   approval_requested_by:t.approval_requested_by?
    Number(t.approval_requested_by):null,
   approved_by:t.approved_by?Number(t.approved_by):null,
   approved_at:t.approved_at||null,
   health:{auto_revalidate:t.auto_revalidate!==false,
    interval_hours:t.health_interval_hours||null,
    effective_interval_hours:healthIntervalHours(t,policy),
    eligible:gate.eligible,skip_reason:gate.skip_reason,
    next_due_at:t.next_due_at||dueInfo.next_due_at||null,
    due_now:dueInfo.due,due_reason:dueInfo.reason,
    consecutive_failures:Number(t.consecutive_failures||0),
    attempt_count:Number(t.attempt_count||0),
    last_success_at:t.last_success_at||trend.last_success_at,
    trend}};});
 const openAlerts=alerts.filter(a=>a.status==="open");
 const sessions=await rows(`select * from vendor_onboarding_sessions
  where team=$1 and status<>'abandoned'
  order by (status='draft') desc,id desc limit 10`,team).catch(()=>[]);
 return {catalog:Object.entries(VENDOR_PROBES).map(([key,p])=>({key,...p})),
  onboarding_sessions:sessions.map(sess=>{
   const present=sess.credential_ref
    ?!!process.env[sess.credential_ref]:null;
   const view={id:Number(sess.id),vendor_key:sess.vendor_key,
    label:VENDOR_PROBES[sess.vendor_key]?.label||sess.vendor_key,
    step:sess.step,status:sess.status,name:sess.name,
    endpoint:sess.endpoint,credential_ref:sess.credential_ref,
    credential_present:present,
    credential_checked_at:sess.credential_checked_at,
    auth_type:sess.auth_type,scope_ref:sess.scope_ref,
    revalidate_days:sess.revalidate_days,
    auto_revalidate:sess.auto_revalidate!==false,
    health_interval_hours:sess.health_interval_hours||null,
    enable_schedule:!!sess.enable_schedule,
    target_id:sess.target_id?Number(sess.target_id):null,
    proof:sess.proof,last_http_status:sess.last_http_status,
    last_latency_ms:sess.last_latency_ms,
    completed_at:sess.completed_at,updated_at:sess.updated_at};
   view.progress=wizardProgress({...view,
    credential_present:present});
   view.guidance=view.progress.guidance;
   return view;}),
  targets:out,
  health_policy:policy,
  health_alerts:alerts.map(a=>({id:Number(a.id),
   target_id:Number(a.target_id),target_name:a.target_name,
   vendor_key:a.vendor_key,kind:a.kind,status:a.status,title:a.title,
   detail:a.detail,incident_id:a.incident_id?Number(a.incident_id):null,
   occurrence_count:a.occurrence_count,first_seen_at:a.first_seen_at,
   last_seen_at:a.last_seen_at,resolved_at:a.resolved_at})),
  runs:runs.slice(0,60).map(r=>({id:Number(r.id),target_id:Number(r.target_id),
   vendor_key:r.vendor_key,proof:r.proof,http_status:r.http_status,
   latency_ms:r.latency_ms,evidence:r.evidence,
   evidence_digest:r.evidence_digest,checked_at:r.checked_at,
   expires_at:r.expires_at,trigger:r.trigger||"manual",
   attempt:Number(r.attempt||1)})),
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
   categories:[...new Set(out.map(t=>t.category))].length,
   health_enabled:policy.enabled,
   health_eligible:out.filter(t=>t.health.eligible).length,
   health_skipped_simulated:out.filter(t=>
    t.health.skip_reason==="simulated").length,
   health_due_now:out.filter(t=>t.health.due_now).length,
   health_open_alerts:openAlerts.length,
   approval_pending:out.filter(t=>t.approval_required&&
    t.approval_status!=="approved").length,
   onboarding_open:sessions.filter(s=>s.status==="draft").length,
   onboarding_completed:sessions.filter(s=>
    s.status==="completed").length},
  admin:false};}
const ALERT_TITLES={
 expiring_soon:t=>`Connector proof expiring soon: ${t.name}`,
 expired:t=>`Connector proof expired: ${t.name}`,
 auth_failed:t=>`Connector auth failed: ${t.name}`,
 repeated_failure:t=>`Connector repeatedly failing: ${t.name}`};
export function installVendorValidation(app,{one,rows,allow,check,event,notify}){
 const base="/api/operations/vendor-validation";
 const workerId=`vendor-health-${process.pid}-${Math.random().toString(36).slice(2,8)}`;
 const logFor=async(team,actor,target_id,act,detail={})=>one(
  `insert into vendor_validation_events(team,target_id,action,actor,detail)
   values($1,$2,$3,$4,$5) returning id`,team,target_id,act,actor||"",
  JSON.stringify(detail)).catch(()=>null);
 // Deduped alert + incident: one open alert row per (target,kind) and
 // one open incident per group_key; repeats only bump counters, and
 // notify fires only when a new incident is created.
 async function raiseAlert(team,target,kind,policy){
  const key=`${target.id}:${kind}`;
  const title=ALERT_TITLES[kind](target);
  const detail={vendor_key:target.vendor_key,proof:proofState(target),
   credential_ref:target.credential_ref||null,
   proof_expires_at:target.proof_expires_at||null,
   consecutive_failures:Number(target.consecutive_failures||0),
   due_window_days:policy?.due_window_days||7,
   note:"Scheduled probe proves credential+endpoint for that fixed read at that moment only."};
  const before=await one(`select * from vendor_health_alerts
   where team=$1 and dedupe_key=$2`,team,key).catch(()=>null);
  const alert=await one(`insert into vendor_health_alerts
   (team,target_id,kind,dedupe_key,title,detail)
   values($1,$2,$3,$4,$5,$6)
   on conflict(team,dedupe_key) do update set status='open',
    title=excluded.title,detail=excluded.detail,
    occurrence_count=vendor_health_alerts.occurrence_count+
     case when vendor_health_alerts.status='open' then 0 else 1 end,
    first_seen_at=case when vendor_health_alerts.status='open'
     then vendor_health_alerts.first_seen_at else now() end,
    last_seen_at=now(),resolved_at=null,updated_at=now()
   returning *`,team,target.id,kind,key,title,
   JSON.stringify(detail)).catch(()=>null);
  if(!alert)return {created:false,alert:null};
  const groupKey=`vendor-health:${target.id}:${kind}`;
  let incident=await one(`select * from security_incidents
   where team=$1 and group_key=$2 and status not in ('resolved','closed')
   order by id desc limit 1`,team,groupKey).catch(()=>null);
  let created=false;
  if(!incident){
   incident=await one(`insert into security_incidents
    (team,group_key,source,title,severity,summary,first_seen,last_seen,
     occurrence_count)
    values($1,$2,'vendor-health',$3,$4,$5,now(),now(),1) returning *`,
    team,groupKey,title.slice(0,240),
    kind==="expiring_soon"?"medium":"high",
    `${target.vendor_key} "${target.name}" (${target.endpoint}): ${kind.replaceAll("_"," ")}. `+
    `Credential ref ${target.credential_ref||"none"} (value never stored). `+
    `Proof ${detail.proof}, expires ${target.proof_expires_at||"n/a"}, `+
    `consecutive failures ${detail.consecutive_failures}. `+
    `See Connect → Vendor validation.`).catch(()=>null);
   created=!!incident;
   if(incident&&notify)
    await Promise.resolve(notify(team,[{kind:"created",incident,
     alert:{name:title,fingerprint:groupKey}}])).catch(()=>{});
  }else{
   await one(`update security_incidents set last_seen=now(),updated_at=now()
    where id=$1 returning id`,incident.id).catch(()=>null);}
  if(incident)await one(`update vendor_health_alerts set incident_id=$1,
   updated_at=now() where id=$2 returning id`,incident.id,alert.id)
   .catch(()=>null);
  return {created:created||!before||before.status!=="open",alert};}
 async function resolveAlerts(team,target,kinds=null){
  const open=await rows(`select * from vendor_health_alerts
   where team=$1 and target_id=$2 and status='open'`,team,target.id)
   .catch(()=>[]);
  let resolved=0;
  for(const alert of open){
   if(kinds&&kinds.includes(alert.kind))continue;
   await one(`update vendor_health_alerts set status='resolved',
    resolved_at=now(),updated_at=now() where id=$1 returning id`,alert.id)
    .catch(()=>null);
   resolved++;
   // Auto-resolve only unassigned open incidents; staff-owned stay.
   await rows(`update security_incidents set status='resolved',
    resolved_at=now(),last_seen=now(),next_escalation_at=null,
    resolution='Auto-resolved by connector health revalidation (recovered)',
    updated_at=now()
    where team=$1 and group_key=$2 and status='open' and assigned_to is null
    returning id`,team,`vendor-health:${target.id}:${alert.kind}`)
    .catch(()=>[]);}
  return resolved;}
 async function evaluateAlerts(team,target,policy){
  const kinds=healthAlertKinds(target,policy);
  let created=0;
  for(const kind of kinds){
   const r=await raiseAlert(team,target,kind,policy);
   if(r.created)created++;}
  const resolved=await resolveAlerts(team,target,kinds);
  return {kinds,created,resolved};}
 // Record one run (manual/scheduled/retry/simulated) and advance the
 // health state machine: success resets streaks and schedules the next
 // interval; failure schedules a capped-backoff retry until max
 // attempts, then the next interval. Simulated runs change no health
 // schedule and never count as live.
 async function recordRun(team,target,result,{simulated=false,
  trigger="manual",attempt=1,actor="",actorId=null,policy=null}={}){
  const now=new Date();
  const expires=new Date(now.getTime()+
   target.revalidate_days*864e5).toISOString();
  const evidence={...result.evidence,simulated,trigger,attempt,
   credential_ref:target.credential_ref||null,checked_by:actor||trigger};
  const digest=evidenceDigest(evidence);
  const run=await one(`insert into vendor_validation_runs
   (team,target_id,vendor_key,proof,http_status,latency_ms,evidence,
    evidence_digest,checked_by,expires_at,trigger,attempt)
   values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning *`,
   team,target.id,target.vendor_key,result.proof,result.http_status,
   result.latency_ms,JSON.stringify(evidence),digest,actorId,
   simulated?null:expires,trigger,attempt);
  const pol=policy||await healthPolicy({one},team);
  const success=["live-verified","live-reachable"].includes(result.proof);
  let consecutive=Number(target.consecutive_failures||0);
  let attempts=Number(target.attempt_count||0);
  let nextDue=target.next_due_at||null,lastSuccess=target.last_success_at||null;
  if(simulated){nextDue=null;}
  else if(success){
   consecutive=0;attempts=0;lastSuccess=now.toISOString();
   nextDue=nextDueAfterSuccess(now,healthIntervalHours(target,pol),
    expires,pol.due_window_days);}
  else{
   consecutive+=1;
   attempts=trigger==="manual"?Math.max(attempts,1):attempt;
   nextDue=attempts<pol.max_attempts
    ?new Date(now.getTime()+
      healthBackoffMinutes(attempts,pol.backoff_minutes)*6e4).toISOString()
    :new Date(now.getTime()+
      healthIntervalHours(target,pol)*36e5).toISOString();
   if(attempts>=pol.max_attempts)attempts=0;}
  const updated=await one(`update vendor_validation_targets set proof=$3,
   last_status=$4,last_latency_ms=$5,last_checked_at=now(),
   proof_expires_at=$6,next_due_at=$7,consecutive_failures=$8,
   attempt_count=$9,last_success_at=$10,lease_owner=null,
   lease_expires_at=null,updated_at=now()
   where team=$1 and id=$2 returning *`,
   team,target.id,result.proof,result.http_status,result.latency_ms,
   simulated?null:expires,nextDue,consecutive,attempts,lastSuccess);
  await logFor(team,actor,target.id,simulated?"simulated":"validated",
   {vendor_key:target.vendor_key,proof:result.proof,trigger,attempt,
    http_status:result.http_status,evidence_digest:digest,
    next_due_at:nextDue});
  let alerts={kinds:[],created:0,resolved:0};
  if(!simulated&&updated)alerts=await evaluateAlerts(team,updated,pol);
  return {run,target:updated||target,alerts,next_due_at:nextDue};}
 // One scheduler tick for a team (or all enabled teams when team is
 // null). Bounded batch, per-target lease claim with skip locked, so
 // replicas and overlapping ticks never double-probe a target. The
 // policy enabled flag is the kill switch: disabled means no probes
 // and no alert sweep, even for a forced manual tick.
 async function healthTick(team=null,{force=false}={}){
  const policies=team
   ?[{team,...await healthPolicy({one},team)}]
   :await rows(`select * from vendor_health_policies where enabled
     order by team limit 100`).catch(()=>[]);
  const totals={checked:0,succeeded:0,failed:0,alerts_created:0,
   skipped_simulated:0,teams:0,disabled:false,results:[]};
  for(const raw of policies){
   const policy={enabled:!!raw.enabled,
    interval_hours:raw.interval_hours||24,
    due_window_days:raw.due_window_days||7,
    max_attempts:raw.max_attempts||3,
    backoff_minutes:raw.backoff_minutes||15,
    batch_size:raw.batch_size||20};
   if(!policy.enabled){totals.disabled=true;continue;}
   totals.teams++;
   const t=raw.team;
   const skipped=await one(`select count(*)::int as n
    from vendor_validation_targets
    where team=$1 and proof='simulated'`,t).catch(()=>null);
   totals.skipped_simulated+=Number(skipped?.n||0);
   // Alert sweep first so expiring/expired proof alerts even when the
   // next probe is not due yet; dedupe keeps this from spamming.
   const sweep=await rows(`select * from vendor_validation_targets
    where team=$1 and proof<>'simulated' and credential_ref<>''
    order by id limit 200`,t).catch(()=>[]);
   for(const target of sweep){
    const r=await evaluateAlerts(t,target,policy);
    totals.alerts_created+=r.created;}
   const claimed=await rows(`update vendor_validation_targets set
     lease_owner=$2,lease_expires_at=now()+interval '120 seconds',
     updated_at=now()
    where id in (select id from vendor_validation_targets
     where team=$1 and auto_revalidate and proof<>'simulated'
      and credential_ref<>''
      and (lease_expires_at is null or lease_expires_at<now())
      and ($4 or next_due_at is null or next_due_at<=now())
     order by next_due_at nulls first,id
     for update skip locked limit $3)
    returning *`,t,workerId,policy.batch_size,force).catch(()=>[]);
   // Claimed rows still pass the pure due gate unless forced, so a
   // fresh target with no next_due_at is not probed early.
   for(const target of claimed){
    const due=healthDue(target,policy);
    if(!force&&!due.due){
     await one(`update vendor_validation_targets set lease_owner=null,
      lease_expires_at=null,next_due_at=coalesce(next_due_at,$3),
      updated_at=now() where team=$1 and id=$2 returning id`,
      t,target.id,due.next_due_at||null).catch(()=>null);
     continue;}
    const attempt=Number(target.attempt_count||0)+1;
    const trigger=Number(target.attempt_count||0)>0?"retry":"scheduled";
    const result=await runVendorProbe(target).catch(error=>({
     proof:"failed",http_status:null,latency_ms:0,
     evidence:{reason:redactEvidence(error?.message||"probe failed"),
      endpoint:target.endpoint}}));
    const recorded=await recordRun(t,target,result,
     {trigger,attempt,actor:"scheduler",policy});
    totals.checked++;
    if(["live-verified","live-reachable"].includes(result.proof))
     totals.succeeded++;else totals.failed++;
    totals.alerts_created+=recorded.alerts.created;
    totals.results.push({target_id:Number(target.id),name:target.name,
     proof:result.proof,trigger,attempt,
     next_due_at:recorded.next_due_at});}
  }
  return totals;}
 app.get(base,allow("Operations"),async(req,res)=>{
  const admin=req.user.role==="admin";
  const s=vendorStateForViewer(
   await vendorState({one,rows},req.user.team),admin);
  s.admin=admin;res.json(s);});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,team=req.user.team;
  const reply=async(extra={},status=200)=>{
   const admin=req.user.role==="admin";
   const s=vendorStateForViewer(
    await vendorState({one,rows},team),admin);
   s.admin=admin;
   return res.status(status).json({...extra,...s});};
  const admin=()=>check(req.user.role==="admin","Administrator required",403);
  const log=(target_id,act,detail={})=>
   logFor(team,req.user.email,target_id,act,detail);
  const upsert=async(input)=>{
   const valid=validateVendorTarget(input);
   // Identity = vendor+endpoint+credential+auth. Changing any of it
   // resets proof to unvalidated (stale live-verified must never
   // survive repointing) and, for unbound hosts, resets approval to
   // pending with this admin as requester. Bound hosts and
   // credential-free targets are approved automatically.
   const approval=valid.approval_required?"pending":"approved";
   const row=await one(`insert into vendor_validation_targets
    (team,vendor_key,category,name,endpoint,credential_ref,auth_type,
     scope_ref,revalidate_days,detail,created_by,approval_status,
     approval_requested_by,approved_by,approved_at)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::int,$12::text,$11::int,
     case when $12::text='approved' then $11::int end,
     case when $12::text='approved' then now() end)
    on conflict(team,name) do update set vendor_key=excluded.vendor_key,
     category=excluded.category,endpoint=excluded.endpoint,
     credential_ref=excluded.credential_ref,auth_type=excluded.auth_type,
     scope_ref=excluded.scope_ref,
     revalidate_days=excluded.revalidate_days,detail=excluded.detail,
     proof=case when (vendor_validation_targets.vendor_key,
       vendor_validation_targets.endpoint,
       vendor_validation_targets.credential_ref,
       vendor_validation_targets.auth_type) is distinct from
      (excluded.vendor_key,excluded.endpoint,excluded.credential_ref,
       excluded.auth_type)
      then 'unvalidated' else vendor_validation_targets.proof end,
     last_status=case when (vendor_validation_targets.vendor_key,
       vendor_validation_targets.endpoint,
       vendor_validation_targets.credential_ref,
       vendor_validation_targets.auth_type) is distinct from
      (excluded.vendor_key,excluded.endpoint,excluded.credential_ref,
       excluded.auth_type)
      then null else vendor_validation_targets.last_status end,
     last_latency_ms=case when (vendor_validation_targets.vendor_key,
       vendor_validation_targets.endpoint,
       vendor_validation_targets.credential_ref,
       vendor_validation_targets.auth_type) is distinct from
      (excluded.vendor_key,excluded.endpoint,excluded.credential_ref,
       excluded.auth_type)
      then null else vendor_validation_targets.last_latency_ms end,
     last_checked_at=case when (vendor_validation_targets.vendor_key,
       vendor_validation_targets.endpoint,
       vendor_validation_targets.credential_ref,
       vendor_validation_targets.auth_type) is distinct from
      (excluded.vendor_key,excluded.endpoint,excluded.credential_ref,
       excluded.auth_type)
      then null else vendor_validation_targets.last_checked_at end,
     proof_expires_at=case when (vendor_validation_targets.vendor_key,
       vendor_validation_targets.endpoint,
       vendor_validation_targets.credential_ref,
       vendor_validation_targets.auth_type) is distinct from
      (excluded.vendor_key,excluded.endpoint,excluded.credential_ref,
       excluded.auth_type)
      then null else vendor_validation_targets.proof_expires_at end,
     next_due_at=case when (vendor_validation_targets.vendor_key,
       vendor_validation_targets.endpoint,
       vendor_validation_targets.credential_ref,
       vendor_validation_targets.auth_type) is distinct from
      (excluded.vendor_key,excluded.endpoint,excluded.credential_ref,
       excluded.auth_type)
      then null else vendor_validation_targets.next_due_at end,
     consecutive_failures=case when (vendor_validation_targets.vendor_key,
       vendor_validation_targets.endpoint,
       vendor_validation_targets.credential_ref,
       vendor_validation_targets.auth_type) is distinct from
      (excluded.vendor_key,excluded.endpoint,excluded.credential_ref,
       excluded.auth_type)
      then 0 else vendor_validation_targets.consecutive_failures end,
     attempt_count=case when (vendor_validation_targets.vendor_key,
       vendor_validation_targets.endpoint,
       vendor_validation_targets.credential_ref,
       vendor_validation_targets.auth_type) is distinct from
      (excluded.vendor_key,excluded.endpoint,excluded.credential_ref,
       excluded.auth_type)
      then 0 else vendor_validation_targets.attempt_count end,
     last_success_at=case when (vendor_validation_targets.vendor_key,
       vendor_validation_targets.endpoint,
       vendor_validation_targets.credential_ref,
       vendor_validation_targets.auth_type) is distinct from
      (excluded.vendor_key,excluded.endpoint,excluded.credential_ref,
       excluded.auth_type)
      then null else vendor_validation_targets.last_success_at end,
     lease_owner=case when (vendor_validation_targets.vendor_key,
       vendor_validation_targets.endpoint,
       vendor_validation_targets.credential_ref,
       vendor_validation_targets.auth_type) is distinct from
      (excluded.vendor_key,excluded.endpoint,excluded.credential_ref,
       excluded.auth_type)
      then null else vendor_validation_targets.lease_owner end,
     lease_expires_at=case when (vendor_validation_targets.vendor_key,
       vendor_validation_targets.endpoint,
       vendor_validation_targets.credential_ref,
       vendor_validation_targets.auth_type) is distinct from
      (excluded.vendor_key,excluded.endpoint,excluded.credential_ref,
       excluded.auth_type)
      then null else vendor_validation_targets.lease_expires_at end,
     approval_status=case when (vendor_validation_targets.vendor_key,
       vendor_validation_targets.endpoint,
       vendor_validation_targets.credential_ref,
       vendor_validation_targets.auth_type) is distinct from
      (excluded.vendor_key,excluded.endpoint,excluded.credential_ref,
       excluded.auth_type)
      then excluded.approval_status
      else vendor_validation_targets.approval_status end,
     approval_requested_by=case when (vendor_validation_targets.vendor_key,
       vendor_validation_targets.endpoint,
       vendor_validation_targets.credential_ref,
       vendor_validation_targets.auth_type) is distinct from
      (excluded.vendor_key,excluded.endpoint,excluded.credential_ref,
       excluded.auth_type)
      then excluded.approval_requested_by
      else vendor_validation_targets.approval_requested_by end,
     approved_by=case when (vendor_validation_targets.vendor_key,
       vendor_validation_targets.endpoint,
       vendor_validation_targets.credential_ref,
       vendor_validation_targets.auth_type) is distinct from
      (excluded.vendor_key,excluded.endpoint,excluded.credential_ref,
       excluded.auth_type)
      then excluded.approved_by
      else vendor_validation_targets.approved_by end,
     approved_at=case when (vendor_validation_targets.vendor_key,
       vendor_validation_targets.endpoint,
       vendor_validation_targets.credential_ref,
       vendor_validation_targets.auth_type) is distinct from
      (excluded.vendor_key,excluded.endpoint,excluded.credential_ref,
       excluded.auth_type)
      then excluded.approved_at
      else vendor_validation_targets.approved_at end,
     updated_at=now() returning *`,
    team,valid.vendor_key,valid.category,valid.name,valid.endpoint,
    valid.credential_ref,valid.auth_type,valid.scope_ref,
    valid.revalidate_days,JSON.stringify({fixture:valid.fixture}),
    req.user.id,approval);
   return row;};
  if(action==="sample"){admin();
   const created=[];
   for(const sample of sampleTargets()){
    const row=await upsert(sample);
    await recordRun(team,row,{proof:"simulated",http_status:200,latency_ms:42,
     evidence:{endpoint:row.endpoint,
      probe_path:VENDOR_PROBES[row.vendor_key].probe_path,
      note:"Simulated sample evidence — no vendor endpoint was contacted."}},
     {simulated:true,actor:req.user.email,actorId:req.user.id});
    created.push(Number(row.id));}
   await event(req,"Connect",
    "Vendor validation sample targets created (simulated proof only)");
   return reply({sample:true,target_ids:created},201);}
  if(action==="create_target"){admin();
   const row=await upsert(req.body||{});
   await log(row.id,"target_saved",{vendor_key:row.vendor_key,
    credential_ref:row.credential_ref,
    endpoint_host:vendorHostBinding(row.vendor_key,row.endpoint).host,
    approval_status:row.approval_status});
   await event(req,"Connect",
    `Vendor validation target "${row.name}" saved (${row.vendor_key}, credential ref only`+
    `${row.approval_status==="pending"?
     ", endpoint approval pending":""})`);
   return reply({target_id:Number(row.id),
    approval_status:row.approval_status,
    approval_required:vendorApprovalRequired(row)},201);}
  if(action==="approve_target"){admin();
   const target=await one(`select * from vendor_validation_targets
    where team=$1 and id=$2`,team,Number(req.body?.target_id)||0);
   check(target,"Validation target not found",404);
   check(vendorApprovalRequired(target),
    "This endpoint host is bound to the vendor; no approval needed",409);
   check(target.approval_status!=="approved",
    "Target endpoint is already approved",409);
   check(Number(target.approval_requested_by||target.created_by)!==
    Number(req.user.id),
    "A different administrator must approve this endpoint",403);
   const row=await one(`update vendor_validation_targets set
    approval_status='approved',approved_by=$3,approved_at=now(),
    updated_at=now() where team=$1 and id=$2
    and approval_status='pending' returning *`,
    team,target.id,req.user.id);
   check(row,"Target endpoint approval changed; reload",409);
   await log(row.id,"target_approved",{vendor_key:row.vendor_key,
    endpoint_host:vendorHostBinding(row.vendor_key,row.endpoint).host,
    credential_ref:row.credential_ref});
   await event(req,"Connect",
    `Vendor endpoint approved for "${row.name}" (${row.vendor_key})`);
   return reply({target_id:Number(row.id),approval_status:"approved"});}
  if(action==="validate"||action==="simulate"){admin();
   const target=await one(`select * from vendor_validation_targets
    where team=$1 and id=$2`,team,Number(req.body?.target_id)||0);
   check(target,"Validation target not found",404);
   if(action==="validate")
    check(!vendorApprovalRequired(target)||
     target.approval_status==="approved",
     "Endpoint host is not bound to this vendor; a different administrator must approve it before a credential is sent",403);
   const result=action==="simulate"
    ?{proof:"simulated",http_status:200,latency_ms:42,
      evidence:{endpoint:target.endpoint,
       probe_path:VENDOR_PROBES[target.vendor_key].probe_path,
       note:"Simulated evidence — no vendor endpoint was contacted."}}
    :await runVendorProbe(target);
   const {run}=await recordRun(team,target,result,
    {simulated:action==="simulate",trigger:"manual",
     actor:req.user.email,actorId:req.user.id});
   await event(req,"Connect",
    `Vendor validation ${target.vendor_key} "${target.name}": ${result.proof}`);
   return reply({run_id:Number(run.id),proof:result.proof,
    http_status:result.http_status});}
  if(action==="revalidate_due"){admin();
   const targets=await rows(`select * from vendor_validation_targets
    where team=$1 and proof<>'simulated' order by id`,team);
   const due=targets.filter(t=>
    (!vendorApprovalRequired(t)||t.approval_status==="approved")&&
    (proofState(t)==="expired"||
    t.proof==="unvalidated"||["failed","auth-failed"].includes(t.proof)));
   const results=[];
   for(const target of due.slice(0,20)){
    const result=await runVendorProbe(target);
    await recordRun(team,target,result,
     {trigger:"manual",actor:req.user.email,actorId:req.user.id});
    results.push({target_id:Number(target.id),proof:result.proof});}
   await event(req,"Connect",
    `Vendor validation revalidated ${many(results.length, "due target(s)")}`);
   return reply({revalidated:results});}
  if(action==="save_health_policy"){admin();
   const policy=validateHealthPolicy(req.body?.policy||req.body||{});
   await one(`insert into vendor_health_policies
    (team,enabled,interval_hours,due_window_days,max_attempts,
     backoff_minutes,batch_size,updated_by)
    values($1,$2,$3,$4,$5,$6,$7,$8)
    on conflict(team) do update set enabled=excluded.enabled,
     interval_hours=excluded.interval_hours,
     due_window_days=excluded.due_window_days,
     max_attempts=excluded.max_attempts,
     backoff_minutes=excluded.backoff_minutes,
     batch_size=excluded.batch_size,updated_by=excluded.updated_by,
     updated_at=now() returning team`,
    team,policy.enabled,policy.interval_hours,policy.due_window_days,
    policy.max_attempts,policy.backoff_minutes,policy.batch_size,
    req.user.id);
   await log(null,"health_policy_saved",policy);
   await event(req,"Connect",
    `Connector health auto-revalidation ${policy.enabled?"enabled":"disabled"} `+
    `(every ${policy.interval_hours}h, due window ${policy.due_window_days}d, `+
    `max ${policy.max_attempts} attempts)`);
   return reply({health_policy_saved:policy});}
  if(action==="save_target_health"){admin();
   const target=await one(`select * from vendor_validation_targets
    where team=$1 and id=$2`,team,Number(req.body?.target_id)||0);
   check(target,"Validation target not found",404);
   const override=validateTargetHealth(req.body||{});
   await one(`update vendor_validation_targets set auto_revalidate=$3,
    health_interval_hours=$4,updated_at=now()
    where team=$1 and id=$2 returning id`,
    team,target.id,override.auto_revalidate,
    override.health_interval_hours);
   await log(target.id,"target_health_saved",override);
   await event(req,"Connect",
    `Connector health for "${target.name}": auto-revalidate `+
    `${override.auto_revalidate?"on":"off"}`+
    (override.health_interval_hours?
     `, every ${override.health_interval_hours}h`:""));
   return reply({target_health_saved:{target_id:Number(target.id),
    ...override}});}
  if(action==="run_health_tick"){admin();
   const totals=await healthTick(team,{force:req.body?.force===true});
   await log(null,"health_tick",{checked:totals.checked,
    succeeded:totals.succeeded,failed:totals.failed,
    alerts_created:totals.alerts_created,disabled:totals.disabled,
    force:req.body?.force===true});
   await event(req,"Connect",totals.disabled
    ?"Connector health tick skipped: auto-revalidation is disabled"
    :`Connector health tick: ${totals.checked} checked, `+
     `${totals.succeeded} ok, ${totals.failed} failed, `+
     `${many(totals.alerts_created, "new alert(s)")}, `+
     `${totals.skipped_simulated} simulated skipped`);
   return reply({health_tick:totals});}
  if(action==="resolve_health_alert"){admin();
   const alert=await one(`select * from vendor_health_alerts
    where team=$1 and id=$2`,team,Number(req.body?.alert_id)||0);
   check(alert,"Health alert not found",404);
   await one(`update vendor_health_alerts set status='resolved',
    resolved_at=now(),updated_at=now() where id=$1 returning id`,alert.id);
   await log(alert.target_id,"health_alert_resolved",{kind:alert.kind});
   return reply({resolved_alert:Number(alert.id)});}
  if(typeof action==="string"&&action.startsWith("wizard_")){admin();
   const loadSession=async()=>{
    const sess=await one(`select * from vendor_onboarding_sessions
     where team=$1 and id=$2`,team,Number(req.body?.session_id)||0);
    check(sess,"Onboarding session not found",404);
    return sess;};
   const saveDraft=async(sess,draft)=>one(
    `update vendor_onboarding_sessions set vendor_key=$3,step=$4,
     name=$5,endpoint=$6,credential_ref=$7,auth_type=$8,scope_ref=$9,
     revalidate_days=$10,auto_revalidate=$11,
     health_interval_hours=$12,enable_schedule=$13,updated_at=now()
     where team=$1 and id=$2 returning *`,
    team,sess.id,draft.vendor_key,draft.step,draft.name,draft.endpoint,
    draft.credential_ref,draft.auth_type,draft.scope_ref,
    draft.revalidate_days,draft.auto_revalidate,
    draft.health_interval_hours,draft.enable_schedule);
   if(action==="wizard_start"){
    const draft=validateWizardDraft(req.body||{});
    const sess=await one(`insert into vendor_onboarding_sessions
     (team,vendor_key,step,name,endpoint,credential_ref,auth_type,
      scope_ref,revalidate_days,auto_revalidate,
      health_interval_hours,enable_schedule,created_by)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning *`,
     team,draft.vendor_key,draft.step,draft.name,draft.endpoint,
     draft.credential_ref,draft.auth_type,draft.scope_ref,
     draft.revalidate_days,draft.auto_revalidate,
     draft.health_interval_hours,draft.enable_schedule,req.user.id);
    await log(null,"wizard_started",{vendor_key:draft.vendor_key,
     session_id:Number(sess.id)});
    await event(req,"Connect",
     `Live connector onboarding started (${draft.vendor_key})`);
    return reply({wizard_session_id:Number(sess.id)},201);}
   const sess=await loadSession();
   if(action==="wizard_abandon"){
    await one(`update vendor_onboarding_sessions set
     status='abandoned',updated_at=now()
     where team=$1 and id=$2 returning id`,team,sess.id);
    await log(sess.target_id,"wizard_abandoned",
     {session_id:Number(sess.id),vendor_key:sess.vendor_key});
    return reply({wizard_abandoned:Number(sess.id)});}
   check(sess.status==="draft","Onboarding session is already finished",409);
   if(action==="wizard_save"){
    const draft=validateWizardDraft(req.body||{},sess);
    const saved=await saveDraft(sess,draft);
    await log(saved.target_id,"wizard_saved",
     {session_id:Number(sess.id),step:draft.step,
      vendor_key:draft.vendor_key});
    return reply({wizard_session_id:Number(sess.id),step:draft.step});}
   if(action==="wizard_check_credential"){
    const draft=validateWizardDraft(req.body||{},sess);
    const saved=await saveDraft(sess,draft);
    const present=draft.credential_ref
     ?!!process.env[draft.credential_ref]:null;
    await one(`update vendor_onboarding_sessions set
     credential_present=$3,credential_checked_at=now(),
     guidance=$4,updated_at=now()
     where team=$1 and id=$2 returning id`,team,sess.id,present,
     wizardGuidance({credential_present:present}));
    await log(saved.target_id,"wizard_credential_checked",
     {session_id:Number(sess.id),
      credential_ref:draft.credential_ref||null,present});
    return reply({wizard_session_id:Number(sess.id),
     credential_ref:draft.credential_ref||null,
     credential_present:present,
     guidance:wizardGuidance({credential_present:present})});}
   if(action==="wizard_probe"){
    const draft=validateWizardDraft(req.body||{},sess);
    await saveDraft(sess,draft);
    // Full contract: name, credential ref and public https endpoint
    // must all hold before any probe leaves the server.
    const valid=validateVendorTarget(draft);
    const target=await upsert({...draft,...valid});
    const present=draft.credential_ref
     ?!!process.env[draft.credential_ref]:null;
    check(!vendorApprovalRequired(target)||
     target.approval_status==="approved",
     "Endpoint host is not bound to this vendor; save the target and have a different administrator approve it before probing",403);
    const result=await runVendorProbe(target);
    const {run}=await recordRun(team,target,result,
     {trigger:"manual",actor:req.user.email,actorId:req.user.id});
    const guidance=wizardGuidance({proof:result.proof,
     credential_present:present});
    const live=["live-verified","live-reachable"].includes(result.proof);
    await one(`update vendor_onboarding_sessions set target_id=$3,
     proof=$4,last_http_status=$5,last_latency_ms=$6,
     credential_present=$7,credential_checked_at=now(),guidance=$8,
     step=$9,updated_at=now()
     where team=$1 and id=$2 returning id`,team,sess.id,target.id,
     result.proof,result.http_status,result.latency_ms,present,
     guidance,live?"schedule":"probe");
    await log(target.id,"wizard_probed",{session_id:Number(sess.id),
     vendor_key:draft.vendor_key,proof:result.proof,guidance});
    await event(req,"Connect",
     `Connector onboarding probe ${draft.vendor_key} "${draft.name}": `+
     `${result.proof} (guided wizard)`);
    return reply({wizard_session_id:Number(sess.id),
     target_id:Number(target.id),run_id:Number(run.id),
     proof:result.proof,http_status:result.http_status,
     credential_present:present,guidance});}
   if(action==="wizard_finish"){
    const draft=validateWizardDraft(
     {...req.body,step:"review"},sess);
    check(sess.target_id&&sess.proof,
     "Run the live probe before finishing onboarding",409);
    // Stale-proof check against the live target row: proof must still
    // be fresh and must belong to the exact identity being finished
    // (vendor/endpoint/credential/auth changed after the probe means
    // the recorded proof no longer describes this target).
    const target=await one(`select * from vendor_validation_targets
     where team=$1 and id=$2`,team,sess.target_id);
    check(target,"Validation target not found",404);
    const currentPolicy=await healthPolicy({one},team);
    const gate=wizardFinishGate({proof:target.proof,
     proof_expires_at:target.proof_expires_at,
     identity_matches:target.vendor_key===draft.vendor_key&&
      target.endpoint===(draft.endpoint||
       VENDOR_PROBES[draft.vendor_key].default_endpoint)&&
      (target.credential_ref||"")===(draft.credential_ref||"")&&
      target.auth_type===draft.auth_type,
     acknowledge_unverified:req.body?.acknowledge_unverified===true,
     enable_schedule:draft.enable_schedule,
     enable_workspace_schedule:
      req.body?.enable_workspace_schedule===true,
     schedule_already_enabled:currentPolicy.enabled});
    check(gate.ok,gate.reasons.includes("schedule_opt_in_required")?
     "Enabling the workspace health schedule needs explicit opt-in (enable_workspace_schedule) in the finish request":
     `Proof is ${gate.proof_state}; re-run the live probe or finish with acknowledge_unverified to record that this connector is not live-verified`,409);
    await saveDraft(sess,draft);
    await one(`update vendor_validation_targets set
     auto_revalidate=$3,health_interval_hours=$4,updated_at=now()
     where team=$1 and id=$2 returning id`,team,sess.target_id,
     draft.auto_revalidate,draft.health_interval_hours);
    let schedule=null;
    // Only a fresh explicit opt-in enables the team-wide schedule;
    // an already-enabled policy is left untouched (no silent
    // interval change as a wizard side effect).
    if(gate.enable_schedule){
     const current=currentPolicy;
     const policy=validateHealthPolicy({...current,enabled:true,
      interval_hours:draft.health_interval_hours||
       current.interval_hours});
     await one(`insert into vendor_health_policies
      (team,enabled,interval_hours,due_window_days,max_attempts,
       backoff_minutes,batch_size,updated_by)
      values($1,$2,$3,$4,$5,$6,$7,$8)
      on conflict(team) do update set enabled=excluded.enabled,
       interval_hours=excluded.interval_hours,
       due_window_days=excluded.due_window_days,
       max_attempts=excluded.max_attempts,
       backoff_minutes=excluded.backoff_minutes,
       batch_size=excluded.batch_size,updated_by=excluded.updated_by,
       updated_at=now() returning team`,
      team,policy.enabled,policy.interval_hours,
      policy.due_window_days,policy.max_attempts,
      policy.backoff_minutes,policy.batch_size,req.user.id);
     schedule=policy;}
    await one(`update vendor_onboarding_sessions set
     status='completed',step='review',completed_at=now(),
     updated_at=now() where team=$1 and id=$2 returning id`,
     team,sess.id);
    await log(sess.target_id,"wizard_completed",
     {session_id:Number(sess.id),vendor_key:sess.vendor_key,
      proof:sess.proof,auto_revalidate:draft.auto_revalidate,
      health_interval_hours:draft.health_interval_hours,
      schedule_enabled:!!schedule||gate.schedule_already_enabled,
      acknowledged_unverified:!gate.live});
    await event(req,"Connect",
     `Connector onboarding finished for "${sess.name}" `+
     `(${sess.vendor_key}, proof ${sess.proof}`+
     `${schedule?", health schedule enabled":""}`+
     `${!gate.live?", finished without live proof (acknowledged)":""})`);
    return reply({wizard_session_id:Number(sess.id),
     wizard_completed:true,proof:sess.proof,proof_state:gate.proof_state,
     acknowledged_unverified:!gate.live,
     schedule_enabled:!!schedule||gate.schedule_already_enabled});}
   bad("Unknown vendor validation action");}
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
   const s=vendorStateForViewer(await vendorState({one,rows},team),
    req.user.role==="admin");
   const lines=["# Vendor validation evidence","",
    `Exported ${new Date().toISOString()} by ${req.user.email}`,"",
    "Proof labels: live-verified = vendor endpoint answered 2xx with the expected shape; simulated = no endpoint contacted.",
    "A scheduled probe proves credential+endpoint for that fixed read at that moment only.",""];
   for(const t of s.targets)
    lines.push(`- ${t.label} "${t.name}" — ${t.proof}`+
     ` (endpoint ${t.endpoint}, credential_ref ${t.credential_ref||"hidden"},`+
     ` checked ${t.last_checked_at||"never"}, expires ${t.proof_expires_at||"n/a"},`+
     ` next due ${t.health.next_due_at||"n/a"},`+
     ` success rate ${t.health.trend.success_rate??"n/a"}%,`+
     ` consecutive failures ${t.health.consecutive_failures})`);
   lines.push("","## Health alerts","");
   for(const a of s.health_alerts.slice(0,30))
    lines.push(`- ${a.status} ${a.kind} ${a.target_name}`+
     ` first ${a.first_seen_at} last ${a.last_seen_at}`+
     ` occurrences ${a.occurrence_count}`);
   lines.push("","## Runs","");
   for(const r of s.runs.slice(0,30))
    lines.push(`- ${r.checked_at} ${r.vendor_key} ${r.proof}`+
     ` trigger=${r.trigger} attempt=${r.attempt}`+
     ` http=${r.http_status??"n/a"} digest=${r.evidence_digest}`);
   const body=lines.join("\n");
   return reply({evidence_markdown:body,
    evidence_digest:evidenceDigest({body})});}
  bad("Unknown vendor validation action");});
 // Background scheduler, same pattern as log-anomaly/uptime: a minute
 // tick claims due targets per enabled workspace policy. Set
 // VENDOR_HEALTH_INTERVAL_MS=0 to disable the timer entirely; the
 // per-workspace policy enabled flag is the operator kill switch.
 const intervalMs=Number(process.env.VENDOR_HEALTH_INTERVAL_MS??60000);
 let timer=null,running=false;
 if(intervalMs>0){
  timer=setInterval(async()=>{
   if(running)return;running=true;
   try{await healthTick(null);}catch{}finally{running=false;}
  },Math.max(1000,intervalMs));
  timer.unref?.();}
 return {healthTick,stop:()=>{if(timer)clearInterval(timer);}};}
