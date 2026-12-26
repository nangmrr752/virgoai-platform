// Signed executor provenance: Ed25519-signed manifests bind an executor
// kind to an image digest, version, capabilities and SBOM hash. Dispatch
// paths (pentest, computer, SSH/WinRM, LAN relay) verify the newest
// manifest for their kind against the trusted-signer registry before
// anything runs. See docs/executor-provenance.md.
import {createHash,generateKeyPairSync,createPublicKey,createPrivateKey,
 sign as cryptoSign,verify as cryptoVerify} from "node:crypto";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
export const PROVENANCE_KINDS=["pentest","computer","ssh_winrm","lan_relay"];
export const sha256=v=>createHash("sha256").update(v).digest("hex");
export function canonical(value){
 if(value===null||typeof value!=="object")return JSON.stringify(value);
 if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
 return "{"+Object.keys(value).sort()
  .map(k=>JSON.stringify(k)+":"+canonical(value[k])).join(",")+"}";}
const digest=v=>{const s=str(v,80).toLowerCase().replace(/^sha256:/,"");
 return /^[0-9a-f]{64}$/.test(s)?"sha256:"+s:"";};
export function validateManifest(input={}){
 const kind=PROVENANCE_KINDS.includes(input.executor_kind)?
  input.executor_kind:"";
 if(!kind)bad("executor_kind must be pentest, computer, ssh_winrm or lan_relay");
 const name=str(input.name,120);if(!name)bad("Manifest name is required");
 const version=str(input.version,60);if(!version)bad("Manifest version is required");
 const image_digest=digest(input.image_digest);
 if(!image_digest)bad("image_digest must be sha256:<64 hex>");
 const sbom_hash=digest(input.sbom_hash);
 if(!sbom_hash)bad("sbom_hash must be sha256:<64 hex>");
 const capabilities=[...new Set((Array.isArray(input.capabilities)?
  input.capabilities:String(input.capabilities||"").split(","))
  .map(c=>str(c,60).toLowerCase()).filter(Boolean))].slice(0,32);
 if(!capabilities.length)bad("At least one capability is required");
 const signer_id=str(input.signer_id,120);
 if(!signer_id)bad("signer_id is required");
 const issued=new Date(input.issued_at||Date.now());
 const expires=new Date(input.expires_at||Date.now()+90*864e5);
 if(isNaN(issued)||isNaN(expires)||expires<=issued)
  bad("Manifest issued_at/expires_at are invalid");
 if(expires-issued>366*864e5)bad("Manifest validity is capped at 366 days");
 return {executor_kind:kind,name,version,image_digest,sbom_hash,
  capabilities,signer_id,issued_at:issued.toISOString(),
  expires_at:expires.toISOString()};}
export function manifestPayload(manifest){
 return Buffer.from("virgo-executor-manifest-v1\n"+
  canonical(validateManifest(manifest)),"utf8");}
export function signManifest(manifest,privateKeyPem){
 const key=createPrivateKey(privateKeyPem);
 if(key.asymmetricKeyType!=="ed25519")
  bad("Signing key must be Ed25519");
 return cryptoSign(null,manifestPayload(manifest),key).toString("base64");}
export function publicKeyFingerprint(publicKeyPem){
 const key=createPublicKey(publicKeyPem);
 if(key.asymmetricKeyType!=="ed25519")bad("Public key must be Ed25519");
 return "sha256:"+sha256(key.export({type:"spki",format:"der"}));}
export function verifyManifestSignature(manifest,signature,publicKeyPem){
 try{
  const key=createPublicKey(publicKeyPem);
  if(key.asymmetricKeyType!=="ed25519")return false;
  return cryptoVerify(null,manifestPayload(manifest),key,
   Buffer.from(str(signature,500),"base64"));
 }catch{return false;}}
export function generateSignerKeyPair(){
 const {publicKey,privateKey}=generateKeyPairSync("ed25519");
 return {public_key_pem:publicKey.export({type:"spki",format:"pem"}),
  private_key_pem:privateKey.export({type:"pkcs8",format:"pem"}),
  fingerprint:publicKeyFingerprint(
   publicKey.export({type:"spki",format:"pem"}))};}
