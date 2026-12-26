#!/usr/bin/env node
// Offline Ed25519 signing for Virgo plugin manifests. The private key
// stays with the publisher; Virgo receives only the public key, signed
// declarative/external manifest and signature. See
// docs/plugin-sdk-marketplace.md.
import {readFileSync} from "node:fs";
import {generateSignerKeyPair,signPluginManifest,
 validatePluginManifest,verifyPluginSignature}
 from "../platform/plugin-marketplace.mjs";
const [cmd,a,b,c]=process.argv.slice(2);
if(cmd==="keygen"){
 const keys=generateSignerKeyPair();
 console.log(JSON.stringify(keys,null,2));
 console.error("Store private_key_pem in your secret manager. "+
  "Register only public_key_pem in Virgo (Connect -> Plugin SDK).");
}else if(cmd==="sign"&&a&&b){
 const manifest=validatePluginManifest(JSON.parse(readFileSync(a,"utf8")));
 const signature=signPluginManifest(manifest,readFileSync(b,"utf8"));
 console.log(JSON.stringify({manifest,signature},null,2));
}else if(cmd==="verify"&&a&&b&&c){
 const manifest=validatePluginManifest(JSON.parse(readFileSync(a,"utf8")));
 const ok=verifyPluginSignature(manifest,b.trim(),readFileSync(c,"utf8"));
 console.log(JSON.stringify({verified:ok,plugin_id:manifest.plugin_id,
  version:manifest.version},null,2));
 if(!ok)process.exit(1);
}else{
 console.error("Usage:\n"+
  "  node scripts/sign-plugin-manifest.mjs keygen\n"+
  "  node scripts/sign-plugin-manifest.mjs sign <manifest.json> <private-key.pem>\n"+
  "  node scripts/sign-plugin-manifest.mjs verify <manifest.json> <signature-base64> <public-key.pem>");
 process.exit(2);}
