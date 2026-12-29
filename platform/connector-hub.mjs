// Connector Hub (Operations → Connectors): one registry/catalog for
// device, network, security, server, DevOps and application tools.
// Phase 1 proves the framework with generic protocols — REST/OpenAPI
// (SSRF-checked, connection pinned to a validated IP), SNMPv2c read,
// SSH/WinRM fixed read profiles dispatched only to the isolated
// ssh-winrm-executor sidecar (no arbitrary shell/PowerShell, credential
// env refs only; honestly labelled stub when no executor is configured),
// syslog parsing/receiver and generic
// webhook-in — normalizing everything into assets + events. Vendor
// catalog entries are labelled planned/generic-REST until a vendor
// connector is built and proven; nothing here claims live vendor
// support it does not have. Credentials are sealed under SETTINGS_KEY
// and never returned. Read-only by default; write capabilities only
// create approval requests (different administrator) with a dry-run
// preview — Phase 1 never executes a write. Connector-discovered
// assets enter ARTEX-style pentest scope only by explicit operator
// action and only when already inside the engagement scope.
import { many } from "./text.mjs";
import http from "node:http";
import {rateLimiter} from "./rate-limit.mjs";
import https from "node:https";
import net from "node:net";
import dgram from "node:dgram";
import express from "express";
import { lookup } from "node:dns/promises";
import { isIP, isIPv4 } from "node:net";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { loadKey, seal, open } from "./settings.mjs";
import { verifyDispatchProvenance } from "./executor-provenance.mjs";
import { assertExecutorUrl, executorIdentity } from "./executor-transport.mjs";
import { isPrivateIp } from "./pentest.mjs";
import { NETWORK_ADAPTERS, NETWORK_SSH_PROFILES, NETCONF_PROFILES,
 buildNetconfRpc, normalizeNetworkPayload, normalizeSnmpTables,
 sampleNetworkData, syncNetworkAdapter } from "./connector-network.mjs";
import { SERVER_SECURITY_ADAPTERS, SERVER_SSH_PROFILES, WINRM_PROFILES,
 normalizeServerSecurityPayload, sampleServerSecurityData,
 syncServerSecurityAdapter } from "./connector-server-security.mjs";
import { DEVOPS_APPS_ADAPTERS, normalizeDevOpsAppsPayload,
 sampleDevOpsAppsData, syncDevOpsAppsAdapter }
 from "./connector-devops-apps.mjs";
export { buildNetconfRpc, normalizeNetworkPayload, normalizeSnmpTables,
 sampleNetworkData, syncNetworkAdapter } from "./connector-network.mjs";
export { SERVER_SECURITY_ADAPTERS, SERVER_SSH_PROFILES, WINRM_PROFILES,
 normalizeServerSecurityPayload, sampleServerSecurityData,
 syncServerSecurityAdapter } from "./connector-server-security.mjs";
export { DEVOPS_APPS_ADAPTERS, normalizeDevOpsAppsPayload,
 sampleDevOpsAppsData, syncDevOpsAppsAdapter }
 from "./connector-devops-apps.mjs";
const ALL_ADAPTERS={...NETWORK_ADAPTERS,...SERVER_SECURITY_ADAPTERS,
 ...DEVOPS_APPS_ADAPTERS};

function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=300)=>String(v??"").trim().slice(0,max);
const clamp=(v,lo,hi,d)=>{const n=Number(v);
  return Number.isFinite(n)?Math.min(hi,Math.max(lo,n)):d;};
export const CATEGORIES=["device","network","security","server","devops","application"];
const cap=(id,label,mode="read")=>({id,label,mode});
function entry(key,label,category,protocol,maturity,description,reads,writes=[]){
  return {key,label,category,protocol,maturity,description,
    capabilities:[...reads.map(x=>cap(x[0],x[1])),
      ...writes.map(x=>cap(x[0],x[1],"write"))]};
}
export const CONNECTOR_CATALOG=[
 entry("generic-rest","Generic REST API","application","rest","generic-live",
  "Any JSON REST API: pinned-IP GET sync, normalized assets/events.",
  [["assets","Read assets"],["events","Read events"]],
  [["action","Request an approved write action"]]),
 entry("generic-openapi","Generic OpenAPI","application","openapi","generic-live",
  "Discover operations from an OpenAPI document, then sync via REST.",
  [["discover","Discover operations"],["assets","Read assets"]]),
 entry("generic-webhook","Generic webhook-in","application","webhook","generic-live",
  "Token-authenticated push receiver for normalized assets/events.",
  [["receive","Receive assets/events"]]),
 entry("generic-syslog","Generic syslog","network","syslog","generic-live",
  "RFC3164/5424-style syslog parsing into normalized events; optional UDP receiver.",
  [["receive","Receive events"]]),
 entry("generic-snmp","Generic SNMPv2c device","network","snmp","generic-live",
  "Read system, interfaces, VLANs, ARP and routes from switches, routers, UPS and printers.",
  [["inventory","Read device inventory"],["interfaces","Read interfaces"],
   ["vlans","Read VLANs"],["arp","Read ARP table"],["routes","Read routes"],
   ["topology","Topology hints"]]),
 entry("generic-netconf","Generic NETCONF device","network","netconf","profile-stub",
  "Fixed NETCONF get RPC profiles only. NETCONF transport executor is not bundled yet.",
  [["interfaces","Read interfaces"],["vlans","Read VLANs"],
   ["routes","Read routes"],["topology","Topology hints"]]),
 entry("generic-ssh","Generic SSH host/device","server","ssh","executor-read",
  "Fixed read-only profiles via the isolated SSH/WinRM executor: host-key fingerprint pinning, credential env refs only. Stub-labelled until the executor is configured.",
  [["inventory","Read host inventory"],["services","Read service status"]],
  [["action","Request an approved change"]]),
 // Phase 2 network vendor read adapters: stub-proven against local
 // vendor-shaped servers, not claimed live on a real device yet.
 ...Object.entries(NETWORK_ADAPTERS).map(([key,a])=>entry(key,a.label,
   "network","rest","vendor-read-stub-proven",a.description,
   [["inventory","Read device inventory"],["interfaces","Read interfaces"],
    ["vlans","Read VLANs"],["arp","Read ARP/clients"],["routes","Read routes/gateways"],
    ["topology","Topology hints"]],
   [["action","Request an approved write action"]])),
 // Phase 3 server + security vendor read adapters: stub-proven against
 // local vendor-shaped servers, not claimed live yet. WinRM below runs
 // fixed profiles through the isolated SSH/WinRM executor when configured.
 ...Object.entries(SERVER_SECURITY_ADAPTERS).map(([key,a])=>entry(key,a.label,
   a.category,"rest","vendor-read-stub-proven",a.description,
   [["inventory","Read inventory"],["events","Read security/ops events"],
    ["correlation","Feed log-anomaly correlation"]],
   [["action","Request an approved write action"]])),
 // Phase 4 DevOps + application vendor read adapters: stub-proven
 // against local vendor-shaped servers, not claimed live yet.
 ...Object.entries(DEVOPS_APPS_ADAPTERS).map(([key,a])=>entry(key,a.label,
   a.category,"rest","vendor-read-stub-proven",a.description,
   [["inventory","Read inventory"],["events","Read ops/incident events"],
    ["correlation","Feed log-anomaly correlation"]],
   [["action","Request an approved write action"]])),
 entry("windows-server","Windows Server (WinRM)","server","winrm","executor-read",
  "Fixed WinRM PowerShell read profiles via the isolated SSH/WinRM executor: HTTPS only, explicit NTLM/Basic, credential env refs only. Stub-labelled until the executor is configured.",
  [["inventory","Read host inventory"],["security","Read security posture"]],
  [["action","Request an approved change"]]),
 // Remaining vendor entries: catalogued for planning, usable today only
 // through the generic REST/webhook/syslog/SNMP protocols above.
 ...[["fortinet","Fortinet FortiGate","security"],
  ["palo-alto","Palo Alto PAN-OS","security"],
  ["printer-ups","Printer / UPS / PDU","device"],["ip-camera","IP camera / NVR","device"],
  ["crowdstrike","CrowdStrike Falcon","security"],["defender","Microsoft Defender","security"],
  ["nessus","Tenable / Nessus","security"],["openvas","OpenVAS / Greenbone","security"],
  ["veeam","Veeam Backup","server"],
  ["linear","Linear","application"]]
 .map(([key,label,category])=>entry(key,label,category,"rest","planned-generic-rest",
   "Catalogued roadmap connector. Today: connect through Generic REST, webhook, syslog or SNMP where the tool supports it; vendor-native sync is not claimed yet.",
   [["assets","Read assets (via generic protocol)"],
    ["events","Read events (via generic protocol)"]],
   [["action","Request an approved write action"]]))];