export function evaluateProvenance({kind,manifest=null,signer=null,
 required=false,capability="",now=new Date()}={}){
 const at=now instanceof Date?now:new Date(now);
 if(!manifest)return required?
  {allowed:false,status:"missing",
   reason:`No signed ${kind} executor manifest is registered and policy requires one`}:
  {allowed:true,status:"unsigned",
   reason:`No ${kind} manifest registered; provenance not required by policy`};
 if(manifest.executor_kind!==kind)
  return {allowed:false,status:"kind_mismatch",
   reason:`Manifest is for ${manifest.executor_kind}, not ${kind}`};
 if(manifest.status==="revoked")
  return {allowed:false,status:"revoked",
   reason:`Manifest "${manifest.name}" ${manifest.version} is revoked`};
 if(new Date(manifest.expires_at)<=at)
  return {allowed:false,status:"expired",
   reason:`Manifest "${manifest.name}" ${manifest.version} expired ${manifest.expires_at}`};
 if(!signer)
  return {allowed:false,status:"unknown_signer",
   reason:`Signer "${manifest.signer_id}" is not in the trusted registry`};
 if(signer.status==="revoked")
  return {allowed:false,status:"signer_revoked",
   reason:`Signer "${signer.signer_id}" is revoked`};
 if(signer.expires_at&&new Date(signer.expires_at)<=at)
  return {allowed:false,status:"signer_expired",
   reason:`Signer "${signer.signer_id}" expired ${signer.expires_at}`};
 if(!verifyManifestSignature(manifest,manifest.signature,
   signer.public_key_pem))
  return {allowed:false,status:"bad_signature",
   reason:`Ed25519 signature does not verify for "${manifest.name}" ${manifest.version}`};
 if(capability&&!(manifest.capabilities||[]).includes(capability))
  return {allowed:false,status:"capability_missing",
   reason:`Manifest does not declare capability "${capability}"`};
 return {allowed:true,status:"verified",
  reason:`Verified ${kind} "${manifest.name}" ${manifest.version} `+
   `${manifest.image_digest.slice(0,19)}… signed by ${signer.signer_id}`};}
export function transparencyHash(prevHash,entry){
 return sha256(String(prevHash||"genesis")+"\n"+canonical(entry));}
export function verifyTransparencyChain(entries){
 let prev="genesis";
 for(const e of entries){
  if(e.prev_hash!==prev)return {ok:false,at:e.id||null,
   reason:"prev_hash does not match previous entry"};
  const core={team:e.team,action:e.action,subject:e.subject,
   detail:e.detail,created_at:new Date(e.created_at).toISOString()};
  if(transparencyHash(prev,core)!==e.entry_hash)
   return {ok:false,at:e.id||null,reason:"entry_hash mismatch (tampered)"};
  prev=e.entry_hash;}
 return {ok:true,entries:entries.length,head:prev};}
async function appendLog({one,rows},team,action,subject,detail){
 const last=await one(`select entry_hash from provenance_log
  where team=$1 order by id desc limit 1`,team).catch(()=>null);
 const prev=last?.entry_hash||"genesis";
 const created_at=new Date().toISOString();
 const core={team,action,subject:str(subject,200),detail,created_at};
 const entry_hash=transparencyHash(prev,core);
 return one(`insert into provenance_log
  (team,action,subject,detail,prev_hash,entry_hash,created_at)
  values($1,$2,$3,$4,$5,$6,$7) returning *`,team,action,core.subject,
  JSON.stringify(detail),prev,entry_hash,created_at).catch(()=>null);}
// Dispatch gate used by pentest/computer/SSH-WinRM/LAN-relay paths.
// Fail-open only when no manifest exists AND policy does not require one;
// a present-but-invalid/revoked/expired manifest always blocks.
export async function verifyDispatchProvenance(db,team,kind,opts={}){
 try{
  const [manifest,policy]=await Promise.all([
   db.one(`select * from provenance_manifests where team=$1
     and executor_kind=$2 order by id desc limit 1`,team,kind),
   db.one(`select * from provenance_policies where team=$1
     and executor_kind=$2`,team,kind).catch(()=>null)]);
  const signer=manifest?await db.one(
   `select * from provenance_signers where team=$1 and signer_id=$2`,
   team,manifest.signer_id).catch(()=>null):null;
  const result=evaluateProvenance({kind,manifest,signer,
   required:policy?.required===true,capability:opts.capability||""});
  if(opts.log!==false)
   await appendLog(db,team,result.allowed?"dispatch_verified":"dispatch_blocked",
    `${kind}:${manifest?.name||"none"}`,
    {status:result.status,reason:result.reason,
     manifest_id:manifest?Number(manifest.id):null,
     version:manifest?.version||null,via:opts.via||kind});
  return {...result,manifest_id:manifest?Number(manifest.id):null,
   required:policy?.required===true};
 }catch(e){
  // Tables missing (pre-migration) must not break dispatch; any other
  // failure with a manifest present is handled above as a block.
  if(/provenance_|does not exist|relation/.test(e.message||""))
   return {allowed:true,status:"unavailable",
    reason:"Provenance tables unavailable",required:false};
  throw e;}}
