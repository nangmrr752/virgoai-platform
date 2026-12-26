// Plugin SDK marketplace: signed, declarative/external plugin manifests
// for connector, runbook and widget extensions. Virgo verifies the
// publisher signature, permission request and sandbox contract, then
// gates install/update behind a second administrator. Plugin code is
// never uploaded to or executed inside the platform process.
import {createPrivateKey,createPublicKey,sign as cryptoSign,
 verify as cryptoVerify} from "node:crypto";
import {canonical,generateSignerKeyPair,publicKeyFingerprint,sha256}
 from "./executor-provenance.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const slugRe=/^[a-z0-9][a-z0-9._-]{1,119}$/;
const hostRe=/^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
export const PLUGIN_TYPES=["connector","runbook","widget"];
export const PLUGIN_PERMISSIONS={
 "connectors.read":{risk:8,label:"Read connector inventory and health"},
 "connectors.write":{risk:28,label:"Request connector changes (approval-gated)"},
 "incidents.read":{risk:8,label:"Read incidents and timelines"},
 "incidents.write":{risk:18,label:"Update incident fields and comments"},
 "runbooks.read":{risk:6,label:"Read runbooks"},
 "runbooks.execute":{risk:30,label:"Request runbook execution (approval-gated)"},
 "metrics.read":{risk:6,label:"Read metrics and SLO state"},
 "logs.read":{risk:16,label:"Read bounded log excerpts"},
 "knowledge.read":{risk:8,label:"Read workspace knowledge"},
 "notifications.send":{risk:16,label:"Send notifications through configured channels"},
 "secrets.ref.use":{risk:30,label:"Use named secret references (values never exposed)"},
 "network.egress":{risk:18,label:"Reach declared external hosts only"},
 "ai.invoke":{risk:14,label:"Invoke approved workspace models"},
 "widgets.render":{risk:4,label:"Render a declarative widget"}};
const WRITE_PERMISSIONS=new Set(["connectors.write","incidents.write",
 "runbooks.execute","notifications.send","secrets.ref.use"]);
const FORBIDDEN_KEYS=new Set(["code","script","command","shell","eval",
 "function","source_code","sourcecode","executable","binary","wasm",
 "javascript","python","powershell","private_key","private_key_pem",
 "password","api_key","access_token","secret_value","credential_value"]);
function rejectCode(value,path="manifest"){
 if(!value||typeof value!=="object")return;
 if(Array.isArray(value)){value.forEach((v,i)=>rejectCode(v,`${path}[${i}]`));return;}
 for(const [key,v] of Object.entries(value)){
  const normalized=key.toLowerCase().replace(/[^a-z0-9_]/g,"_");
  if(FORBIDDEN_KEYS.has(normalized))
   bad(`Plugin manifests are declarative/external only: ${path}.${key} is forbidden; no code or credential values may be uploaded`);
  if(typeof v==="string"&&/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(v))
   bad("Private keys must never be uploaded");
  rejectCode(v,`${path}.${key}`);}}
const digest=v=>{const s=str(v,80).toLowerCase().replace(/^sha256:/,"");
 return /^[0-9a-f]{64}$/.test(s)?"sha256:"+s:"";};
const list=(v,max=32)=>[...new Set((Array.isArray(v)?v:
 String(v||"").split(",")).map(x=>str(x,120)).filter(Boolean))].slice(0,max);
function httpsUrl(value,label,{required=false}={}){
 const raw=str(value,500);
 if(!raw){if(required)bad(`${label} is required`);return "";}
 let url;try{url=new URL(raw);}catch{bad(`${label} must be a valid https URL`);}
 if(url.protocol!=="https:"||url.username||url.password)
  bad(`${label} must be credential-free https`);
 const host=url.hostname.toLowerCase();
 if(host==="localhost"||host.endsWith(".local")||host.endsWith(".internal")||
  /^(?:10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)||
  host.includes(":"))
  bad(`${label} must use a public hostname; private endpoints belong behind the LAN relay`);
 return url.toString().replace(/\/$/,"");}
