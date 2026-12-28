// Offline air-gap bundle: a signed manifest pins every container image
// by digest, lists bundle files with SHA-256 checksums, declares the
// compose/Helm offline values and a local model placeholder, and is
// verified (Ed25519 signature + checksums + readiness checklist)
// before an update is imported into a disconnected site. Virgo never
// fetches anything for a bundle and never stores secrets in one.
// See docs/airgap-bundle.md.
import { many } from "./text.mjs";
import {createHash,generateKeyPairSync,createPublicKey,createPrivateKey,
 sign as cryptoSign,verify as cryptoVerify} from "node:crypto";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
export const AIRGAP_FORMAT="virgo-airgap-bundle-v1";
export const sha256=v=>createHash("sha256").update(v).digest("hex");
export function canonical(value){
 if(value===null||typeof value!=="object")return JSON.stringify(value);
 if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
 return "{"+Object.keys(value).sort()
  .map(k=>JSON.stringify(k)+":"+canonical(value[k])).join(",")+"}";}
const digest=v=>{const s=str(v,80).toLowerCase().replace(/^sha256:/,"");
 return /^[0-9a-f]{64}$/.test(s)?"sha256:"+s:"";};
const SECRET_KEY=/(password|passwd|secret|token|private[_-]?key|api[_-]?key|credential)/i;
const SECRET_VALUE=/(-----BEGIN [A-Z ]*PRIVATE KEY-----|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})/;
export function assertNoSecrets(value,path="manifest"){
 if(value===null||typeof value!=="object"){
  if(typeof value==="string"&&SECRET_VALUE.test(value))
   bad(`Secret-shaped value refused at ${path}; bundles carry no secrets`);
  return;}
 for(const [k,v] of Object.entries(value)){
  if(SECRET_KEY.test(k)&&v!==null&&v!==""&&v!==false)
   bad(`Secret-shaped field "${k}" refused at ${path}; `+
    "reference secrets by name only, never by value");
  assertNoSecrets(v,`${path}.${k}`);}}
function imageRef(input={}){
 const name=str(input.name,200).toLowerCase();
 if(!/^[a-z0-9][a-z0-9._\-/:]*$/.test(name)||name.includes(".."))
  bad(`Image name "${name}" is invalid`);
 const d=digest(input.digest);
 if(!d)bad(`Image "${name}" must be pinned by digest sha256:<64 hex>; `+
  "tags alone cannot be verified offline");
 const role=["platform","database","model","executor","tools"]
  .includes(input.role)?input.role:"platform";
 const size_mb=Math.max(0,Math.round(Number(input.size_mb)||0));
 return {name,digest:d,role,size_mb};}
function fileRef(input={}){
 const path=str(input.path,300).replace(/\\/g,"/");
 if(!path||path.startsWith("/")||path.split("/").includes(".."))
  bad(`Bundle file path "${path}" must be relative and stay in the bundle`);
 const d=digest(input.sha256);
 if(!d)bad(`Bundle file "${path}" needs a sha256 checksum`);
 return {path,sha256:d,size_bytes:Math.max(0,
  Math.round(Number(input.size_bytes)||0))};}
export function validateBundleManifest(input={}){
 assertNoSecrets(input);
 const name=str(input.name,120)||"virgo-airgap";
 const version=str(input.version,60);
 if(!/^\d+\.\d+\.\d+(-[a-z0-9.]+)?$/i.test(version))
  bad("Bundle version must look like 0.9.0 or 0.9.0-alpha");
 const images=(Array.isArray(input.images)?input.images:[]).map(imageRef);
 if(!images.length)bad("Bundle needs at least one digest-pinned image");
 if(new Set(images.map(i=>i.name)).size!==images.length)
  bad("Bundle image names must be unique");
 const files=(Array.isArray(input.files)?input.files:[]).map(fileRef)
  .slice(0,500);
 const compose=str(input.compose_file,200)||"deploy/airgap/compose.airgap.yaml";
 const helm=str(input.helm_values_file,200)||"deploy/airgap/values.airgap.yaml";
 for(const p of [compose,helm])
  if(p.startsWith("/")||p.split("/").includes(".."))
   bad("Compose/Helm paths must stay inside the bundle");
 const modelIn=input.model||{};
 const model={name:str(modelIn.name,120)||"local-model",
  format:["gguf","ollama","safetensors","placeholder"]
   .includes(modelIn.format)?modelIn.format:"placeholder",
  placeholder:modelIn.placeholder!==false&&!digest(modelIn.sha256),
  sha256:digest(modelIn.sha256)||null,
  size_mb:Math.max(0,Math.round(Number(modelIn.size_mb)||0))};
 const migration=str(input.migration,80);
 if(migration&&!/^\d{4}_[a-z0-9_]+$/.test(migration))
  bad("migration must look like 0098_airgap_bundle");
 return {format:AIRGAP_FORMAT,name,version,images,files,
  compose_file:compose,helm_values_file:helm,model,migration,
  pull_policy:"never",
  notes:str(input.notes,1000)};}