export function sampleManifests(signerId){
 const base={signer_id:signerId,
  issued_at:new Date().toISOString(),
  expires_at:new Date(Date.now()+90*864e5).toISOString()};
 return [
  {...base,executor_kind:"pentest",name:"virgo-pentest-executor",
   version:"0.1.0",image_digest:"sha256:"+"a".repeat(64),
   sbom_hash:"sha256:"+"1".repeat(64),
   capabilities:["httpx-probe","nuclei-curated","nmap-service"]},
  {...base,executor_kind:"computer",name:"virgo-computer-executor",
   version:"0.1.0",image_digest:"sha256:"+"b".repeat(64),
   sbom_hash:"sha256:"+"2".repeat(64),
   capabilities:["browser-navigate","browser-click","browser-type"]},
  {...base,executor_kind:"ssh_winrm",name:"virgo-ssh-winrm-executor",
   version:"0.1.0",image_digest:"sha256:"+"c".repeat(64),
   sbom_hash:"sha256:"+"3".repeat(64),
   capabilities:["ssh-read","winrm-read"]},
  {...base,executor_kind:"lan_relay",name:"virgo-relay-agent",
   version:"0.2.0",image_digest:"sha256:"+"d".repeat(64),
   sbom_hash:"sha256:"+"4".repeat(64),
   capabilities:["snmp-system","https-health","dns-records"]}];}
async function provState({one,rows},team){
 const [signers,manifests,policies,log]=await Promise.all([
  rows("select * from provenance_signers where team=$1 order by id desc limit 100",team).catch(()=>[]),
  rows("select * from provenance_manifests where team=$1 order by id desc limit 100",team).catch(()=>[]),
  rows("select * from provenance_policies where team=$1",team).catch(()=>[]),
  rows("select * from provenance_log where team=$1 order by id asc limit 500",team).catch(()=>[])]);
 const signerById=new Map(signers.map(s=>[s.signer_id,s]));
 const enriched=manifests.map(m=>{
  const v=evaluateProvenance({kind:m.executor_kind,manifest:m,
   signer:signerById.get(m.signer_id)});
  return {id:Number(m.id),executor_kind:m.executor_kind,name:m.name,
   version:m.version,image_digest:m.image_digest,sbom_hash:m.sbom_hash,
   capabilities:m.capabilities,signer_id:m.signer_id,status:m.status,
   verification:v.status,verification_reason:v.reason,
   issued_at:m.issued_at,expires_at:m.expires_at,created_at:m.created_at};});
 const chain=verifyTransparencyChain(log.map(e=>({...e,
  detail:typeof e.detail==="string"?JSON.parse(e.detail):e.detail})));
 return {kinds:PROVENANCE_KINDS,
  signers:signers.map(s=>({id:Number(s.id),signer_id:s.signer_id,
   name:s.name,fingerprint:s.fingerprint,status:s.status,
   expires_at:s.expires_at,created_at:s.created_at})),
  manifests:enriched,
  policies:PROVENANCE_KINDS.map(kind=>({executor_kind:kind,
   required:policies.find(p=>p.executor_kind===kind)?.required===true})),
  log:log.slice(-50).reverse().map(e=>({id:Number(e.id),action:e.action,
   subject:e.subject,detail:e.detail,entry_hash:e.entry_hash,
   prev_hash:e.prev_hash,created_at:e.created_at})),
  chain:{ok:chain.ok,entries:log.length,head:chain.head||null,
   reason:chain.reason||null},
  summary:{signers:signers.filter(s=>s.status==="active").length,
   manifests:manifests.length,
   // Dispatch uses the newest manifest per kind, so headline counts do too.
   verified:PROVENANCE_KINDS.filter(k=>
    enriched.find(m=>m.executor_kind===k)?.verification==="verified").length,
   blocked:PROVENANCE_KINDS.filter(k=>{const m=
    enriched.find(x=>x.executor_kind===k);
    return m&&m.verification!=="verified";}).length,
   required:policies.filter(p=>p.required).length,
   log_entries:log.length},admin:false};}