export const SSH_PROFILES={
 "linux-inventory":{label:"Linux inventory",commands:["hostname","uname -a","uptime","df -h","free -m"]},
 "linux-services":{label:"Linux services",commands:["systemctl list-units --type=service --state=running --no-pager"]},
 "network-show":{label:"Network show commands",commands:["show version","show interfaces status","show ip route summary"]},
 ...NETWORK_SSH_PROFILES,...SERVER_SSH_PROFILES};
const catalogByKey=new Map(CONNECTOR_CATALOG.map(x=>[x.key,x]));
const HOST_RE=/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
function cleanHost(v){
  const host=str(v,253).toLowerCase().replace(/^\[|\]$/g,"").replace(/\.$/,"");
  if(!host||(!isIP(host)&&!HOST_RE.test(host)))bad("Enter a valid hostname or IP address");
  return host;
}
function cleanPath(v,dflt="/"){
  const p=str(v,500)||dflt;
  if(!p.startsWith("/")||p.includes("..")||/[\s\\]/.test(p))
    bad("Path must start with / and contain no spaces or ..");
  return p;
}
export function validateConnector(input={}){
  if(input.command||input.shell||input.argv)
    bad("Arbitrary commands are never accepted — choose a fixed read profile");
  const spec=catalogByKey.get(str(input.catalog_key,80));
  if(!spec)bad("Choose a connector from the catalog");
  const name=str(input.name,160);if(!name)bad("Connector name is required");
  const detail={catalog_key:spec.key,category:spec.category,
    protocol:spec.protocol,maturity:spec.maturity,
    owner:str(input.owner,120),environment:str(input.environment,60),
    allow_private:input.allow_private===true,
    interval_minutes:Math.round(clamp(input.interval_minutes,5,1440,60)),
    auth_type:["none","bearer","api-key","basic"].includes(input.auth_type)?
      input.auth_type:(ALL_ADAPTERS[spec.key]?.auth||"none"),
    username:str(input.username,160),
    adapter:ALL_ADAPTERS[spec.key]?spec.key:"",
    site:str(input.site,80)||"default",
    controller_type:["network-controller","unifi-os"].includes(input.controller_type)?
      input.controller_type:"network-controller",
    allow_self_signed:input.allow_self_signed===true,
    zone_id:str(input.zone_id,80),
    scope_ref:str(input.scope_ref,200),
    feed_path:""};
  if(detail.scope_ref&&(!/^[a-z0-9][a-z0-9._\/-]*$/i.test(detail.scope_ref)||
     detail.scope_ref.includes("..")))
    bad("Scope ref: letters, numbers, dot, dash, underscore and slash only");
  if(spec.protocol==="rest"||spec.protocol==="openapi"){
    let u;try{u=new URL(str(input.endpoint,500));}catch{
      bad("Enter a valid endpoint URL, e.g. https://tool.example.com");}
    if(!["http:","https:"].includes(u.protocol))bad("Endpoint must be http or https");
    if(u.username||u.password)bad("URLs with embedded credentials are not allowed");
    detail.endpoint=u.origin;detail.host=cleanHost(u.hostname);
    detail.port=u.port?Number(u.port):(u.protocol==="https:"?443:80);
    if(input.feed_path)detail.feed_path=cleanPath(input.feed_path);
    detail.path=detail.adapter?"/":cleanPath(input.path||u.pathname+u.search,
      spec.protocol==="openapi"?"/openapi.json":"/");
    detail.asset_path=str(input.asset_path,120);
    detail.event_path=str(input.event_path,120);
    if(detail.asset_path&&!/^[a-z0-9_.-]+$/i.test(detail.asset_path))
      bad("Asset path: dotted JSON path only, e.g. data.items");
    if(detail.event_path&&!/^[a-z0-9_.-]+$/i.test(detail.event_path))
      bad("Event path: dotted JSON path only, e.g. data.events");
  }else if(["snmp","ssh","netconf","winrm"].includes(spec.protocol)){
    detail.host=cleanHost(input.host||input.endpoint);
    detail.port=Math.round(clamp(input.port,1,65535,
      spec.protocol==="snmp"?161:spec.protocol==="netconf"?830:
      spec.protocol==="winrm"?5986:22));
    if(spec.protocol==="snmp"){
      detail.snmp_version=str(input.snmp_version,10)||"v2c";
      if(detail.snmp_version!=="v2c")
        bad("Phase 1 supports SNMPv2c read; SNMPv3 is roadmap, not claimed yet");
      detail.oids=["1.3.6.1.2.1.1.1.0","1.3.6.1.2.1.1.5.0",
        "1.3.6.1.2.1.1.3.0","1.3.6.1.2.1.2.1.0"];
    }else if(spec.protocol==="netconf"){
      detail.profile=str(input.profile,60)||"ietf-interfaces";
      if(!NETCONF_PROFILES[detail.profile])
        bad("Choose a fixed NETCONF read profile: "+Object.keys(NETCONF_PROFILES).join(", "));
      if(!detail.username)bad("NETCONF username is required");
      detail.rpc=buildNetconfRpc(detail.profile);
    }else if(spec.protocol==="winrm"||spec.protocol==="ssh"){
      const profiles=spec.protocol==="winrm"?WINRM_PROFILES:SSH_PROFILES;
      detail.profile=str(input.profile,60)||
        (spec.protocol==="winrm"?"windows-inventory":"linux-inventory");
      if(!profiles[detail.profile])
        bad(`Choose a fixed ${spec.protocol==="winrm"?"WinRM":"SSH"} read profile: `+
          Object.keys(profiles).join(", "));
      if(!detail.username)
        bad(`${spec.protocol==="winrm"?"WinRM":"SSH"} username is required`);
      detail.commands=profiles[detail.profile].commands;
      if(input.password||input.token||input.api_key||input.community)
        bad("SSH/WinRM credential values are never accepted by Virgo — set credential_ref to an executor environment variable name");
      detail.credential_ref=str(input.credential_ref,128);
      if(detail.credential_ref&&!/^[A-Z][A-Z0-9_]{2,127}$/.test(detail.credential_ref))
        bad("credential_ref must name an executor environment variable, e.g. SSH_APP_SERVER_KEY");
      if(spec.protocol==="ssh"){
        detail.host_key_fingerprint=str(input.host_key_fingerprint,100);
        if(detail.host_key_fingerprint&&
           !/^SHA256:[A-Za-z0-9+/]{43}=?$/.test(detail.host_key_fingerprint))
          bad("SSH host key fingerprint must look like SHA256:<43 base64 chars>");
      }else{
        if(detail.port===5985)
          bad("WinRM HTTP (5985) is refused; use HTTPS (5986)");
        detail.winrm_auth=str(input.winrm_auth||"ntlm",20).toLowerCase();
        if(!["ntlm","basic"].includes(detail.winrm_auth))
          bad("WinRM auth must be explicitly ntlm or basic");
      }
    }
  }
  const credentials={};
  for(const k of ["token","password","community","api_key"]){
    const v=str(input[k],2000);if(v)credentials[k]=v;
  }
  if(spec.protocol==="snmp"&&!credentials.community&&input.require_credential!==false)
    bad("SNMP community is required (stored sealed, never shown)");
  if(detail.adapter&&detail.auth_type!=="none"&&
     input.require_credential!==false){
    if(detail.auth_type==="basic"&&!detail.username)
      bad(`${spec.label} username is required`);
    if(!credentials.password&&!credentials.token&&!credentials.api_key)
      bad(`${spec.label} credential is required (stored sealed, never shown)`);
  }
  return {name,spec,detail,credentials};
}
const sev=v=>["critical","high","medium","low","info"].includes(str(v,20).toLowerCase())?
  str(v,20).toLowerCase():"info";