export function bundleDigest(manifest){
 return "sha256:"+sha256(canonical(validateBundleManifest(manifest)));}
export function bundlePayload(manifest){
 return Buffer.from(AIRGAP_FORMAT+"\n"+
  canonical(validateBundleManifest(manifest)),"utf8");}
export function signBundle(manifest,privateKeyPem){
 const key=createPrivateKey(privateKeyPem);
 if(key.asymmetricKeyType!=="ed25519")bad("Signing key must be Ed25519");
 return cryptoSign(null,bundlePayload(manifest),key).toString("base64");}
export function bundlePublicKeyFingerprint(publicKeyPem){
 const key=createPublicKey(publicKeyPem);
 if(key.asymmetricKeyType!=="ed25519")bad("Public key must be Ed25519");
 return "sha256:"+sha256(key.export({type:"spki",format:"der"}));}
export function verifyBundleSignature(manifest,signature,publicKeyPem){
 try{
  const key=createPublicKey(publicKeyPem);
  if(key.asymmetricKeyType!=="ed25519")return false;
  return cryptoVerify(null,bundlePayload(manifest),key,
   Buffer.from(str(signature,500),"base64"));
 }catch{return false;}}
export function generateBundleKeyPair(){
 const {publicKey,privateKey}=generateKeyPairSync("ed25519");
 const pub=publicKey.export({type:"spki",format:"pem"});
 return {public_key_pem:pub,
  private_key_pem:privateKey.export({type:"pkcs8",format:"pem"}),
  fingerprint:bundlePublicKeyFingerprint(pub)};}
// exported = {manifest, signature, public_key_pem, signer}
export function validateBundleExport(input={}){
 if(String(input.public_key_pem||"").includes("PRIVATE KEY"))
  bad("Private keys never enter Virgo; paste the public key only");
 const {public_key_pem:_pub,...rest}=input;
 assertNoSecrets(rest);
 const manifest=validateBundleManifest(input.manifest||input);
 const signature=str(input.signature,500);
 const public_key_pem=str(input.public_key_pem,2000);
 if(public_key_pem.includes("PRIVATE KEY"))
  bad("Private keys never enter Virgo; paste the public key only");
 let fingerprint="";
 if(public_key_pem){
  try{fingerprint=bundlePublicKeyFingerprint(public_key_pem);}
  catch{bad("public_key_pem is not a valid Ed25519 public key");}}
 const verified=Boolean(signature&&public_key_pem&&
  verifyBundleSignature(manifest,signature,public_key_pem));
 if(signature&&public_key_pem&&!verified)
  bad("Bundle signature does not verify against the manifest and public key");
 return {manifest,signature,public_key_pem,fingerprint,
  signer:str(input.signer,120),digest:bundleDigest(manifest),
  status:verified?"verified":"unsigned"};}