export function installExecutorProvenance(app,{one,rows,allow,check,event}){
 const base="/api/operations/provenance";
 app.get(base,allow("Operations"),async(req,res)=>{
  const s=await provState({one,rows},req.user.team);
  s.admin=req.user.role==="admin";res.json(s);});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,team=req.user.team;
  const reply=async(extra={},status=200)=>{
   const s=await provState({one,rows},team);
   s.admin=req.user.role==="admin";
   return res.status(status).json({...extra,...s});};
  const admin=()=>check(req.user.role==="admin","Administrator required",403);
  if(action==="sample"){admin();
   const signerId="virgo-demo-signer";
   const existing=await one(`select * from provenance_signers
    where team=$1 and signer_id=$2`,team,signerId).catch(()=>null);
   // Demo signer: keypair generated here, private key used once to sign
   // the sample manifests and then discarded — never stored or returned.
   const keys=generateSignerKeyPair();
   if(existing&&existing.status==="active")
    await one(`update provenance_signers set public_key_pem=$1,
     fingerprint=$2,expires_at=now()+interval '365 days',updated_at=now()
     where id=$3 returning id`,keys.public_key_pem,keys.fingerprint,
     existing.id);
   else if(!existing)
    await one(`insert into provenance_signers
     (team,signer_id,name,public_key_pem,fingerprint,expires_at,created_by)
     values($1,$2,'Virgo demo signer (sample only)',$3,$4,
      now()+interval '365 days',$5) returning id`,
     team,signerId,keys.public_key_pem,keys.fingerprint,req.user.id);
   else bad("Demo signer is revoked; register a real signer instead");
   await appendLog({one,rows},team,"signer_registered",signerId,
    {fingerprint:keys.fingerprint,sample:true});
   for(const m of sampleManifests(signerId)){
    const v=validateManifest(m);
    const signature=signManifest(v,keys.private_key_pem);
    await one(`insert into provenance_manifests
     (team,executor_kind,name,version,image_digest,sbom_hash,capabilities,
      signer_id,signature,status,issued_at,expires_at,created_by)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9,'active',$10,$11,$12) returning id`,
     team,v.executor_kind,v.name,v.version,v.image_digest,v.sbom_hash,
     JSON.stringify(v.capabilities),v.signer_id,signature,
     v.issued_at,v.expires_at,req.user.id);
    await appendLog({one,rows},team,"manifest_imported",
     `${v.executor_kind}:${v.name}`,
     {version:v.version,image_digest:v.image_digest,sample:true});}
   await event(req,"Security",
    "Executor provenance sample signer + 4 signed manifests registered");
   return reply({sample:true},201);}
  if(action==="register_signer"){admin();
   const signer_id=str(req.body?.signer_id,120);
   if(!/^[a-z0-9][a-z0-9._-]{1,119}$/i.test(signer_id))
    bad("signer_id must be a simple identifier");
   const pem=str(req.body?.public_key_pem,2000);
   if(/PRIVATE KEY/.test(pem))
    bad("Never upload a private key — public key PEM only");
   const fingerprint=publicKeyFingerprint(pem);
   const expires=req.body?.expires_at?new Date(req.body.expires_at):null;
   if(expires&&isNaN(expires))bad("expires_at is invalid");
   const row=await one(`insert into provenance_signers
    (team,signer_id,name,public_key_pem,fingerprint,expires_at,created_by)
    values($1,$2,$3,$4,$5,$6,$7)
    on conflict(team,signer_id) do update set name=excluded.name,
     public_key_pem=excluded.public_key_pem,
     fingerprint=excluded.fingerprint,expires_at=excluded.expires_at,
     status='active',updated_at=now() returning *`,
    team,signer_id,str(req.body?.name,120)||signer_id,pem,fingerprint,
    expires?expires.toISOString():null,req.user.id);
   await appendLog({one,rows},team,"signer_registered",signer_id,
    {fingerprint});
   await event(req,"Security",
    `Provenance signer "${signer_id}" registered (${fingerprint.slice(0,19)}…)`);
   return reply({signer_id:row.signer_id,fingerprint},201);}
  if(action==="import_manifest"){admin();
   const v=validateManifest(req.body?.manifest||req.body||{});
   const signature=str(req.body?.signature,500);
   if(!signature)bad("Ed25519 signature (base64) is required");
   const signer=await one(`select * from provenance_signers
    where team=$1 and signer_id=$2`,team,v.signer_id).catch(()=>null);
   check(signer,`Signer "${v.signer_id}" is not registered`,400);
   check(signer.status==="active","Signer is revoked",400);
   check(verifyManifestSignature(v,signature,signer.public_key_pem),
    "Ed25519 signature does not verify against the registered signer",400);
   const row=await one(`insert into provenance_manifests
    (team,executor_kind,name,version,image_digest,sbom_hash,capabilities,
     signer_id,signature,status,issued_at,expires_at,created_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,'active',$10,$11,$12) returning *`,
    team,v.executor_kind,v.name,v.version,v.image_digest,v.sbom_hash,
    JSON.stringify(v.capabilities),v.signer_id,signature,
    v.issued_at,v.expires_at,req.user.id);
   await appendLog({one,rows},team,"manifest_imported",
    `${v.executor_kind}:${v.name}`,
    {version:v.version,image_digest:v.image_digest,sbom_hash:v.sbom_hash,
     manifest_id:Number(row.id)});
   await event(req,"Security",
    `Signed ${v.executor_kind} manifest "${v.name}" ${v.version} verified + imported`);
   return reply({manifest_id:Number(row.id),verified:true},201);}
  if(action==="revoke_signer"||action==="revoke_manifest"){admin();
   const reason=str(req.body?.reason,300);
   if(reason.length<4)bad("Revocation reason is required");
   if(action==="revoke_signer"){
    const row=await one(`update provenance_signers set status='revoked',
     updated_at=now() where team=$1 and signer_id=$2 returning *`,
     team,str(req.body?.signer_id,120));
    check(row,"Signer not found",404);
    await appendLog({one,rows},team,"signer_revoked",row.signer_id,{reason});
    await event(req,"Security",
     `Provenance signer "${row.signer_id}" revoked: ${reason}`);
    return reply({revoked:row.signer_id});}
   const row=await one(`update provenance_manifests set status='revoked',
    updated_at=now() where team=$1 and id=$2 returning *`,
    team,Number(req.body?.id)||0);
   check(row,"Manifest not found",404);
   await appendLog({one,rows},team,"manifest_revoked",
    `${row.executor_kind}:${row.name}`,{reason,manifest_id:Number(row.id)});
   await event(req,"Security",
    `Provenance manifest "${row.name}" ${row.version} revoked: ${reason}`);
   return reply({revoked:Number(row.id)});}
  if(action==="set_policy"){admin();
   const kind=PROVENANCE_KINDS.includes(req.body?.executor_kind)?
    req.body.executor_kind:"";
   if(!kind)bad("executor_kind is invalid");
   const required=req.body?.required===true;
   await one(`insert into provenance_policies(team,executor_kind,required,updated_by)
    values($1,$2,$3,$4) on conflict(team,executor_kind)
    do update set required=excluded.required,updated_by=excluded.updated_by,
     updated_at=now() returning executor_kind`,
    team,kind,required,req.user.id);
   await appendLog({one,rows},team,"policy_updated",kind,{required});
   await event(req,"Security",
    `Provenance policy ${kind}: signed manifest ${required?"REQUIRED":"optional"}`);
   return reply({executor_kind:kind,required});}
  if(action==="verify_dispatch"){
   const kind=PROVENANCE_KINDS.includes(req.body?.executor_kind)?
    req.body.executor_kind:"";
   if(!kind)bad("executor_kind is invalid");
   const result=await verifyDispatchProvenance({one,rows},team,kind,
    {via:"ui-verify"});
   return reply({result});}
  bad("Unknown action");});}
