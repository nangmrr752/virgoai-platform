#!/usr/bin/env node
// Offline Ed25519 signing for Virgo executor provenance manifests.
// The private key stays on the operator's machine; Virgo only ever
// receives the public key and the signature. See
// docs/executor-provenance.md.
import {readFileSync} from "node:fs";
import {generateSignerKeyPair,signManifest,validateManifest}
 from "../platform/executor-provenance.mjs";
const [cmd,a,b]=process.argv.slice(2);
if(cmd==="keygen"){
 const keys=generateSignerKeyPair();
 console.log(JSON.stringify(keys,null,2));
 console.error("Store private_key_pem in your secret manager. "+
  "Register only public_key_pem in Virgo (Security -> Provenance).");
}else if(cmd==="sign"&&a&&b){
 const manifest=validateManifest(JSON.parse(readFileSync(a,"utf8")));
 const signature=signManifest(manifest,readFileSync(b,"utf8"));
 console.log(JSON.stringify({manifest,signature},null,2));
}else{
 console.error("Usage:\n"+
  "  node scripts/sign-executor-manifest.mjs keygen\n"+
  "  node scripts/sign-executor-manifest.mjs sign <manifest.json> <private-key.pem>");
 process.exit(2);}