export function normalizePayload(payload,detail={}){
  const pick=(obj,path)=>{
    if(!path)return obj;
    return path.split(".").reduce((x,k)=>x&&typeof x==="object"?x[k]:undefined,obj);
  };
  const asList=v=>Array.isArray(v)?v:v&&typeof v==="object"?[v]:[];
  let assets=asList(pick(payload,detail.asset_path)||payload?.assets||payload?.items);
  let events=asList(pick(payload,detail.event_path)||payload?.events||payload?.alerts);
  if(!assets.length&&!events.length&&payload&&typeof payload==="object"&&
     (payload.name||payload.hostname||payload.id))
    assets=[payload];
  const cleanAsset=(a,i)=>({
    external_id:str(a.external_id||a.id||a.uuid||a.hostname||a.name||`asset-${i+1}`,200),
    name:str(a.name||a.hostname||a.title||a.id||`Asset ${i+1}`,240),
    kind:str(a.kind||a.type||a.category||"asset",80),
    address:str(a.address||a.ip||a.hostname||a.url||a.endpoint,300),
    status:str(a.status||a.state||a.health||"unknown",60).toLowerCase(),
    detail:{vendor:str(a.vendor,120),model:str(a.model,120),
      version:str(a.version,80),owner:str(a.owner,120),
      environment:str(a.environment,60),
      description:str(a.description,400)}});
  const cleanEvent=(e,i)=>({
    external_id:str(e.external_id||e.id||e.fingerprint||
      `${str(e.title||e.name||"event",80)}-${i+1}`,200),
    severity:sev(e.severity||e.level),
    title:str(e.title||e.name||e.summary||"Connector event",240),
    summary:str(e.summary||e.description||e.message||"",1000),
    detail:{asset:str(e.asset||e.hostname||e.host,200),
      source:str(e.source,120),status:str(e.status,60)}});
  return {assets:assets.slice(0,500).map(cleanAsset),
    events:events.slice(0,500).map(cleanEvent)};
}
export function parseSyslog(line){
  const raw=str(line,4000);if(!raw)bad("Syslog line is required");
  let pri=null,rest=raw;
  const m=raw.match(/^<(\d{1,3})>(.*)$/);
  if(m){pri=Number(m[1]);rest=m[2];}
  // RFC5424: VERSION TIMESTAMP HOST APP PROCID MSGID SD MSG
  let host="",app="",message=rest,when=null;
  const rfc=rest.match(/^1\s+(\S+)\s+(\S+)\s+(\S+)\s+\S+\s+\S+\s+(?:-|\[.*?\])\s*(.*)$/);
  if(rfc){when=rfc[1];host=rfc[2];app=rfc[3];message=rfc[4];}
  else{
    const old=rest.match(/^(?:\w{3}\s+\d+\s+[\d:]+)\s+(\S+)\s+([^:\s]+)(?:\[\d+\])?:\s*(.*)$/);
    if(old){host=old[1];app=old[2];message=old[3];}
  }
  const severityNum=pri==null?6:pri%8;
  const severity=severityNum<=2?"critical":severityNum===3?"high":
    severityNum===4?"medium":severityNum===5?"low":"info";
  return {external_id:createHash("sha256").update(raw).digest("hex").slice(0,24),
    severity,title:str(`${app||"syslog"}${host?" on "+host:""}`,240),
    summary:str(message,1000),
    detail:{host,app,facility:pri==null?null:Math.floor(pri/8),
      severity_code:severityNum,when,source:"syslog"}};
}
export async function resolveChecked(host,allowPrivate,resolve=lookup){
  if(host==="169.254.169.254"||host.startsWith("169.254.")||
     host.toLowerCase().startsWith("fe80"))
    bad("Link-local/metadata addresses are always refused");
  const records=isIP(host)?[{address:host}]:
    await resolve(host,{all:true,verbatim:true})
      .catch(e=>bad(`DNS lookup failed for ${host}: ${e.code||e.message}`));
  const addresses=[...new Set(records.map(r=>r.address))];
  if(!addresses.length)bad(`DNS lookup returned no addresses for ${host}`);
  for(const ip of addresses){
    if(ip.startsWith("169.254.")||ip.toLowerCase().startsWith("fe80"))
      bad(`${host} resolves to link-local/metadata ${ip} — refused`);
    if(isPrivateIp(ip)&&!allowPrivate)
      bad(`${host} resolves to private/reserved ${ip}; enable explicit private-network opt-in for this connector if that is intended`);
  }
  return addresses.find(a=>isIPv4(a))||addresses[0];
}
export async function fetchPinnedRequest(detail,credentials={},opts={}){
  const ip=await resolveChecked(detail.host,detail.allow_private,opts.resolve);
  const secure=detail.endpoint.startsWith("https:");
  const headers={host:new URL(detail.endpoint).host,accept:"application/json",
    "user-agent":"Virgo-ConnectorHub/1.0",...(opts.headers||{})};
  const auth=opts.auth||detail.auth_type;
  if(auth==="bearer"&&(credentials.token||credentials.api_key))
    headers.authorization=`Bearer ${credentials.token||credentials.api_key}`;
  if(auth==="api-key"&&(credentials.api_key||credentials.token))
    headers["x-api-key"]=credentials.api_key||credentials.token;
  if(auth==="basic"&&(credentials.password||credentials.token))
    headers.authorization="Basic "+Buffer.from(
      `${detail.username}:${credentials.password||credentials.token}`).toString("base64");
  let body=null;
  if(opts.body!==undefined){body=JSON.stringify(opts.body);
    headers["content-type"]="application/json";
    headers["content-length"]=Buffer.byteLength(body);}
  return await new Promise((resolve,reject)=>{
    const req=(secure?https:http).request({host:ip,port:detail.port,
      path:opts.path||detail.path,method:opts.method||"GET",headers,
      timeout:opts.timeout||10000,
      servername:secure&&!isIP(detail.host)?detail.host:undefined,
      rejectUnauthorized:!detail.allow_self_signed},resp=>{
      let text="",size=0;
      resp.on("data",c=>{size+=c.length;if(size<=1048576)text+=c;});
      resp.on("end",()=>{
        if(resp.statusCode<200||resp.statusCode>=300)
          return reject(Object.assign(
            Error(`Connector endpoint returned HTTP ${resp.statusCode}`),
            {status:502,public:true}));
        let json=null;
        if(text){try{json=JSON.parse(text);}catch{
          return reject(Object.assign(Error("Connector endpoint did not return JSON"),
            {status:502,public:true}));}}
        resolve({json,text,headers:resp.headers,ip,
          status_code:resp.statusCode,bytes:size});
      });
    });
    req.once("timeout",()=>{req.destroy();
      reject(Object.assign(Error("Connector request timed out"),{status:502,public:true}));});
    req.once("error",e=>reject(Object.assign(
      Error(`Connector request failed: ${e.code||e.message}`),
      {status:502,public:true})));
    if(body)req.write(body);
    req.end();
  });
}
export async function fetchPinned(detail,credentials={},opts={}){
  return fetchPinnedRequest(detail,credentials,opts);
}
// --- Minimal SNMPv2c GET (read-only, fixed OIDs) ---------------------
function berLen(n){if(n<128)return Buffer.from([n]);
  const b=[];while(n){b.unshift(n&255);n>>=8;}return Buffer.from([128|b.length,...b]);}
function tlv(tag,val){return Buffer.concat([Buffer.from([tag]),berLen(val.length),val]);}
function berInt(n){let b=[];do{b.unshift(n&255);n>>=8;}while(n);
  if(b[0]&128)b.unshift(0);return tlv(2,Buffer.from(b));}
function berOid(oid){const p=oid.split(".").map(Number);
  const out=[p[0]*40+p[1]];
  for(const v of p.slice(2)){const stack=[v&127];let x=v>>7;
    while(x){stack.unshift((x&127)|128);x>>=7;}out.push(...stack);}
  return tlv(6,Buffer.from(out));}