export function readinessChecks(manifest,{signed=false,
 config={}}={}){
 const m=validateBundleManifest(manifest);
 const checks=[];
 const add=(id,label,ok,detail)=>checks.push({id,label,
  status:ok?"pass":"fail",detail});
 add("images-pinned","All images pinned by digest",
  m.images.every(i=>digest(i.digest)),
  `${many(m.images.length, "image(s)")}: `+
  m.images.map(i=>`${i.name}@${i.digest.slice(0,19)}…`).join(", "));
 add("signature","Manifest signature verifies",signed,
  signed?"Ed25519 signature verified against the bundle public key":
   "Unsigned bundle — sign offline with scripts/airgap-bundle.mjs");
 add("checksums","Bundle files carry SHA-256 checksums",
  m.files.length>0,
  m.files.length?`${many(m.files.length, "file(s)")} checksummed`:
   "No files listed; run the checksum step before transfer");
 add("pull-policy","Compose/Helm never pull at runtime",
  m.pull_policy==="never",
  `pull_policy=never, imagePullPolicy=Never (${m.compose_file}, `+
  `${m.helm_values_file})`);
 add("model-local","Model is local (placeholder or checksummed)",
  m.model.placeholder||Boolean(m.model.sha256),
  m.model.placeholder?
   `Placeholder "${m.model.name}" — drop the model file in before use`:
   `${m.model.name} (${m.model.format}) checksummed`);
 const external=Object.entries(config)
  .filter(([,v])=>typeof v==="string"&&
   /^https?:\/\/(?!localhost|127\.|host\.docker\.internal|ollama|db\b)/.test(v))
  .map(([k])=>k);
 add("no-external","No external endpoints configured",
  external.length===0,
  external.length?`External URL in: ${external.join(", ")}`:
   "MODEL_URL and friends point at local services only");
 add("migration","Database migration declared",Boolean(m.migration),
  m.migration?`Applies through ${m.migration}`:
   "Declare the newest migration so the site can plan the upgrade");
 const passed=checks.filter(c=>c.status==="pass").length;
 return {checks,passed,total:checks.length,
  score:Math.round(passed/checks.length*100),
  ready:passed===checks.length};}
export function updatePlan(current,incoming){
 const to=validateBundleManifest(incoming);
 if(!current)return {from:null,to:to.version,
  changed_images:to.images.map(i=>i.name),added_images:[],
  removed_images:[],migration:to.migration,
  summary:`Fresh install of ${to.version}`};
 const from=validateBundleManifest(current);
 const before=new Map(from.images.map(i=>[i.name,i.digest]));
 const after=new Map(to.images.map(i=>[i.name,i.digest]));
 const changed=to.images.filter(i=>before.has(i.name)&&
  before.get(i.name)!==i.digest).map(i=>i.name);
 const added=to.images.filter(i=>!before.has(i.name)).map(i=>i.name);
 const removed=from.images.filter(i=>!after.has(i.name)).map(i=>i.name);
 return {from:from.version,to:to.version,changed_images:changed,
  added_images:added,removed_images:removed,
  migration:to.migration!==from.migration?to.migration:"",
  summary:`${from.version} → ${to.version}: ${changed.length} changed, `+
   `${added.length} added, ${many(removed.length, "removed image(s)")}`};}
export function sampleBundleManifest(){
 const fake=s=>"sha256:"+sha256("virgo-airgap-sample:"+s);
 return validateBundleManifest({name:"virgo-airgap",version:"0.9.0-alpha",
  images:[
   {name:"virgo/platform",digest:fake("platform"),role:"platform",size_mb:420},
   {name:"postgres",digest:fake("postgres"),role:"database",size_mb:240},
   {name:"ollama/ollama",digest:fake("ollama"),role:"model",size_mb:1600}],
  files:[
   {path:"deploy/airgap/compose.airgap.yaml",sha256:fake("compose"),size_bytes:1800},
   {path:"deploy/airgap/values.airgap.yaml",sha256:fake("values"),size_bytes:900},
   {path:"docs/airgap-bundle.md",sha256:fake("docs"),size_bytes:5200}],
  model:{name:"llama3.1:8b",format:"ollama",placeholder:true},
  migration:"0098_airgap_bundle",
  notes:"Sample bundle (synthetic digests) — replace with real image digests before transfer."});}
async function bundleState(db,team){
 const bundles=await db.rows(`select * from airgap_bundles
  where team=$1 order by id desc limit 50`,team).catch(()=>[]);
 const list=bundles.map(b=>{
  const manifest=typeof b.manifest==="string"?
   JSON.parse(b.manifest):b.manifest;
  const readiness=readinessChecks(manifest,
   {signed:b.status==="verified"});
  return {id:Number(b.id),name:b.name,version:b.version,
   digest:b.digest,status:b.status,signer:b.signer,
   fingerprint:b.fingerprint,manifest,readiness,
   created_at:b.created_at};});
 const current=list.find(b=>b.status==="verified")||list[0]||null;
 return {bundles:list,
  summary:{bundles:list.length,
   verified:list.filter(b=>b.status==="verified").length,
   ready:list.filter(b=>b.readiness.ready).length,
   current_version:current?.version||null,
   readiness_score:current?.readiness.score??null},
  admin:false};}