function validateSandbox(input={},type){
 const execution=str(input.execution,30)||
  (type==="connector"?"external":"declarative");
 if(!["external","declarative"].includes(execution))
  bad("sandbox.execution must be external or declarative");
 const isolation=str(input.isolation,30)||
  (execution==="external"?"container":"none");
 if(execution==="external"&&!["container","vm"].includes(isolation))
  bad("External plugins require container or vm isolation");
 if(execution==="declarative"&&isolation!=="none")
  bad("Declarative plugins run no code, so sandbox.isolation must be none");
 const network=str(input.network,40)||"deny-by-default";
 if(network!=="deny-by-default")
  bad("sandbox.network must be deny-by-default");
 const egress_hosts=list(input.egress_hosts,32).map(h=>h.toLowerCase());
 for(const host of egress_hosts)
  if(!hostRe.test(host))bad(`Invalid egress host: ${host}`);
 const filesystem=str(input.filesystem,40)||"none";
 if(!["none","read-only-artifact"].includes(filesystem))
  bad("sandbox.filesystem must be none or read-only-artifact");
 const bounded=(name,value,min,max,fallback)=>{
  const n=Number(value??fallback);
  if(!Number.isFinite(n)||n<min||n>max)
   bad(`sandbox.${name} must be between ${min} and ${max}`);
  return Math.round(n);};
 const data_classes=list(input.data_classes,8).map(x=>x.toLowerCase());
 for(const c of data_classes)
  if(!["public","internal","confidential","restricted"].includes(c))
   bad(`Invalid data class: ${c}`);
 return {execution,isolation,network,egress_hosts,filesystem,
  timeout_ms:bounded("timeout_ms",input.timeout_ms,100,30000,10000),
  cpu_ms:bounded("cpu_ms",input.cpu_ms,10,30000,5000),
  memory_mb:bounded("memory_mb",input.memory_mb,16,2048,256),
  max_payload_kb:bounded("max_payload_kb",input.max_payload_kb,1,4096,256),
  data_classes:data_classes.length?data_classes:["internal"]};}
function validateContract(input={},type,permissions,sandbox){
 if(type==="connector"){
  const endpoint=httpsUrl(input.endpoint,"contract.endpoint",{required:true});
  const host=new URL(endpoint).hostname.toLowerCase();
  if(!sandbox.egress_hosts.some(h=>h===host||
   (h.startsWith("*.")&&host.endsWith(h.slice(1)))))
   bad("Connector endpoint host must be declared in sandbox.egress_hosts");
  if(!permissions.includes("network.egress"))
   bad("Connector plugins require the network.egress permission");
  const auth_type=str(input.auth_type,40)||"none";
  if(!["none","api_key_ref","oauth2_ref","mtls_ref"].includes(auth_type))
   bad("contract.auth_type must be none, api_key_ref, oauth2_ref or mtls_ref");
  if(auth_type!=="none"&&!permissions.includes("secrets.ref.use"))
   bad("Credential references require the secrets.ref.use permission");
  const operations=(Array.isArray(input.operations)?input.operations:[])
   .slice(0,32).map(op=>{
    const id=str(op?.id,80);
    if(!slugRe.test(id))bad("Every connector operation needs a slug id");
    const method=str(op?.method,10).toUpperCase()||"GET";
    if(!["GET","POST","PUT","PATCH","DELETE"].includes(method))
     bad(`Unsupported connector method: ${method}`);
    const path_template=str(op?.path_template,300);
    if(!path_template.startsWith("/")||path_template.includes("..")||
     /https?:\/\//i.test(path_template))
     bad("operation.path_template must be a relative path starting with /");
    const read_only=op?.read_only!==false&&method==="GET";
    if(!read_only&&!permissions.includes("connectors.write"))
     bad(`Write operation ${id} requires connectors.write`);
    return {id,label:str(op?.label,160)||id,method,path_template,
     read_only};});
  if(!operations.length)bad("Connector plugins need at least one operation");
  return {endpoint,auth_type,operations};}
 if(type==="runbook"){
  const steps=(Array.isArray(input.steps)?input.steps:[]).slice(0,50)
   .map(step=>{
    const id=str(step?.id,80);
    if(!slugRe.test(id))bad("Every runbook step needs a slug id");
    const kind=str(step?.kind,30)||"manual";
    if(!["manual","check","approval","notification"].includes(kind))
     bad("Runbook step kind must be manual, check, approval or notification");
    return {id,title:str(step?.title,200)||id,kind,
     instructions:str(step?.instructions,1000),
     requires_approval:step?.requires_approval===true||kind==="approval"};});
  if(!steps.length)bad("Runbook plugins need at least one declarative step");
  return {steps};}
 const surface=str(input.surface,40)||"overview";
 if(!["overview","connect","observe","respond","deliver","govern",
  "security","admin"].includes(surface))
  bad("Widget surface is invalid");
 const visualization=str(input.visualization,40)||"status";
 if(!["metric","table","status","list","timeline"].includes(visualization))
  bad("Widget visualization is invalid");
 if(!permissions.includes("widgets.render"))
  bad("Widget plugins require widgets.render");
 const data_permissions=list(input.data_permissions,16);
 for(const p of data_permissions){
  if(!PLUGIN_PERMISSIONS[p])bad(`Unknown data permission: ${p}`);
  if(!permissions.includes(p))
   bad(`Widget data permission ${p} must also be requested in permissions`);}
 const fields=list(input.fields,24);
 if(!fields.length)bad("Widget plugins need at least one declared field");
 return {surface,visualization,data_permissions,fields};}
export function validatePluginManifest(input={}){
 rejectCode(input);
 const plugin_id=str(input.plugin_id,120).toLowerCase();
 if(!slugRe.test(plugin_id))bad("plugin_id must be a slug");
 const publisher_id=str(input.publisher_id,120).toLowerCase();
 if(!slugRe.test(publisher_id))bad("publisher_id must be a slug");
 const type=PLUGIN_TYPES.includes(input.type)?input.type:"";
 if(!type)bad("type must be connector, runbook or widget");
 const name=str(input.name,160);if(!name)bad("Plugin name is required");
 const version=str(input.version,60);
 if(!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version))
  bad("version must be semantic, for example 1.2.0");
 const permissions=list(input.permissions,32);
 if(!permissions.length)bad("At least one permission is required");
 for(const p of permissions)
  if(!PLUGIN_PERMISSIONS[p])bad(`Unknown permission: ${p}`);
 const artifact_digest=digest(input.artifact_digest);
 if(!artifact_digest)bad("artifact_digest must be sha256:<64 hex>");
 const sbom_hash=digest(input.sbom_hash);
 if(!sbom_hash)bad("sbom_hash must be sha256:<64 hex>");
 const issued=new Date(input.issued_at||Date.now());
 const expires=new Date(input.expires_at||Date.now()+90*864e5);
 if(isNaN(issued)||isNaN(expires)||expires<=issued)
  bad("Manifest issued_at/expires_at are invalid");
 if(expires-issued>366*864e5)bad("Manifest validity is capped at 366 days");
 const sandbox=validateSandbox(input.sandbox||{},type);
 if(type!=="connector"&&sandbox.execution!=="declarative")
  bad("Runbook and widget plugins are declarative; external execution is connector-only");
 const contract=validateContract(input.contract||{},type,permissions,sandbox);
 return {plugin_id,publisher_id,type,name,version,
  description:str(input.description,1000),
  homepage:httpsUrl(input.homepage,"homepage"),
  license:str(input.license,80)||"LicenseRef-Proprietary",
  min_platform_version:str(input.min_platform_version,60),
  permissions,contract,sandbox,artifact_digest,sbom_hash,
  issued_at:issued.toISOString(),expires_at:expires.toISOString()};}