export function snmpGetPacket(community,oids,requestId=1,pduTag=0xa0){
  const vars=tlv(0x30,Buffer.concat(oids.map(o=>
    tlv(0x30,Buffer.concat([berOid(o),Buffer.from([5,0])])))));
  const pdu=tlv(pduTag,Buffer.concat([berInt(requestId),berInt(0),berInt(0),vars]));
  return tlv(0x30,Buffer.concat([berInt(1),
    tlv(4,Buffer.from(community)),pdu]));
}
function readTlv(buf,off){
  const tag=buf[off];let len=buf[off+1],head=2;
  if(len&128){const n=len&127;len=0;
    for(let i=0;i<n;i++)len=(len<<8)|buf[off+2+i];head=2+n;}
  return {tag,value:buf.subarray(off+head,off+head+len),next:off+head+len};
}
export function parseSnmpResponse(buf){
  const top=readTlv(buf,0);let off=0;
  const version=readTlv(top.value,off);off=version.next;
  const community=readTlv(top.value,off);off=community.next;
  const pdu=readTlv(top.value,off);
  let p=0;const rid=readTlv(pdu.value,p);p=rid.next;
  const err=readTlv(pdu.value,p);p=err.next;
  const errIdx=readTlv(pdu.value,p);p=errIdx.next;
  const list=readTlv(pdu.value,p);
  const out=[];let q=0;
  while(q<list.value.length){
    const vb=readTlv(list.value,q);q=vb.next;
    const oidT=readTlv(vb.value,0),val=readTlv(vb.value,oidT.next);
    const bytes=[...oidT.value];
    const oid=[Math.floor(bytes[0]/40),bytes[0]%40];
    let cur=0;for(const b of bytes.slice(1)){cur=(cur<<7)|(b&127);
      if(!(b&128)){oid.push(cur);cur=0;}}
    let value;
    if(val.tag===4){
      const printable=val.value.length&&[...val.value].every(b=>b>=32&&b<127);
      value=printable?val.value.toString("utf8"):
        [...val.value].map(b=>b.toString(16).padStart(2,"0")).join(":");
    }else if(val.tag===0x40)value=[...val.value].join(".");
    else if([2,0x41,0x42,0x43,0x46].includes(val.tag)){
      value=0;for(const b of val.value)value=(value<<8)|b;
    }else if([0x80,0x81,0x82].includes(val.tag))value=null;
    else value=val.value.toString("hex");
    out.push({oid:oid.join("."),value});
  }
  return out;
}
export async function snmpExchange(detail,credentials,packet,opts={}){
  const ip=await resolveChecked(detail.host,detail.allow_private,opts.resolve);
  if(opts.transport)return {ip,values:parseSnmpResponse(await opts.transport(packet,ip))};
  const socket=dgram.createSocket(isIPv4(ip)?"udp4":"udp6");
  try{
    return await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Object.assign(
        Error("SNMP read timed out"),{status:502,public:true})),opts.timeout||5000);
      socket.once("message",msg=>{clearTimeout(timer);
        try{resolve({ip,values:parseSnmpResponse(msg)});}
        catch(e){reject(Object.assign(Error("Invalid SNMP response"),
          {status:502,public:true}));}});
      socket.once("error",e=>{clearTimeout(timer);reject(Object.assign(
        Error(`SNMP socket failed: ${e.code||e.message}`),
        {status:502,public:true}));});
      socket.send(packet,detail.port,ip,e=>{
        if(e){clearTimeout(timer);reject(Object.assign(
          Error(`SNMP send failed: ${e.code||e.message}`),
          {status:502,public:true}));}});
    });
  }finally{socket.close();}
}
export async function snmpWalk(detail,credentials,baseOid,opts={}){
  const rows=[];let cursor=baseOid;
  const max=Math.min(300,Math.max(1,opts.max||200));
  for(let i=0;i<max;i++){
    const r=await snmpExchange(detail,credentials,
      snmpGetPacket(credentials.community||"public",[cursor],
        (Date.now()+i)%100000,0xa1),opts);
    const v=r.values[0];
    if(!v||v.value===null||!(v.oid===baseOid||v.oid.startsWith(baseOid+".")))break;
    rows.push({oid:v.oid,index:v.oid.slice(baseOid.length+1),value:v.value});
    if(v.oid===cursor)break;
    cursor=v.oid;
  }
  return rows;
}
export const SNMP_TABLES={
 ifDescr:"1.3.6.1.2.1.2.2.1.2",ifSpeed:"1.3.6.1.2.1.2.2.1.5",
 ifPhysAddress:"1.3.6.1.2.1.2.2.1.6",ifAdminStatus:"1.3.6.1.2.1.2.2.1.7",
 ifOperStatus:"1.3.6.1.2.1.2.2.1.8",
 ipAdEntAddr:"1.3.6.1.2.1.4.20.1.1",ipAdEntIfIndex:"1.3.6.1.2.1.4.20.1.2",
 dot1qVlanStaticName:"1.3.6.1.2.1.17.7.1.4.3.1.1",
 ipNetToMediaIfIndex:"1.3.6.1.2.1.4.22.1.1",
 ipNetToMediaPhysAddress:"1.3.6.1.2.1.4.22.1.2",
 ipNetToMediaNetAddress:"1.3.6.1.2.1.4.22.1.3",
 ipRouteDest:"1.3.6.1.2.1.4.21.1.1",ipRouteIfIndex:"1.3.6.1.2.1.4.21.1.2",
 ipRouteNextHop:"1.3.6.1.2.1.4.21.1.7",ipRouteType:"1.3.6.1.2.1.4.21.1.8"};
