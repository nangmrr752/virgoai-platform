#!/usr/bin/env node
// Offline air-gap bundle tool. Runs on the connected build machine and
// again inside the disconnected site; needs only Node, no network.
//
//   node scripts/airgap-bundle.mjs keygen <dir>
//   node scripts/airgap-bundle.mjs checksums <bundle-dir> <manifest.json>
//   node scripts/airgap-bundle.mjs sign <manifest.json> <private-key.pem> [signer]
//   node scripts/airgap-bundle.mjs verify <bundle.json> [bundle-dir]
//
// sign prints the export JSON (manifest + signature + public key) to
// stdout; verify re-checks the signature and, when a directory is
// given, every file checksum on disk. Exit code 1 on any mismatch.
import {createHash} from "node:crypto";
import {readFileSync,readdirSync,statSync,writeFileSync,mkdirSync} from "node:fs";
import {join,relative} from "node:path";
import {validateBundleManifest,validateBundleExport,signBundle,
 generateBundleKeyPair,bundleDigest,readinessChecks}
 from "../platform/airgap-bundle.mjs";
const [cmd,...args]=process.argv.slice(2);
const readJson=p=>JSON.parse(readFileSync(p,"utf8"));
const fileSha=p=>"sha256:"+createHash("sha256")
 .update(readFileSync(p)).digest("hex");
function walk(dir,base=dir,out=[]){
 for(const name of readdirSync(dir).sort()){
  const p=join(dir,name);
  if(statSync(p).isDirectory())walk(p,base,out);
  else out.push({path:relative(base,p),sha256:fileSha(p),
   size_bytes:statSync(p).size});}
 return out;}
try{
 if(cmd==="keygen"){
  const dir=args[0]||".";mkdirSync(dir,{recursive:true});
  const keys=generateBundleKeyPair();
  writeFileSync(join(dir,"airgap-signing-key.pem"),
   keys.private_key_pem,{mode:0o600});
  writeFileSync(join(dir,"airgap-public-key.pem"),keys.public_key_pem);
  console.log(`Wrote keypair to ${dir} (keep the private key offline)`);
  console.log(`Fingerprint: ${keys.fingerprint}`);}
 else if(cmd==="checksums"){
  const [dir,manifestPath]=args;
  if(!dir||!manifestPath)throw Error("usage: checksums <dir> <manifest.json>");
  const manifest=readJson(manifestPath);
  manifest.files=walk(dir);
  const valid=validateBundleManifest(manifest);
  writeFileSync(manifestPath,JSON.stringify(valid,null,2)+"\n");
  console.log(`${valid.files.length} file checksum(s) written to ${manifestPath}`);
  console.log(`Bundle digest: ${bundleDigest(valid)}`);}
 else if(cmd==="sign"){
  const [manifestPath,keyPath,signer=""] =args;
  if(!manifestPath||!keyPath)
   throw Error("usage: sign <manifest.json> <private-key.pem> [signer]");
  const manifest=validateBundleManifest(readJson(manifestPath));
  const {createPrivateKey,createPublicKey}=await import("node:crypto");
  const pub=createPublicKey(createPrivateKey(readFileSync(keyPath,"utf8")))
   .export({type:"spki",format:"pem"});
  const exported={format:"virgo-airgap-bundle-v1",manifest,
   signature:signBundle(manifest,readFileSync(keyPath,"utf8")),
   public_key_pem:pub,signer,digest:bundleDigest(manifest)};
  validateBundleExport(exported);
  console.log(JSON.stringify(exported,null,2));}
 else if(cmd==="verify"){
  const [bundlePath,dir]=args;
  if(!bundlePath)throw Error("usage: verify <bundle.json> [bundle-dir]");
  const exported=validateBundleExport(readJson(bundlePath));
  console.log(`Manifest ${exported.manifest.version} digest ${exported.digest}`);
  console.log(`Signature: ${exported.status}`+
   (exported.fingerprint?` (${exported.fingerprint})`:""));
  let failed=exported.status!=="verified";
  if(dir)for(const f of exported.manifest.files){
   const p=join(dir,f.path);
   let ok=false;
   try{ok=fileSha(p)===f.sha256;}catch{ok=false;}
   console.log(`${ok?"ok  ":"FAIL"} ${f.path}`);
   if(!ok)failed=true;}
  const r=readinessChecks(exported.manifest,
   {signed:exported.status==="verified"});
  console.log(`Readiness ${r.score}/100 (${r.passed}/${r.total} checks)`);
  if(failed){console.error("Bundle verification FAILED");process.exit(1);}
  console.log("Bundle verification passed.");}
 else{
  console.error("usage: airgap-bundle.mjs keygen|checksums|sign|verify …");
  process.exit(2);}
}catch(e){console.error(e.message);process.exit(1);}