export function pluginManifestPayload(manifest){
 return Buffer.from("virgo-plugin-manifest-v1\n"+
  canonical(validatePluginManifest(manifest)),"utf8");}
export function signPluginManifest(manifest,privateKeyPem){
 const key=createPrivateKey(privateKeyPem);
 if(key.asymmetricKeyType!=="ed25519")bad("Signing key must be Ed25519");
 return cryptoSign(null,pluginManifestPayload(manifest),key)
  .toString("base64");}
export function verifyPluginSignature(manifest,signature,publicKeyPem){
 try{
  const key=createPublicKey(publicKeyPem);
  if(key.asymmetricKeyType!=="ed25519")return false;
  return cryptoVerify(null,pluginManifestPayload(manifest),key,
   Buffer.from(str(signature,500),"base64"));
 }catch{return false;}}
export function pluginRisk(manifest){
 const m=validatePluginManifest(manifest);
 let score=m.permissions.reduce((n,p)=>n+PLUGIN_PERMISSIONS[p].risk,0);
 if(m.sandbox.execution==="external")score+=15;
 if(m.sandbox.data_classes.includes("restricted"))score+=20;
 else if(m.sandbox.data_classes.includes("confidential"))score+=10;
 score+=Math.min(10,m.sandbox.egress_hosts.length*2);
 score=Math.min(100,score);
 return {score,band:score>=60?"high":score>=30?"medium":"low",
  write_permissions:m.permissions.filter(p=>WRITE_PERMISSIONS.has(p)),
  reasons:[
   ...m.permissions.map(p=>`${p}: ${PLUGIN_PERMISSIONS[p].label}`),
   m.sandbox.execution==="external"?
    `External execution in ${m.sandbox.isolation} isolation`:
    "Declarative only; no plugin code runs",
   `Network deny-by-default; egress: ${
    m.sandbox.egress_hosts.join(", ")||"none"}`,
   `Data classes: ${m.sandbox.data_classes.join(", ")}`]};}
export function compareVersions(a,b){
 const parse=v=>String(v).split("-")[0].split(".").map(Number);
 const x=parse(a),y=parse(b);
 for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]>y[i]?1:-1;
 return 0;}
export function permissionExpansion(previous=[],next=[]){
 return next.filter(p=>!previous.includes(p));}