export function installAirgapBundle(app,{one,rows,allow,check,event}){
 const db={one,rows},base="/api/operations/airgap";
 app.get(base,allow("Operations"),async(req,res)=>{
  const s=await bundleState(db,req.user.team);
  s.admin=req.user.role==="admin";res.json(s);});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,team=req.user.team;
  const reply=async(extra={},status=200)=>{
   const s=await bundleState(db,team);
   s.admin=req.user.role==="admin";
   return res.status(status).json({...extra,...s});};
  const admin=()=>check(req.user.role==="admin","Administrator required",403);
  const store=async(exported)=>{
   const row=await one(`insert into airgap_bundles
    (team,name,version,manifest,digest,signature,public_key_pem,
     fingerprint,signer,status,created_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
    team,exported.manifest.name,exported.manifest.version,
    JSON.stringify(exported.manifest),exported.digest,
    exported.signature,exported.public_key_pem,exported.fingerprint,
    exported.signer,exported.status,req.user.id)
    .catch(e=>{if(/unique|duplicate/.test(e.message||""))
     bad("This exact bundle digest is already imported");throw e;});
   return row;};
  if(action==="sample"){admin();
   // Demo signer: private key generated, used once, discarded.
   const keys=generateBundleKeyPair();
   const manifest=sampleBundleManifest();
   const exported=validateBundleExport({manifest,
    signature:signBundle(manifest,keys.private_key_pem),
    public_key_pem:keys.public_key_pem,signer:"sample (demo signer)"});
   const existing=await one(`select id from airgap_bundles
    where team=$1 and digest=$2`,team,exported.digest).catch(()=>null);
   if(!existing)await store(exported);
   await event(req,"Governance",
    "Air-gap sample bundle registered (synthetic digests, demo signer)");
   return reply({sample:true},201);}
  if(action==="import"){admin();
   let parsed=req.body?.bundle;
   if(typeof parsed==="string"){
    try{parsed=JSON.parse(parsed);}
    catch{bad("Bundle import must be valid JSON");}}
   const exported=validateBundleExport(parsed||{});
   const before=await bundleState(db,team);
   const current=before.bundles.find(b=>b.status==="verified")||
    before.bundles[0];
   const plan=updatePlan(current?.manifest||null,exported.manifest);
   const row=await store(exported);
   await event(req,"Governance",
    `Air-gap bundle ${exported.manifest.version} imported `+
    `(${exported.status}, ${plan.summary})`);
   return reply({bundle_id:Number(row.id),status:exported.status,
    plan},201);}
  if(action==="export"){
   const b=await one(`select * from airgap_bundles
    where team=$1 and id=$2`,team,Number(req.body?.bundle_id)||0)
    .catch(()=>null);
   check(b,"Bundle not found",404);
   const manifest=typeof b.manifest==="string"?
    JSON.parse(b.manifest):b.manifest;
   return reply({export:{format:AIRGAP_FORMAT,manifest,
    signature:b.signature,public_key_pem:b.public_key_pem,
    signer:b.signer,digest:b.digest}});}
  if(action==="verify"){admin();
   const b=await one(`select * from airgap_bundles
    where team=$1 and id=$2`,team,Number(req.body?.bundle_id)||0)
    .catch(()=>null);
   check(b,"Bundle not found",404);
   const manifest=typeof b.manifest==="string"?
    JSON.parse(b.manifest):b.manifest;
   const ok=Boolean(b.signature&&b.public_key_pem&&
    verifyBundleSignature(manifest,b.signature,b.public_key_pem)&&
    bundleDigest(manifest)===b.digest);
   await one(`update airgap_bundles set status=$1,updated_at=now()
    where id=$2 returning id`,ok?"verified":"rejected",b.id);
   await event(req,"Governance",
    `Air-gap bundle ${b.version} re-verification ${ok?"passed":"FAILED"}`);
   return reply({bundle_id:Number(b.id),verified:ok});}
  if(action==="readiness"){
   const config=req.body?.config&&typeof req.body.config==="object"?
    req.body.config:{};
   assertNoSecrets(config,"config");
   const b=req.body?.bundle_id?await one(
    `select * from airgap_bundles where team=$1 and id=$2`,
    team,Number(req.body.bundle_id)||0).catch(()=>null):null;
   const manifest=b?(typeof b.manifest==="string"?
    JSON.parse(b.manifest):b.manifest):sampleBundleManifest();
   return reply({readiness:readinessChecks(manifest,
    {signed:b?.status==="verified",config})});}
  bad("Unknown action");});}