export async function snmpRead(detail,credentials,opts={}){
  const systemPacket=snmpGetPacket(credentials.community||"public",
    detail.oids||["1.3.6.1.2.1.1.1.0","1.3.6.1.2.1.1.5.0",
      "1.3.6.1.2.1.1.3.0","1.3.6.1.2.1.2.1.0"],Date.now()%100000);
  const first=await snmpExchange(detail,credentials,systemPacket,opts);
  if(opts.systemOnly)return first;
  const tables={};
  for(const [name,oid] of Object.entries(SNMP_TABLES)){
    try{tables[name]=await snmpWalk(detail,credentials,oid,
      {...opts,timeout:opts.timeout||3000});}
    catch{tables[name]=[];}
  }
  return {...first,tables};
}
export function sampleConnectorData(){
  return [
   {catalog_key:"generic-snmp",name:"core-switch-01",host:"192.0.2.10",
    category:"network",status:"sample",proof:"stub",
    assets:[{external_id:"sw1",name:"core-switch-01",kind:"switch",
      address:"192.0.2.10",status:"up",
      detail:{vendor:"Example",model:"Switch 48p",version:"1.0"}}],
    events:[{external_id:"sw1-up",severity:"info",title:"Switch reachable",
      summary:"Sample SNMP inventory (stub, not a live device).",detail:{}}]},
   {catalog_key:"crowdstrike",name:"endpoint-security",category:"security",
    status:"sample",proof:"stub",
    assets:[{external_id:"ws1",name:"workstation-01",kind:"endpoint",
      address:"192.0.2.21",status:"protected",detail:{vendor:"Example EDR"}}],
    events:[{external_id:"edr1",severity:"high",
      title:"Suspicious process blocked",
      summary:"Sample security event for ARTEX finding import.",detail:{}}]},
   {catalog_key:"generic-ssh",name:"app-server-01",host:"192.0.2.30",
    category:"server",status:"sample",proof:"stub",
    assets:[{external_id:"srv1",name:"app-server-01",kind:"server",
      address:"192.0.2.30",status:"unknown",detail:{}}],events:[]},
   {catalog_key:"github-actions",name:"ci-pipelines",category:"devops",
    status:"sample",proof:"stub",
    assets:[{external_id:"repo1",name:"virgoai-platform",kind:"repository",
      address:"github.com",status:"active",detail:{}}],
    events:[{external_id:"ci1",severity:"info",title:"CI green",
      summary:"Sample DevOps event.",detail:{}}]},
   {catalog_key:"generic-rest",name:"business-app",category:"application",
    status:"sample",proof:"stub",
    assets:[{external_id:"app1",name:"checkout-api",kind:"application",
      address:"app.example.com",status:"up",detail:{}}],events:[]},
   {catalog_key:"printer-ups",name:"office-ups",category:"device",
    status:"sample",proof:"stub",
    assets:[{external_id:"ups1",name:"office-ups",kind:"ups",
      address:"192.0.2.40",status:"on-line",detail:{}}],events:[]}];
}
const hashToken=v=>createHash("sha256").update(v).digest("hex");
export function sshWinrmExecutorConfigured(env=process.env){
  return Boolean(env.SSH_WINRM_EXECUTOR_URL&&env.SSH_WINRM_EXECUTOR_TOKEN);
}
export function normalizeSshWinrmResult(detail,result={}){
  const commands=Array.isArray(result.commands)?result.commands.slice(0,20):[];
  const failed=commands.filter(c=>c.exit_code!==0&&c.exit_code!=null).length;
  const output=str(result.output||commands.map(c=>
    `${c.command}\n${c.stdout||""}${c.stderr?`\n[stderr] ${c.stderr}`:""}`)
    .join("\n"),8000);
  const label=detail.protocol==="winrm"?"WinRM":"SSH";
  return {assets:[{external_id:detail.host,name:detail.name||detail.host,
    kind:detail.protocol==="winrm"?"windows-server":"host",
    address:detail.host,status:failed?"degraded":"up",
    detail:{adapter:detail.protocol==="winrm"?"windows-server":"generic-ssh",
      proof:"live-read",
      server:{profile:detail.profile,executor:"ssh-winrm-executor",
        executor_version:executorIdentity(result).version,
        executor_image_digest:executorIdentity(result).image_digest,
        auth:str(result.auth,40),commands:commands.length,failed,
        host_key_fingerprint:str(result.host_key_fingerprint,100),
        output_excerpt:output.slice(0,4000),
        counts:{commands:commands.length,failed}}}}],
   events:[{external_id:`${detail.protocol}-read:${detail.profile}`,
     severity:failed?"medium":"info",
     title:`${label} ${detail.profile} read ${failed?"degraded":"complete"}`,
     summary:str(`${many(commands.length, "fixed read command(s)")} via isolated executor, `+
       `${many(failed, "non-zero exit(s)")}. ${output.split("\n").filter(Boolean)[1]||""}`,1000),
     detail:{asset:detail.host,service:detail.protocol,
       profile:detail.profile,proof:"live-read"}}],
   note:`${label} live-read via isolated executor: profile ${detail.profile}, `+
     `${many(commands.length, "command(s)")}, ${failed} failed`};
}
export async function dispatchSshWinrm(detail,opts={}){
  const env=opts.env||process.env;
  const urlText=opts.url||env.SSH_WINRM_EXECUTOR_URL;
  const token=opts.token||env.SSH_WINRM_EXECUTOR_TOKEN;
  if(!urlText||!token)
    bad("SSH/WinRM executor is not configured (SSH_WINRM_EXECUTOR_URL/TOKEN)");
  let url;try{url=assertExecutorUrl(urlText,{
    name:"SSH_WINRM_EXECUTOR_URL",env,
    insecureVar:"SSH_WINRM_EXECUTOR_ALLOW_INSECURE_HTTP"});}
  catch(e){bad(e.message);}
  const resolvedIp=await resolveChecked(detail.host,detail.allow_private,
    opts.resolve);
  const job={protocol:detail.protocol,profile:detail.profile,
    host:detail.host,port:detail.port,username:detail.username,
    credential_ref:detail.credential_ref,resolved_ip:resolvedIp,
    allow_private:detail.allow_private===true,
    allow_self_signed:detail.allow_self_signed===true,
    timeout_seconds:60,max_output_bytes:16384,
    ...(detail.protocol==="ssh"?
      {host_key_fingerprint:detail.host_key_fingerprint}:
      {winrm_auth:detail.winrm_auth||"ntlm"})};
  const fetchImpl=opts.fetch||fetch;
  const resp=await fetchImpl(new URL("/v1/run",url),{method:"POST",
    headers:{"content-type":"application/json",
      authorization:`Bearer ${token}`},
    body:JSON.stringify(job),
    signal:AbortSignal.timeout(75000)}).catch(e=>{
      throw Object.assign(
        Error(`SSH/WinRM executor unreachable: ${e.cause?.code||e.message}`),
        {status:502,public:true});});
  const data=await resp.json().catch(()=>({}));
  if(!resp.ok)throw Object.assign(
    Error(`SSH/WinRM executor refused: ${str(data.error||resp.status,500)}`),
    {status:502,public:true});
  if(data.proof!=="live-read"||data.executed!==true)
    throw Object.assign(Error("SSH/WinRM executor returned no live-read proof"),
      {status:502,public:true});
  return normalizeSshWinrmResult(detail,data);
}
export function installConnectorHub(app,{one,rows,allow,check,event,origin=""}){
  const base="/api/operations/connectors";
  const key=loadKey(process.env.SETTINGS_KEY);
  const aad=(team,name)=>`connector:${team}:${name}`;
  async function storeNormalized(team,instance,{assets,events}){
    for(const a of assets)
      await one(`insert into connector_assets(team,instance_id,external_id,name,kind,address,status,detail)
        values($1,$2,$3,$4,$5,$6,$7,$8)
        on conflict(instance_id,external_id) do update set
        name=excluded.name,kind=excluded.kind,address=excluded.address,
        status=excluded.status,detail=excluded.detail,last_seen=now()
        returning id`,team,instance.id,a.external_id,a.name,a.kind,
        a.address,a.status,JSON.stringify(a.detail||{}));
    for(const e of events)
      await one(`insert into connector_events(team,instance_id,external_id,severity,title,summary,detail)
        values($1,$2,$3,$4,$5,$6,$7)
        on conflict(instance_id,external_id) do update set
        severity=excluded.severity,title=excluded.title,
        summary=excluded.summary,detail=excluded.detail,occurred_at=now()
        returning id`,team,instance.id,e.external_id,e.severity,e.title,
        e.summary,JSON.stringify(e.detail||{}));
    return {assets:assets.length,events:events.length};
  }
  async function state(team){
    const [instances,assets,events,actions,engagements]=await Promise.all([
      rows("select * from connector_instances where team=$1 order by id desc limit 200",team).catch(()=>[]),
      rows("select * from connector_assets where team=$1 order by last_seen desc limit 300",team).catch(()=>[]),
      rows("select * from connector_events where team=$1 order by occurred_at desc limit 200",team).catch(()=>[]),
      rows("select * from connector_actions where team=$1 order by id desc limit 100",team).catch(()=>[]),
      rows("select id,name,status,scope from pentest_engagements where team=$1 order by id desc limit 50",team).catch(()=>[])]);
    const list=instances.map(x=>{const d={...x.detail};
      delete d.webhook_hash;
      return {id:Number(x.id),name:x.name,catalog_key:x.catalog_key,
        category:x.category,protocol:x.protocol,status:x.status,detail:d,
        has_credentials:!!x.credential_sealed,last_status:x.last_status,
        last_error:x.last_error,last_sync_at:x.last_sync_at,
        next_sync_at:x.next_sync_at,created_at:x.created_at};});
    const byCat={};for(const c of CATEGORIES)
      byCat[c]=list.filter(x=>x.category===c&&x.status!=="archived").length;
    return {catalog:CONNECTOR_CATALOG,categories:CATEGORIES,
      ssh_profiles:Object.entries(SSH_PROFILES).map(([id,v])=>({id,...v})),
      netconf_profiles:Object.entries(NETCONF_PROFILES).map(([id,v])=>({id,...v})),
      network_adapters:Object.entries(NETWORK_ADAPTERS).map(([id,v])=>({id,...v})),
      server_security_adapters:Object.entries(SERVER_SECURITY_ADAPTERS)
        .map(([id,v])=>({id,...v})),
      devops_apps_adapters:Object.entries(DEVOPS_APPS_ADAPTERS)
        .map(([id,v])=>({id,...v})),
      winrm_profiles:Object.entries(WINRM_PROFILES).map(([id,v])=>({id,...v})),
      instances:list,assets:assets.map(a=>({...a,id:Number(a.id),
        instance_id:Number(a.instance_id)})),
      events:events.map(e=>({...e,id:Number(e.id),
        instance_id:Number(e.instance_id)})),
      actions:actions.map(a=>({...a,id:Number(a.id),
        instance_id:Number(a.instance_id)})),
      engagements:engagements.map(e=>({id:Number(e.id),name:e.name,status:e.status})),
      encryption_available:!!key,
      ssh_winrm_executor_configured:sshWinrmExecutorConfigured(),
      admin:false,origin,
      summary:{instances:list.filter(x=>x.status!=="archived").length,
        healthy:list.filter(x=>x.last_status==="ok").length,
        assets:assets.length,events:events.length,
        pending_actions:actions.filter(a=>a.status==="pending").length,
        network:list.filter(x=>x.category==="network"&&x.status!=="archived").length,
        server:list.filter(x=>x.category==="server"&&x.status!=="archived").length,
        security:list.filter(x=>x.category==="security"&&x.status!=="archived").length,
        devops:list.filter(x=>x.category==="devops"&&x.status!=="archived").length,
        application:list.filter(x=>x.category==="application"&&x.status!=="archived").length,
        security_events:events.filter(e=>
          ["critical","high"].includes(e.severity)).length,
        topology_hints:assets.reduce((n,a)=>n+(a.detail?.network?.topology?.length||0),0),
        by_category:byCat}};
  }
  async function syncInstance(row,actor="scheduler"){
    const detail=row.detail;let result,proof="live";
    try{
      if(detail.adapter){
        const creds=row.credential_sealed&&key?
          open(key,row.credential_sealed,aad(row.team,row.name)):{};
        const request=(path,opts={})=>fetchPinnedRequest(detail,creds,{...opts,path});
        result=NETWORK_ADAPTERS[detail.adapter]?
          await syncNetworkAdapter(detail,creds,request):
          SERVER_SECURITY_ADAPTERS[detail.adapter]?
          await syncServerSecurityAdapter(detail,creds,request):
          await syncDevOpsAppsAdapter(detail,creds,request);
        proof="live-read";
      }else if(detail.protocol==="rest"){
        const creds=row.credential_sealed&&key?
          open(key,row.credential_sealed,aad(row.team,row.name)):{};
        const r=await fetchPinned(detail,creds);
        result=normalizePayload(r.json,detail);
        result.note=`REST sync via pinned IP ${r.ip}, HTTP ${r.status_code}`;
      }else if(detail.protocol==="openapi"){
        const creds=row.credential_sealed&&key?
          open(key,row.credential_sealed,aad(row.team,row.name)):{};
        const r=await fetchPinned(detail,creds);
        const paths=r.json.paths||{};
        const assets=Object.entries(paths).slice(0,200).map(([p,ops])=>({
          external_id:p,name:p,kind:"api-operation",
          address:detail.endpoint+p,status:"documented",
          detail:{description:Object.keys(ops||{}).join(", ").toUpperCase()}}));
        result={assets,events:[{external_id:"openapi-discovered",
          severity:"info",title:`OpenAPI discovered: ${r.json.info?.title||row.name}`,
          summary:`${many(assets.length, "documented path(s)")}, version ${r.json.info?.version||"unknown"}.`,
          detail:{}}],note:"OpenAPI discovery via pinned IP "+r.ip};
      }else if(detail.protocol==="snmp"){
        const creds=row.credential_sealed&&key?
          open(key,row.credential_sealed,aad(row.team,row.name)):{};
        const r=await snmpRead(detail,creds);
        const get=oid=>r.values.find(v=>v.oid===oid)?.value;
        result=normalizeSnmpTables(detail,{
          sysDescr:String(get("1.3.6.1.2.1.1.1.0")||""),
          sysName:String(get("1.3.6.1.2.1.1.5.0")||row.name)},r.tables||{});
        result.note=`SNMPv2c read from ${r.ip}: ${result.note}`;
            }else if(detail.protocol==="netconf"){
        proof="stub";
        result={assets:[{external_id:detail.host,name:row.name,
          kind:"network-device",address:detail.host,status:"unknown",
          detail:{adapter:"generic-netconf",proof:"profile-stub",
            network:{interfaces:[],vlans:[],arp:[],routes:[],topology:[]}}}],
          events:[{external_id:"netconf-profile-validated",severity:"info",
            title:"NETCONF fixed profile validated",
            summary:`Profile ${detail.profile}. Transport executor not bundled yet — no RPC was sent.`,
            detail:{rpc:detail.rpc||buildNetconfRpc(detail.profile)}}],
          note:"NETCONF profile validated; transport not executed (stub)"};
      }else if(detail.protocol==="ssh"||detail.protocol==="winrm"){
        const label=detail.protocol==="winrm"?"WinRM":"SSH";
        const missing=!sshWinrmExecutorConfigured()?
          "isolated SSH/WinRM executor is not configured (SSH_WINRM_EXECUTOR_URL/TOKEN)":
          !detail.credential_ref?
          "credential_ref is not set on this connector":
          detail.protocol==="ssh"&&!detail.host_key_fingerprint?
          "SSH host key fingerprint is not pinned on this connector":"";
        if(missing){
          proof="stub";
          result={assets:[{external_id:detail.host,name:row.name,
            kind:detail.protocol==="winrm"?"windows-server":"host",
            address:detail.host,status:"unknown",
            detail:{proof:"stub",server:{profile:detail.profile}}}],
            events:[{external_id:`${detail.protocol}-profile-validated`,
              severity:"info",title:`${label} fixed profile validated`,
              summary:`Profile ${detail.profile} (${(detail.commands||[]).join("; ")}). `+
                `Nothing was executed: ${missing}.`,
              detail:{proof:"stub"}}],
            note:`${label} profile validated; not executed (stub): ${missing}`};
        }else{
          const prov=await verifyDispatchProvenance({one,rows},row.team,"ssh_winrm",{via:"connector-sync"});
          if(!prov.allowed)bad("Executor provenance blocked dispatch: "+prov.reason);
          result=await dispatchSshWinrm({...detail,name:row.name});
          proof="live-read";
        }
      }else if(detail.protocol==="webhook"){
        proof="waiting";
        result={assets:[],events:[],note:"Waiting for token-authenticated webhook deliveries"};
      }else if(detail.protocol==="syslog"){
        proof="waiting";
        result={assets:[],events:[],note:"Waiting for syslog ingest/receiver deliveries"};
      }else bad("Unsupported connector protocol");
      const counts=await storeNormalized(row.team,row,result);
      await one(`update connector_instances set last_status='ok',last_error=null,
        last_sync_at=now(),next_sync_at=now()+($2||' minutes')::interval,
        detail=detail||$3::jsonb,updated_at=now() where id=$1 returning id`,
        row.id,String(detail.interval_minutes||60),
        JSON.stringify({proof,last_note:result.note||""}));
      return {ok:true,proof,...counts,note:result.note};
    }catch(e){
      await one(`update connector_instances set last_status='error',
        last_error=$2,last_sync_at=now(),
        next_sync_at=now()+($3||' minutes')::interval,updated_at=now()
        where id=$1 returning id`,row.id,str(e.message,500),
        String(detail.interval_minutes||60)).catch(()=>null);
      throw e;
    }
  }
  // Background scheduler: atomic claim by advancing next_sync_at.
  let timer=null;
  async function tick(){
    const protocols=sshWinrmExecutorConfigured()?
      "'rest','openapi','snmp','ssh','winrm'":"'rest','openapi','snmp'";
    const due=await rows(`update connector_instances
      set next_sync_at=now()+(coalesce((detail->>'interval_minutes')::int,60)||' minutes')::interval
      where id in (select id from connector_instances
        where status='active' and protocol in (${protocols})
        and coalesce(next_sync_at,now())<=now() order by next_sync_at limit 10
        for update skip locked) returning *`).catch(()=>[]);
    for(const row of due)await syncInstance(row).catch(()=>{});
  }
  if(Number(process.env.CONNECTOR_INTERVAL_MS)!==0){
    timer=setInterval(()=>tick().catch(()=>{}),
      Math.max(30000,Number(process.env.CONNECTOR_INTERVAL_MS)||60000));
    timer.unref?.();
  }
  // Optional syslog UDP receiver, bound to one configured instance.
  if(process.env.CONNECTOR_SYSLOG_PORT&&process.env.CONNECTOR_SYSLOG_INSTANCE_ID){
    const sock=dgram.createSocket("udp4");
    sock.on("message",async msg=>{
      try{
        const inst=await one("select * from connector_instances where id=$1 and protocol='syslog' and status='active'",
          Number(process.env.CONNECTOR_SYSLOG_INSTANCE_ID));
        if(inst)await storeNormalized(inst.team,inst,
          {assets:[],events:[parseSyslog(msg.toString("utf8"))]});
      }catch{}
    });
    sock.bind(Number(process.env.CONNECTOR_SYSLOG_PORT));
    sock.unref?.();
  }
  app.get(base,allow("Operations"),async(req,res)=>{
    const s=await state(req.user.team);s.admin=req.user.role==="admin";
    res.json(s);
  });
  app.post(base,allow("Operations"),async(req,res)=>{
    const team=req.user.team,action=req.body?.action;
    const reply=async(extra={},status=200)=>{const s=await state(team);
      s.admin=req.user.role==="admin";return res.status(status).json({...extra,...s});};
    const admin=()=>check(req.user.role==="admin","Administrator access required",403);
    if(action==="sample"){
      admin();
      for(const s of sampleConnectorData()){
        const spec=catalogByKey.get(s.catalog_key);
        const row=await one(`insert into connector_instances(team,name,catalog_key,category,protocol,status,detail,last_status,last_sync_at,created_by)
          values($1,$2,$3,$4,$5,'active',$6,'ok',now(),$7)
          on conflict(team,name) do update set last_status='ok',last_sync_at=now()
          returning *`,team,s.name,s.catalog_key,s.category,spec.protocol,
          JSON.stringify({catalog_key:s.catalog_key,category:s.category,
            protocol:spec.protocol,maturity:spec.maturity,proof:"stub",
            host:s.host||"",allow_private:false,interval_minutes:60,
            last_note:"Sample data (stub, not a live tool)"}),req.user.id);
        await storeNormalized(team,row,s);
      }
      await event(req,"Operations","Connector Hub sample loaded (stub data, six categories)");
      return reply({created:6},201);
    }
    if(action==="sample_network"){
      admin();
      const samples=sampleNetworkData();
      for(const s of samples){
        const spec=catalogByKey.get(s.catalog_key);
        const row=await one(`insert into connector_instances(team,name,catalog_key,category,protocol,status,detail,last_status,last_sync_at,created_by)
          values($1,$2,$3,$4,$5,'active',$6,'ok',now(),$7)
          on conflict(team,name) do update set last_status='ok',last_sync_at=now(),
          detail=excluded.detail returning *`,team,s.name,s.catalog_key,
          s.category,spec.protocol,JSON.stringify({catalog_key:s.catalog_key,
            category:s.category,protocol:spec.protocol,maturity:spec.maturity,
            adapter:s.catalog_key,proof:"stub",host:s.host,allow_private:false,
            interval_minutes:60,last_note:"Network sample data (stub, not a live device)"}),
          req.user.id);
        await storeNormalized(team,row,s);
      }
      await event(req,"Operations","Connector network sample loaded (stub data, six vendor adapters)");
      return reply({created:samples.length},201);
    }
    if(action==="sample_server_security"){
      admin();
      const samples=sampleServerSecurityData();
      for(const s of samples){
        const spec=catalogByKey.get(s.catalog_key);
        const row=await one(`insert into connector_instances(team,name,catalog_key,category,protocol,status,detail,last_status,last_sync_at,created_by)
          values($1,$2,$3,$4,$5,'active',$6,'ok',now(),$7)
          on conflict(team,name) do update set last_status='ok',last_sync_at=now(),
          detail=excluded.detail returning *`,team,s.name,s.catalog_key,
          s.category,spec.protocol,JSON.stringify({catalog_key:s.catalog_key,
            category:s.category,protocol:spec.protocol,maturity:spec.maturity,
            adapter:s.catalog_key,proof:"stub",host:s.host,allow_private:false,
            interval_minutes:60,last_note:"Server/security sample data (stub, not a live system)"}),
          req.user.id);
        await storeNormalized(team,row,s);
      }
      await event(req,"Operations","Connector server/security sample loaded (stub data, fifteen adapters)");
      return reply({created:samples.length},201);
    }
    if(action==="sample_devops_apps"){
      admin();
      const samples=sampleDevOpsAppsData();
      for(const s of samples){
        const spec=catalogByKey.get(s.catalog_key);
        const row=await one(`insert into connector_instances(team,name,catalog_key,category,protocol,status,detail,last_status,last_sync_at,created_by)
          values($1,$2,$3,$4,$5,'active',$6,'ok',now(),$7)
          on conflict(team,name) do update set last_status='ok',last_sync_at=now(),
          detail=excluded.detail returning *`,team,s.name,s.catalog_key,
          s.category,spec.protocol,JSON.stringify({catalog_key:s.catalog_key,
            category:s.category,protocol:spec.protocol,maturity:spec.maturity,
            adapter:s.catalog_key,proof:"stub",host:s.host,allow_private:false,
            interval_minutes:60,last_note:"DevOps/apps sample data (stub, not a live system)"}),
          req.user.id);
        await storeNormalized(team,row,s);
      }
      await event(req,"Operations","Connector DevOps/apps sample loaded (stub data, nineteen adapters)");
      return reply({created:samples.length},201);
    }
    if(action==="create"){
      admin();
      const {name,spec,detail,credentials}=validateConnector(req.body||{});
      if(Object.keys(credentials).length&&!key)
        bad("Set SETTINGS_KEY on the server before saving connector credentials");
      let webhookToken=null;
      if(spec.protocol==="webhook"){
        webhookToken="virgo_conn_"+randomBytes(32).toString("hex");
        detail.webhook_hash=hashToken(webhookToken);
      }
      const row=await one(`insert into connector_instances(team,name,catalog_key,category,protocol,status,detail,credential_sealed,credential_key_id,next_sync_at,created_by)
        values($1,$2,$3,$4,$5,'active',$6,$7,$8,now(),$9) returning *`,
        team,name,spec.key,spec.category,spec.protocol,JSON.stringify(detail),
        Object.keys(credentials).length?seal(key,credentials,aad(team,name)):null,
        Object.keys(credentials).length?key.id:null,req.user.id)
        .catch(e=>{if(/unique|duplicate/i.test(e.message))
          bad("A connector with that name already exists");throw e;});
      await event(req,"Operations",
        `Connector "${name}" created (${spec.label}, ${spec.category}/${spec.protocol}, `+
        `${spec.maturity}, read-only default${detail.allow_private?", private-network opt-in":""})`);
      return reply({created:1,id:Number(row.id),
        webhook_token:webhookToken,
        webhook_url:webhookToken?`${origin}/api/connectors/webhook/${row.id}`:null},201);
    }
    if(action==="propose_action"){
      const inst=await one("select * from connector_instances where team=$1 and id=$2",
        team,Number(req.body?.instance_id)||0);
      check(inst,"Connector not found",404);
      const spec=catalogByKey.get(inst.catalog_key);
      const capId=str(req.body?.capability,80);
      const capability=spec.capabilities.find(c=>c.id===capId&&c.mode==="write");
      check(capability,"Choose a declared write capability",400);
      const reason=str(req.body?.reason,1000);
      check(reason.length>=10,"Write action needs a written reason (10+ characters)",400);
      const row=await one(`insert into connector_actions(team,instance_id,capability,title,reason,status,detail,requested_by)
        values($1,$2,$3,$4,$5,'pending',$6,$7) returning *`,team,inst.id,capId,
        str(req.body?.title,240)||capability.label,reason,
        JSON.stringify({dry_run:`Would request ${capability.label} on ${inst.name}. `+
          "Phase 1 records approval only and executes nothing.",
          target:str(req.body?.target,300)}),req.user.id);
      await event(req,"Operations",
        `Connector write action proposed on "${inst.name}": ${capability.label} (approval required, dry-run only)`);
      return reply({action_id:Number(row.id)},201);
    }
    if(action==="approve_action"||action==="reject_action"){
      admin();
      const row=await one("select * from connector_actions where team=$1 and id=$2",
        team,Number(req.body?.id)||0);
      check(row,"Action request not found",404);
      check(row.status==="pending","Action request is no longer pending",400);
      check(Number(row.requested_by)!==req.user.id,
        "A different administrator must decide this write action",403);
      const status=action==="approve_action"?"approved_not_executed":"rejected";
      await one("update connector_actions set status=$1,approved_by=$2,updated_at=now() where id=$3 returning id",
        status,req.user.id,row.id);
      await event(req,"Operations",
        `Connector write action ${status} (Phase 1 executes no writes)`);
      return reply();
    }
    if(action==="add_to_pentest"){
      const asset=await one("select * from connector_assets where team=$1 and id=$2",
        team,Number(req.body?.asset_id)||0);
      check(asset,"Connector asset not found",404);
      const eng=await one("select * from pentest_engagements where team=$1 and id=$2",
        team,Number(req.body?.engagement_id)||0);
      check(eng,"Pentest engagement not found",404);
      const host=cleanHost(asset.address||asset.name);
      const allowList=eng.scope?.allow||[];
      const inScope=allowList.some(x=>{
        const v=str(typeof x==="string"?x:x.host||x.value||"",300).toLowerCase();
        return v===host||host.endsWith("."+v.replace(/^\*\./,""));
      });
      check(inScope,
        `${host} is not inside engagement "${eng.name}" scope. Add it to scope in Security → Pentest first; Connector Hub never widens scope.`,400);
      const kind=isIP(host)?"ip":"domain";
      const row=await one(`insert into pentest_assets(engagement_id,team,kind,value,dedupe_key,source,metadata)
        values($1,$2,$3,$4,$5,'discovered',$6)
        on conflict(engagement_id,dedupe_key) do update set updated_at=now()
        returning id`,eng.id,team,kind,host,`${kind}:${host}`,
        JSON.stringify({connector_asset_id:Number(asset.id),
          connector_instance_id:Number(asset.instance_id),
          explicit_operator_action:true,by:req.user.email}));
      await event(req,"Security",
        `Connector asset ${host} explicitly added to ARTEX engagement "${eng.name}" scope assets`);
      return reply({pentest_asset_id:Number(row.id)});
    }
    if(action==="import_finding"){
      const ev=await one("select * from connector_events where team=$1 and id=$2",
        team,Number(req.body?.event_id)||0);
      check(ev,"Connector event not found",404);
      const eng=await one("select * from pentest_engagements where team=$1 and id=$2",
        team,Number(req.body?.engagement_id)||0);
      check(eng,"Pentest engagement not found",404);
      let assetId=Number(req.body?.pentest_asset_id)||null;
      if(assetId){
        const pa=await one("select id from pentest_assets where id=$1 and engagement_id=$2 and team=$3",
          assetId,eng.id,team);
        check(pa,"Pentest asset not found in that engagement",404);
      }else{
        const pa=await one("select id from pentest_assets where engagement_id=$1 and team=$2 order by id desc limit 1",
          eng.id,team);
        check(pa,"Add a connector asset to this ARTEX engagement first, then import the finding against that scoped asset",400);
        assetId=pa.id;
      }
      const dedupe=`connector-event:${ev.id}`;
      const row=await one(`insert into pentest_findings(engagement_id,team,asset_id,title,severity,status,evidence,dedupe_key)
        values($1,$2,$3,$4,$5,'open',$6::jsonb,$7)
        on conflict(engagement_id,dedupe_key) do update set
        last_seen=now(),updated_at=now() returning id`,
        eng.id,team,assetId,str(ev.title,240),
        ["critical","high","medium","low","info"].includes(ev.severity)?
          ev.severity:"info",
        JSON.stringify({source:"connector-hub",event_id:Number(ev.id),
          summary:ev.summary,detail:ev.detail,
          explicit_operator_action:true}),dedupe);
      await event(req,"Security",
        `Connector security event imported to ARTEX findings SLA in "${eng.name}": ${ev.title}`);
      return reply({finding_id:Number(row.id)});
    }
    const inst=await one("select * from connector_instances where team=$1 and id=$2",
      team,Number(req.body?.id)||0);
    check(inst,"Connector not found",404);
    if(action==="sync"||action==="test"){
      admin();check(inst.status==="active","Connector is not active",400);
      const result=await syncInstance(inst,req.user.email);
      await event(req,"Operations",
        `Connector "${inst.name}" ${action}: ${result.proof}, ${many(result.assets, "asset(s)")}, ${many(result.events, "event(s)")}`);
      return reply({sync:result});
    }
    if(action==="ingest_syslog"){
      admin();check(inst.protocol==="syslog","Connector is not a syslog receiver",400);
      const lines=str(req.body?.content,20000).split(/\r?\n/).filter(Boolean).slice(0,200);
      check(lines.length,"Paste at least one syslog line",400);
      const counts=await storeNormalized(team,inst,
        {assets:[],events:lines.map(parseSyslog)});
      await one("update connector_instances set last_status='ok',last_sync_at=now() where id=$1 returning id",inst.id);
      await event(req,"Operations",
        `Syslog ingest into "${inst.name}": ${many(counts.events, "normalized event(s)")}`);
      return reply({ingested:counts});
    }
    if(action==="pause"||action==="resume"||action==="archive"||action==="restore"){
      admin();
      const status={pause:"paused",resume:"active",archive:"archived",
        restore:"active"}[action];
      await one("update connector_instances set status=$1,updated_at=now() where id=$2 returning id",
        status,inst.id);
      await event(req,"Operations",`Connector "${inst.name}" ${action}d`);
      return reply();
    }
    if(action==="rotate_webhook"){
      admin();check(inst.protocol==="webhook","Connector is not a webhook receiver",400);
      const token="virgo_conn_"+randomBytes(32).toString("hex");
      const detail={...inst.detail,webhook_hash:hashToken(token)};
      await one("update connector_instances set detail=$1,updated_at=now() where id=$2 returning id",
        JSON.stringify(detail),inst.id);
      await event(req,"Operations",`Connector "${inst.name}" webhook token rotated`);
      return reply({webhook_token:token,
        webhook_url:`${origin}/api/connectors/webhook/${inst.id}`});
    }
    bad("Invalid action");
  });
  return {tick,syncInstance,storeNormalized};
}
export function installConnectorWebhook(app,{one,rows,check}){
  app.post("/api/connectors/webhook/:id",rateLimiter({limit:1200}),
    express.json({limit:"256kb"}),async(req,res)=>{
    const inst=await one("select * from connector_instances where id=$1 and protocol='webhook' and status='active'",
      Number(req.params.id)||0).catch(()=>null);
    const token=req.get("authorization")?.match(/^Bearer (virgo_conn_[0-9a-f]{64})$/)?.[1];
    const valid=inst&&token&&inst.detail.webhook_hash&&
      timingSafeEqual(Buffer.from(hashToken(token)),
        Buffer.from(inst.detail.webhook_hash));
    check(valid,"Invalid connector webhook token",401);
    const normalized=normalizePayload(req.body||{},inst.detail);
    check(normalized.assets.length||normalized.events.length,
      "Payload needs assets[] or events[]",400);
    // Reuse the same storage shape as authenticated sync.
    for(const a of normalized.assets)
      await one(`insert into connector_assets(team,instance_id,external_id,name,kind,address,status,detail)
        values($1,$2,$3,$4,$5,$6,$7,$8)
        on conflict(instance_id,external_id) do update set
        name=excluded.name,kind=excluded.kind,address=excluded.address,
        status=excluded.status,detail=excluded.detail,last_seen=now() returning id`,
        inst.team,inst.id,a.external_id,a.name,a.kind,a.address,a.status,
        JSON.stringify(a.detail||{}));
    for(const e of normalized.events)
      await one(`insert into connector_events(team,instance_id,external_id,severity,title,summary,detail)
        values($1,$2,$3,$4,$5,$6,$7)
        on conflict(instance_id,external_id) do update set
        severity=excluded.severity,title=excluded.title,summary=excluded.summary,
        detail=excluded.detail,occurred_at=now() returning id`,
        inst.team,inst.id,e.external_id,e.severity,e.title,e.summary,
        JSON.stringify(e.detail||{}));
    await one("update connector_instances set last_status='ok',last_error=null,last_sync_at=now() where id=$1 returning id",inst.id);
    res.json({ok:true,assets:normalized.assets.length,
      events:normalized.events.length});
  });
}