export function evaluatePluginCall({install=null,catalog=null,publisher=null,
 permission="",operation="",egress_host="",now=new Date()}={}){
 const at=now instanceof Date?now:new Date(now);
 const deny=(status,reason)=>({allowed:false,status,reason,
  execution:"none-in-platform"});
 if(!install||install.status!=="active")
  return deny("not_installed","Plugin is not actively installed");
 if(!catalog||catalog.status!=="active")
  return deny("catalog_revoked","Catalog version is revoked or missing");
 if(!publisher||publisher.status!=="active")
  return deny("publisher_revoked","Publisher is revoked or missing");
 const manifest=validatePluginManifest(catalog.manifest);
 if(new Date(manifest.expires_at)<=at)
  return deny("expired",`Manifest expired ${manifest.expires_at}`);
 if(!verifyPluginSignature(manifest,catalog.signature,
   publisher.public_key_pem))
  return deny("bad_signature","Publisher signature does not verify");
 const approved=install.approved_permissions||[];
 if(permission&&!approved.includes(permission))
  return deny("permission_denied",
   `Permission ${permission} was not approved for this install`);
 if(manifest.type==="connector"){
  const op=(manifest.contract.operations||[]).find(o=>o.id===operation);
  if(operation&&!op)
   return deny("operation_undeclared",
    `Operation ${operation} is not declared in the signed manifest`);
  if(op&&!op.read_only&&!approved.includes("connectors.write"))
   return deny("permission_denied",
    "Write operation requires approved connectors.write");
  const host=str(egress_host,200).toLowerCase()||
   new URL(manifest.contract.endpoint).hostname;
  const allowed=manifest.sandbox.egress_hosts.some(h=>h===host||
   (h.startsWith("*.")&&host.endsWith(h.slice(1))));
  if(!allowed)
   return deny("egress_denied",
    `Egress host ${host} is outside the signed allowlist`);}
 return {allowed:true,status:"allowed",
  reason:"Signed manifest, approved permission and sandbox contract verified",
  execution:manifest.sandbox.execution==="external"?
   "external-sandbox-only":"declarative-only",
  timeout_ms:manifest.sandbox.timeout_ms,
  max_payload_kb:manifest.sandbox.max_payload_kb};}
export function samplePluginManifests(publisherId){
 const base={publisher_id:publisherId,
  issued_at:new Date().toISOString(),
  expires_at:new Date(Date.now()+90*864e5).toISOString(),
  license:"Apache-2.0",min_platform_version:"0.9.0-alpha"};
 return [
  {...base,plugin_id:"example-device-health",type:"connector",
   name:"Example Device Health Connector",version:"1.0.0",
   description:"Reads device health from an external vendor API through the sandbox contract.",
   homepage:"https://example.com/plugins/device-health",
   permissions:["connectors.read","network.egress","secrets.ref.use"],
   contract:{endpoint:"https://api.example.com/v1",auth_type:"api_key_ref",
    operations:[{id:"list-devices",label:"List devices",method:"GET",
     path_template:"/devices",read_only:true},
     {id:"device-health",label:"Device health",method:"GET",
      path_template:"/devices/{id}/health",read_only:true}]},
   sandbox:{execution:"external",isolation:"container",
    network:"deny-by-default",egress_hosts:["api.example.com"],
    filesystem:"none",timeout_ms:10000,cpu_ms:5000,memory_mb:256,
    max_payload_kb:256,data_classes:["internal"]},
   artifact_digest:"sha256:"+"a".repeat(64),
   sbom_hash:"sha256:"+"1".repeat(64)},
  {...base,plugin_id:"example-incident-runbook",type:"runbook",
   name:"Example Incident Response Runbook",version:"1.0.0",
   description:"Declarative incident checklist with approval before notification.",
   permissions:["runbooks.read","incidents.read","notifications.send"],
   contract:{steps:[
    {id:"triage",title:"Confirm impact and owner",kind:"manual",
     instructions:"Record affected service, customer impact and incident owner."},
    {id:"evidence",title:"Attach evidence",kind:"check",
     instructions:"Attach metrics, logs and recent change references."},
    {id:"notify",title:"Approve stakeholder update",kind:"approval",
     instructions:"A second operator approves the external update.",
     requires_approval:true}]},
   sandbox:{execution:"declarative",isolation:"none",
    network:"deny-by-default",egress_hosts:[],filesystem:"none",
    timeout_ms:5000,cpu_ms:1000,memory_mb:64,max_payload_kb:64,
    data_classes:["internal"]},
   artifact_digest:"sha256:"+"b".repeat(64),
   sbom_hash:"sha256:"+"2".repeat(64)},
  {...base,plugin_id:"example-status-widget",type:"widget",
   name:"Example Service Status Widget",version:"1.0.0",
   description:"Declarative overview widget for service and incident status.",
   permissions:["widgets.render","metrics.read","incidents.read"],
   contract:{surface:"overview",visualization:"status",
    data_permissions:["metrics.read","incidents.read"],
    fields:["service","status","open_incidents","slo_budget"]},
   sandbox:{execution:"declarative",isolation:"none",
    network:"deny-by-default",egress_hosts:[],filesystem:"none",
    timeout_ms:5000,cpu_ms:1000,memory_mb:64,max_payload_kb:64,
    data_classes:["internal"]},
   artifact_digest:"sha256:"+"c".repeat(64),
   sbom_hash:"sha256:"+"3".repeat(64)}];}
export const examplePluginManifest=()=>samplePluginManifests(
 "example-publisher")[2];
async function pluginState({one,rows},team,userId){
 const [publishers,catalog,installs,events]=await Promise.all([
  rows("select * from plugin_publishers where team=$1 order by id desc limit 100",team).catch(()=>[]),
  rows("select * from plugin_catalog where team=$1 order by plugin_id,created_at desc limit 200",team).catch(()=>[]),
  rows("select * from plugin_installs where team=$1 order by updated_at desc limit 200",team).catch(()=>[]),
  rows("select * from plugin_events where team=$1 order by id desc limit 50",team).catch(()=>[])]);
 const pubById=new Map(publishers.map(p=>[p.publisher_id,p]));
 const catalogOut=catalog.map(c=>{
  const manifest=typeof c.manifest==="string"?JSON.parse(c.manifest):c.manifest;
  const publisher=pubById.get(manifest.publisher_id);
  const verified=!!publisher&&publisher.status==="active"&&
   c.status==="active"&&new Date(manifest.expires_at)>new Date()&&
   verifyPluginSignature(manifest,c.signature,publisher.public_key_pem);
  return {id:Number(c.id),plugin_id:c.plugin_id,version:c.version,
   type:c.type,name:manifest.name,description:manifest.description,
   publisher_id:manifest.publisher_id,permissions:manifest.permissions,
   contract:manifest.contract,sandbox:manifest.sandbox,
   artifact_digest:manifest.artifact_digest,sbom_hash:manifest.sbom_hash,
   homepage:manifest.homepage,license:manifest.license,
   risk_score:Number(c.risk_score),risk_band:c.risk_band,
   status:c.status,verified,expires_at:manifest.expires_at,
   created_at:c.created_at};});
 const byId=new Map(catalogOut.map(c=>[c.id,c]));
 return {types:PLUGIN_TYPES,
  permission_catalog:Object.entries(PLUGIN_PERMISSIONS)
   .map(([id,v])=>({id,...v,write:WRITE_PERMISSIONS.has(id)})),
  sandbox_contract:{execution:["external","declarative"],
   isolation:["container","vm","none"],network:"deny-by-default",
   filesystem:["none","read-only-artifact"],
   code_execution_in_platform:false},
  example_manifest:examplePluginManifest(),
  publishers:publishers.map(p=>({id:Number(p.id),
   publisher_id:p.publisher_id,name:p.name,fingerprint:p.fingerprint,
   status:p.status,expires_at:p.expires_at,created_at:p.created_at})),
  catalog:catalogOut,
  installs:installs.map(i=>({id:Number(i.id),plugin_id:i.plugin_id,
   catalog_id:Number(i.catalog_id),
   target_catalog_id:i.target_catalog_id?Number(i.target_catalog_id):null,
   version:byId.get(Number(i.catalog_id))?.version||null,
   target_version:i.target_catalog_id?
    byId.get(Number(i.target_catalog_id))?.version||null:null,
   type:byId.get(Number(i.catalog_id))?.type||null,
   name:byId.get(Number(i.catalog_id))?.name||i.plugin_id,
   status:i.status,requested_by:i.requested_by,
   approved_by:i.approved_by,
   approved_permissions:i.approved_permissions||[],
   requested_permissions:i.requested_permissions||[],
   permission_expansion:i.permission_expansion||[],
   reason:i.reason,installed_at:i.installed_at,
   updated_at:i.updated_at,can_decide:i.requested_by!==userId})),
  events:events.map(e=>({id:Number(e.id),plugin_id:e.plugin_id,
   action:e.action,actor:e.actor,detail:e.detail,
   created_at:e.created_at})),
  summary:{publishers:publishers.filter(p=>p.status==="active").length,
   catalog:catalogOut.filter(c=>c.status==="active").length,
   verified:catalogOut.filter(c=>c.verified).length,
   installed:installs.filter(i=>i.status==="active").length,
   pending:installs.filter(i=>["pending_approval","update_pending"]
    .includes(i.status)).length,
   revoked:installs.filter(i=>i.status==="revoked").length+
    catalogOut.filter(c=>c.status==="revoked").length},
  admin:false};}
export function installPluginMarketplace(app,{one,rows,allow,check,event}){
 const base="/api/operations/plugins";
 app.get(base,allow("Operations"),async(req,res)=>{
  const s=await pluginState({one,rows},req.user.team,req.user.id);
  s.admin=req.user.role==="admin";res.json(s);});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,team=req.user.team;
  const reply=async(extra={},status=200)=>{
   const s=await pluginState({one,rows},team,req.user.id);
   s.admin=req.user.role==="admin";
   return res.status(status).json({...extra,...s});};
  const admin=()=>check(req.user.role==="admin","Administrator required",403);
  const log=async(plugin_id,act,detail={})=>one(
   `insert into plugin_events(team,plugin_id,action,actor,detail)
    values($1,$2,$3,$4,$5) returning id`,team,plugin_id,act,
   req.user.email,JSON.stringify(detail)).catch(()=>null);
  const importManifest=async(manifestInput,signature)=>{
   const manifest=validatePluginManifest(manifestInput);
   if(!signature)bad("Ed25519 signature (base64) is required");
   const publisher=await one(`select * from plugin_publishers
    where team=$1 and publisher_id=$2`,team,manifest.publisher_id)
    .catch(()=>null);
   check(publisher,`Publisher "${manifest.publisher_id}" is not registered`,400);
   check(publisher.status==="active","Publisher is revoked",400);
   if(publisher.expires_at&&new Date(publisher.expires_at)<=new Date())
    bad("Publisher registration expired");
   check(verifyPluginSignature(manifest,signature,
    publisher.public_key_pem),
    "Ed25519 signature does not verify against the registered publisher",400);
   const risk=pluginRisk(manifest);
   const row=await one(`insert into plugin_catalog
    (team,plugin_id,version,type,publisher_id,manifest,signature,
     risk_score,risk_band,status,imported_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,'active',$10)
    on conflict(team,plugin_id,version) do update set
     manifest=excluded.manifest,signature=excluded.signature,
     risk_score=excluded.risk_score,risk_band=excluded.risk_band,
     status='active',updated_at=now() returning *`,
    team,manifest.plugin_id,manifest.version,manifest.type,
    manifest.publisher_id,JSON.stringify(manifest),signature,
    risk.score,risk.band,req.user.id);
   await log(manifest.plugin_id,"catalog_imported",
    {version:manifest.version,type:manifest.type,risk});
   return {row,manifest,risk};};
  if(action==="sample"){admin();
   const publisherId="virgo-demo-publisher";
   const keys=generateSignerKeyPair();
   const existing=await one(`select * from plugin_publishers
    where team=$1 and publisher_id=$2`,team,publisherId).catch(()=>null);
   if(existing?.status==="revoked")
    bad("Demo publisher is revoked; register a real publisher instead");
   await one(`insert into plugin_publishers
    (team,publisher_id,name,public_key_pem,fingerprint,expires_at,created_by)
    values($1,$2,'Virgo demo publisher (sample only)',$3,$4,
     now()+interval '365 days',$5)
    on conflict(team,publisher_id) do update set
     public_key_pem=excluded.public_key_pem,
     fingerprint=excluded.fingerprint,expires_at=excluded.expires_at,
     status='active',updated_at=now() returning id`,
    team,publisherId,keys.public_key_pem,keys.fingerprint,req.user.id);
   const imported=[];
   for(const manifest of samplePluginManifests(publisherId)){
    const signature=signPluginManifest(manifest,keys.private_key_pem);
    imported.push(await importManifest(manifest,signature));}
   const first=imported[0];
   const existingInstall=await one(`select * from plugin_installs
    where team=$1 and plugin_id=$2`,team,first.manifest.plugin_id)
    .catch(()=>null);
   if(!existingInstall){
    await one(`insert into plugin_installs
     (team,plugin_id,catalog_id,status,requested_by,
      requested_permissions,approved_permissions,reason)
     values($1,$2,$3,'pending_approval',$4,$5,'[]'::jsonb,$6)
     returning id`,team,first.manifest.plugin_id,first.row.id,
     req.user.id,JSON.stringify(first.manifest.permissions),
     "Sample install request awaiting a second administrator");
    await log(first.manifest.plugin_id,"install_requested",
     {version:first.manifest.version,sample:true});}
   await event(req,"Connect",
    "Plugin marketplace sample publisher + 3 signed plugins imported");
   return reply({sample:true,catalog_ids:imported.map(x=>Number(x.row.id))},201);}
  if(action==="register_publisher"){admin();
   const publisher_id=str(req.body?.publisher_id,120).toLowerCase();
   if(!slugRe.test(publisher_id))bad("publisher_id must be a slug");
   const pem=str(req.body?.public_key_pem,2000);
   if(/PRIVATE KEY/.test(pem))
    bad("Never upload a private key — public key PEM only");
   const fingerprint=publicKeyFingerprint(pem);
   const expires=req.body?.expires_at?new Date(req.body.expires_at):null;
   if(expires&&isNaN(expires))bad("expires_at is invalid");
   const row=await one(`insert into plugin_publishers
    (team,publisher_id,name,public_key_pem,fingerprint,expires_at,created_by)
    values($1,$2,$3,$4,$5,$6,$7)
    on conflict(team,publisher_id) do update set name=excluded.name,
     public_key_pem=excluded.public_key_pem,
     fingerprint=excluded.fingerprint,expires_at=excluded.expires_at,
     status='active',updated_at=now() returning *`,
    team,publisher_id,str(req.body?.name,160)||publisher_id,pem,
    fingerprint,expires?expires.toISOString():null,req.user.id);
   await log(publisher_id,"publisher_registered",{fingerprint});
   await event(req,"Connect",
    `Plugin publisher "${publisher_id}" registered (${fingerprint.slice(0,19)}…)`);
   return reply({publisher_id:row.publisher_id,fingerprint},201);}
  if(action==="import_manifest"){admin();
   let manifest=req.body?.manifest;
   if(typeof manifest==="string"){
    try{manifest=JSON.parse(manifest);}
    catch{bad("Manifest JSON is invalid");}}
   const {row,manifest:valid,risk}=await importManifest(
    manifest||{},str(req.body?.signature,500));
   await event(req,"Connect",
    `Signed ${valid.type} plugin "${valid.name}" ${valid.version} verified + imported (risk ${risk.score})`);
   return reply({catalog_id:Number(row.id),verified:true,risk},201);}
  if(action==="request_install"||action==="request_update"){admin();
   const catalog=await one(`select * from plugin_catalog
    where team=$1 and id=$2`,team,Number(req.body?.catalog_id)||0);
   check(catalog,"Catalog plugin not found",404);
   check(catalog.status==="active","Catalog plugin is revoked",400);
   const manifest=typeof catalog.manifest==="string"?
    JSON.parse(catalog.manifest):catalog.manifest;
   const publisher=await one(`select * from plugin_publishers
    where team=$1 and publisher_id=$2`,team,manifest.publisher_id);
   check(publisher?.status==="active","Publisher is revoked or missing",400);
   check(verifyPluginSignature(manifest,catalog.signature,
    publisher.public_key_pem),"Publisher signature does not verify",400);
   const existing=await one(`select * from plugin_installs
    where team=$1 and plugin_id=$2`,team,catalog.plugin_id)
    .catch(()=>null);
   const reason=str(req.body?.reason,500)||
    (action==="request_update"?"Plugin update request":"Plugin install request");
   if(action==="request_install"){
    check(!existing||["revoked","rejected"].includes(existing.status),
     "Plugin already has an install or pending request",409);
    const row=existing?await one(`update plugin_installs set
      catalog_id=$1,target_catalog_id=null,status='pending_approval',
      requested_by=$2,approved_by=null,requested_permissions=$3,
      approved_permissions='[]'::jsonb,permission_expansion='[]'::jsonb,
      reason=$4,updated_at=now() where id=$5 returning *`,
      catalog.id,req.user.id,JSON.stringify(manifest.permissions),
      reason,existing.id):
     await one(`insert into plugin_installs
      (team,plugin_id,catalog_id,status,requested_by,
       requested_permissions,reason)
      values($1,$2,$3,'pending_approval',$4,$5,$6) returning *`,
      team,catalog.plugin_id,catalog.id,req.user.id,
      JSON.stringify(manifest.permissions),reason);
    await log(catalog.plugin_id,"install_requested",
     {version:manifest.version,permissions:manifest.permissions,reason});
    await event(req,"Connect",
     `Plugin install requested: ${manifest.name} ${manifest.version}`);
    return reply({install_id:Number(row.id),status:row.status},201);}
   check(existing?.status==="active",
    "Only an active install can request an update",409);
   const current=await one(`select * from plugin_catalog
    where team=$1 and id=$2`,team,existing.catalog_id);
   check(compareVersions(manifest.version,current.version)>0,
    "Update version must be newer than the installed version",400);
   const expansion=permissionExpansion(
    existing.approved_permissions||[],manifest.permissions);
   const row=await one(`update plugin_installs set
    target_catalog_id=$1,status='update_pending',requested_by=$2,
    requested_permissions=$3,permission_expansion=$4,reason=$5,
    updated_at=now() where id=$6 returning *`,
    catalog.id,req.user.id,JSON.stringify(manifest.permissions),
    JSON.stringify(expansion),reason,existing.id);
   await log(catalog.plugin_id,"update_requested",
    {from:current.version,to:manifest.version,
     permission_expansion:expansion,reason});
   await event(req,"Connect",
    `Plugin update requested: ${manifest.name} ${current.version} → ${manifest.version}`);
   return reply({install_id:Number(row.id),status:row.status,
    permission_expansion:expansion},201);}
  if(action==="approve_install"||action==="reject_install"){admin();
   const install=await one(`select * from plugin_installs
    where team=$1 and id=$2`,team,Number(req.body?.install_id)||0);
   check(install,"Install request not found",404);
   check(["pending_approval","update_pending"].includes(install.status),
    "Install is not awaiting approval",409);
   check(install.requested_by!==req.user.id,
    "A different administrator must approve plugin installs and updates",403);
   const reason=str(req.body?.reason,500);
   if(action==="reject_install"){
    const status=install.status==="update_pending"?"active":"rejected";
    const row=await one(`update plugin_installs set status=$1,
     target_catalog_id=null,reason=$2,updated_at=now()
     where id=$3 returning *`,status,reason||"Rejected by administrator",
     install.id);
    await log(install.plugin_id,"install_rejected",{reason});
    await event(req,"Connect",`Plugin request rejected: ${install.plugin_id}`);
    return reply({install_id:Number(row.id),status:row.status});}
   const targetId=install.target_catalog_id||install.catalog_id;
   const catalog=await one(`select * from plugin_catalog
    where team=$1 and id=$2`,team,targetId);
   check(catalog?.status==="active","Catalog plugin is revoked",400);
   const manifest=typeof catalog.manifest==="string"?
    JSON.parse(catalog.manifest):catalog.manifest;
   const publisher=await one(`select * from plugin_publishers
    where team=$1 and publisher_id=$2`,team,manifest.publisher_id);
   check(publisher?.status==="active","Publisher is revoked or missing",400);
   check(verifyPluginSignature(manifest,catalog.signature,
    publisher.public_key_pem),"Publisher signature does not verify",400);
   const row=await one(`update plugin_installs set catalog_id=$1,
    target_catalog_id=null,status='active',approved_by=$2,
    approved_permissions=$3,requested_permissions=$3,
    permission_expansion='[]'::jsonb,reason=$4,
    installed_at=coalesce(installed_at,now()),updated_at=now()
    where id=$5 returning *`,catalog.id,req.user.id,
    JSON.stringify(manifest.permissions),
    reason||"Approved by second administrator",install.id);
   await log(install.plugin_id,
    install.status==="update_pending"?"update_approved":"install_approved",
    {version:manifest.version,permissions:manifest.permissions});
   await event(req,"Connect",
    `Plugin approved + active: ${manifest.name} ${manifest.version}`);
   return reply({install_id:Number(row.id),status:row.status});}
  if(action==="revoke_install"||action==="revoke_catalog"||
   action==="revoke_publisher"||action==="disable_install"||
   action==="enable_install"){admin();
   const reason=str(req.body?.reason,500);
   if(reason.length<4)bad("Revocation/disable reason is required");
   if(action==="revoke_publisher"){
    const row=await one(`update plugin_publishers set status='revoked',
     updated_at=now() where team=$1 and publisher_id=$2 returning *`,
     team,str(req.body?.publisher_id,120));
    check(row,"Publisher not found",404);
    await rows(`update plugin_installs i set status='revoked',
     target_catalog_id=null,reason=$1,updated_at=now()
     from plugin_catalog c where i.team=$2 and i.catalog_id=c.id
      and c.publisher_id=$3 returning i.id`,reason,team,row.publisher_id)
     .catch(()=>[]);
    await log(row.publisher_id,"publisher_revoked",{reason});
    await event(req,"Connect",
     `Plugin publisher revoked: ${row.publisher_id}`);
    return reply({revoked:row.publisher_id});}
   if(action==="revoke_catalog"){
    const row=await one(`update plugin_catalog set status='revoked',
     updated_at=now() where team=$1 and id=$2 returning *`,
     team,Number(req.body?.catalog_id)||0);
    check(row,"Catalog plugin not found",404);
    await rows(`update plugin_installs set status='revoked',
     target_catalog_id=null,reason=$1,updated_at=now()
     where team=$2 and catalog_id=$3 returning id`,
     reason,team,row.id).catch(()=>[]);
    await log(row.plugin_id,"catalog_revoked",
     {version:row.version,reason});
    await event(req,"Connect",
     `Plugin catalog version revoked: ${row.plugin_id} ${row.version}`);
    return reply({revoked:Number(row.id)});}
   const status=action==="revoke_install"?"revoked":
    action==="disable_install"?"disabled":"active";
   const install=await one(`select * from plugin_installs
    where team=$1 and id=$2`,team,Number(req.body?.install_id)||0);
   check(install,"Install not found",404);
   if(action==="enable_install")
    check(install.status==="disabled","Only disabled installs can be enabled",409);
   const row=await one(`update plugin_installs set status=$1,
    target_catalog_id=null,reason=$2,updated_at=now()
    where id=$3 returning *`,status,reason,install.id);
   await log(install.plugin_id,action,{reason});
   await event(req,"Connect",
    `Plugin ${install.plugin_id} ${status}: ${reason}`);
   return reply({install_id:Number(row.id),status:row.status});}
  if(action==="evaluate_call"){
   const install=await one(`select * from plugin_installs
    where team=$1 and plugin_id=$2`,team,str(req.body?.plugin_id,120))
    .catch(()=>null);
   const catalog=install?await one(`select * from plugin_catalog
    where team=$1 and id=$2`,team,install.catalog_id).catch(()=>null):null;
   const manifest=catalog?(typeof catalog.manifest==="string"?
    JSON.parse(catalog.manifest):catalog.manifest):null;
   const publisher=manifest?await one(`select * from plugin_publishers
    where team=$1 and publisher_id=$2`,team,manifest.publisher_id)
    .catch(()=>null):null;
   const result=evaluatePluginCall({install,
    catalog:catalog?{...catalog,manifest}:null,publisher,
    permission:str(req.body?.permission,120),
    operation:str(req.body?.operation,120),
    egress_host:str(req.body?.egress_host,200)});
   await log(str(req.body?.plugin_id,120)||"unknown","call_evaluated",
    {result,permission:req.body?.permission||null,
     operation:req.body?.operation||null});
   return reply({result});}
  bad("Unknown action");});}
export {generateSignerKeyPair,publicKeyFingerprint,sha256};
