// Connector Hub Phase 3: read-only server + security adapters.
// Vendor REST adapters are proven against local stub servers in tests
// and preview E2E; no live vendor system is claimed. WinRM and SSH
// fixed read profiles run through the isolated ssh-winrm-executor
// when configured, otherwise they stay honestly labelled stub. Vault
// reads metadata only (health/mounts/auth methods); secret values are
// never requested, returned or stored. Normalized security events
// carry ip/user/asset/service so the log-anomaly correlation scan can
// chain them with application and network logs.
import { many } from "./text.mjs";
const str=(v,max=300)=>String(v??"").trim().slice(0,max);
const arr=v=>Array.isArray(v)?v:v&&typeof v==="object"?Object.values(v):[];
const num=v=>{const n=Number(v);return Number.isFinite(n)?n:null;};
const first=(...xs)=>xs.find(x=>x!==undefined&&x!==null&&x!=="");
const list=(v,...keys)=>{for(const k of keys){const x=k.split(".")
  .reduce((o,p)=>o?.[p],v);if(Array.isArray(x))return x;}
  return Array.isArray(v)?v:[];};
const sev=v=>{const s=str(v,40).toLowerCase();
  if(/critical|emergency|alert|fatal/.test(s))return "critical";
  if(/high|error|severe/.test(s))return "high";
  if(/medium|moderate|warning|warn/.test(s))return "medium";
  if(/low|notice/.test(s))return "low";return "info";};
const gb=b=>{const n=num(b);return n==null?null:Math.round(n/107374182.4)/10;};

export const SERVER_SECURITY_ADAPTERS={
 proxmox:{label:"Proxmox VE",vendor:"Proxmox",category:"server",kind:"hypervisor",
  auth:"api-key",description:"Proxmox VE API token read: nodes, cluster resources (VMs/CTs/storage), quorum status."},
 vmware:{label:"VMware vSphere REST",vendor:"VMware",category:"server",kind:"hypervisor",
  auth:"basic",description:"vCenter REST session read: VMs, ESXi hosts and datastores."},
 truenas:{label:"TrueNAS",vendor:"iXsystems",category:"server",kind:"storage",
  auth:"bearer",description:"TrueNAS API key read: system info, pools, services and active alerts."},
 redfish:{label:"Redfish / iDRAC / iLO",vendor:"Redfish",category:"server",kind:"bmc",
  auth:"basic",description:"Redfish BMC read: system model/serial/health, chassis and manager firmware."},
 docker:{label:"Docker Engine API",vendor:"Docker",category:"server",kind:"container-host",
  auth:"none",description:"Docker Engine read: version, containers, images and host info. Socket/TLS proxy required; never expose unauthenticated."},
 podman:{label:"Podman API",vendor:"Podman",category:"server",kind:"container-host",
  auth:"none",description:"Podman libpod read: version, containers, images and host info."},
 wazuh:{label:"Wazuh SIEM/XDR",vendor:"Wazuh",category:"security",kind:"siem",
  auth:"basic",description:"Wazuh manager API read: agents, manager status and alerts where the API exposes them."},
 crowdsec:{label:"CrowdSec",vendor:"CrowdSec",category:"security",kind:"ips",
  auth:"api-key",description:"CrowdSec LAPI read: active decisions (bans) and alerts with attacker IPs."},
 suricata:{label:"Suricata EVE JSON",vendor:"Suricata",category:"security",kind:"ids",
  auth:"bearer",description:"Suricata EVE JSON feed read: alerts, flows, DNS and HTTP events for correlation."},
 zeek:{label:"Zeek JSON logs",vendor:"Zeek",category:"security",kind:"nsm",
  auth:"bearer",description:"Zeek JSON log feed read: conn, notice, ssl and dns records for correlation."},
 falco:{label:"Falco runtime security",vendor:"Falco",category:"security",kind:"runtime-security",
  auth:"bearer",description:"Falco/Falcosidekick event feed read: rule, priority, container and process evidence."},
 trivy:{label:"Trivy report",vendor:"Aqua Trivy",category:"security",kind:"scanner",
  auth:"bearer",description:"Trivy JSON report read: vulnerabilities by target with severity and fixed versions."},
 grype:{label:"Grype report",vendor:"Anchore Grype",category:"security",kind:"scanner",
  auth:"bearer",description:"Grype JSON report read: vulnerability matches with artifact and fix state."},
 vault:{label:"HashiCorp Vault (metadata)",vendor:"HashiCorp",category:"security",kind:"secrets-manager",
  auth:"api-key",description:"Vault metadata only: seal/health, mounts and auth methods. Secret values are never read."},
 "cloudflare-waf":{label:"Cloudflare WAF",vendor:"Cloudflare",category:"security",kind:"waf",
  auth:"bearer",description:"Cloudflare zone read: WAF/firewall events with client IP, action and rule."}};
export const SERVER_SSH_PROFILES={
 "linux-security":{label:"Linux security posture",
  commands:["hostname","uname -a","uptime","ss -tulpn","systemctl list-units --type=service --state=failed --no-pager","last -n 20"]},
 "linux-network":{label:"Linux network read",
  commands:["ip -brief address","ip route","ss -tulpn","cat /etc/resolv.conf"]},
 "docker-host":{label:"Docker host read",
  commands:["docker version","docker ps --format '{{.Names}} {{.Status}}'","docker images --format '{{.Repository}}:{{.Tag}}'"]}};
export const WINRM_PROFILES={
 "windows-inventory":{label:"Windows inventory",
  commands:["Get-ComputerInfo | Select-Object CsName,WindowsProductName,OsVersion",
   "Get-Service | Where-Object Status -eq 'Running' | Select-Object -First 50 Name,Status",
   "Get-PSDrive -PSProvider FileSystem | Select-Object Name,Used,Free"]},
 "windows-security":{label:"Windows security posture",
  commands:["Get-MpComputerStatus | Select-Object AntivirusEnabled,RealTimeProtectionEnabled,AntivirusSignatureLastUpdated",
   "Get-NetFirewallProfile | Select-Object Name,Enabled",
   "Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 20 | Select-Object TimeCreated,Id"]},
 "windows-network":{label:"Windows network read",
  commands:["Get-NetIPConfiguration | Select-Object InterfaceAlias,IPv4Address",
   "Get-NetTCPConnection -State Listen | Select-Object LocalAddress,LocalPort,OwningProcess -First 50"]}};

function result(adapter,detail,{assets=[],events=[],note=""}={}){
 const meta=SERVER_SECURITY_ADAPTERS[adapter]||{};
 const group=meta.category==="security"?"security":"server";
 const outAssets=assets.slice(0,300).map(a=>({...a,
  detail:{vendor:meta.vendor||"",adapter,proof:"stub-proven-adapter",
   ...(a.detail||{}),
   [group]:{...(a.detail?.[group]||{}),
    counts:a.detail?.[group]?.counts||{}}}}));
 const outEvents=events.slice(0,200).map(e=>({...e,
  severity:sev(e.severity),
  detail:{source:adapter,asset:detail.host||"",...(e.detail||{})}}));
 outEvents.push({external_id:`${group}-sync:${adapter}`,severity:"info",
  title:`${meta.label||adapter} inventory read`,
  summary:note||`${many(outAssets.length, "asset(s)")}, ${many(outEvents.length, "event(s)")}.`,
  detail:{source:adapter,asset:detail.host||""}});
 return {assets:outAssets,events:outEvents.slice(0,200),
  note:note||`${meta.label||adapter} read-only sync: ${outAssets.length} assets`};
}
const asset=(external_id,name,kind,address,status,detail={})=>
 ({external_id:str(external_id,200),name:str(name,240),kind:str(kind,80),
   address:str(address,300),status:str(status||"unknown",60).toLowerCase(),detail});
const event=(external_id,severity,title,summary,detail={})=>
 ({external_id:str(external_id,200),severity,title:str(title,240),
   summary:str(summary,1000),detail});

export function normalizeServerSecurityPayload(adapter,payloads={},detail={}){
 const host=detail.host||"";
 if(adapter==="proxmox"){
  const nodes=list(payloads.nodes,"data"),resources=list(payloads.resources,"data");
  const status=list(payloads.status,"data");
  const guests=resources.filter(r=>["qemu","lxc"].includes(r.type));
  const assets=[asset(host,detail.name||host,"hypervisor-cluster",host,
    status.some(s=>s.quorate===false)?"degraded":"up",
    {model:"Proxmox VE",server:{nodes:nodes.length,guests:guests.length,
     counts:{nodes:nodes.length,guests:guests.length,
      storage:resources.filter(r=>r.type==="storage").length}}})];
  for(const n of nodes.slice(0,100))assets.push(asset(`node:${n.node}`,
    n.node,"proxmox-node",host,n.status==="online"?"up":"down",
    {version:str(n.pveversion,80),server:{cpu_percent:num(n.cpu)!=null?
      Math.round(n.cpu*1000)/10:null,memory_gb:gb(n.mem),uptime_s:num(n.uptime)}}));
  for(const g of guests.slice(0,200))assets.push(asset(
    `${g.type}:${g.vmid}`,g.name||`${g.type}-${g.vmid}`,
    g.type==="qemu"?"virtual-machine":"container",host,
    g.status==="running"?"running":"stopped",
    {server:{node:str(g.node,80),vmid:num(g.vmid),
      cpu_percent:num(g.cpu)!=null?Math.round(g.cpu*1000)/10:null,
      memory_gb:gb(g.mem)}}));
  const events=nodes.filter(n=>n.status!=="online").map(n=>event(
    `proxmox-node-down:${n.node}`,"high",`Proxmox node ${n.node} ${n.status}`,
    `Node ${n.node} reports status ${n.status}.`,{asset:n.node}));
  return result(adapter,detail,{assets,events,
   note:`Proxmox read: ${many(nodes.length, "node(s)")}, ${many(guests.length, "guest(s)")}`});
 }
 if(adapter==="vmware"){
  const vms=list(payloads.vms,"value"),hosts=list(payloads.hosts,"value"),
   datastores=list(payloads.datastores,"value");
  const assets=[asset(host,detail.name||host,"hypervisor-cluster",host,"up",
   {model:"VMware vSphere",server:{counts:{vms:vms.length,
     hosts:hosts.length,datastores:datastores.length}}})];
  for(const h of hosts.slice(0,100))assets.push(asset(`host:${h.host}`,
    h.name||h.host,"esxi-host",host,
    h.connection_state==="CONNECTED"?"up":"degraded",
    {server:{connection_state:str(h.connection_state,40),
      power_state:str(h.power_state,40)}}));
  for(const v of vms.slice(0,200))assets.push(asset(`vm:${v.vm}`,v.name,
    "virtual-machine",host,v.power_state==="POWERED_ON"?"running":"stopped",
    {server:{cpu_count:num(v.cpu_count),memory_gb:num(v.memory_size_MiB)!=null?
      Math.round(v.memory_size_MiB/102.4)/10:null}}));
  for(const d of datastores.slice(0,100))assets.push(asset(
    `datastore:${d.datastore}`,d.name,"datastore",host,"up",
    {server:{type:str(d.type,40),capacity_gb:gb(d.capacity),
      free_gb:gb(d.free_space)}}));
  const events=hosts.filter(h=>h.connection_state!=="CONNECTED").map(h=>event(
    `vmware-host:${h.host}`,"high",`ESXi host ${h.name||h.host} ${h.connection_state}`,
    `Host connection state is ${h.connection_state}.`,{asset:h.name||host}));
  return result(adapter,detail,{assets,events,
   note:`vSphere read: ${many(hosts.length, "host(s)")}, ${many(vms.length, "VM(s)")}, ${many(datastores.length, "datastore(s)")}`});
 }
 if(adapter==="truenas"){
  const info=payloads.info||{},pools=list(payloads.pools),
   services=list(payloads.services),alerts=list(payloads.alerts);
  const assets=[asset(host,info.hostname||detail.name||host,"storage",host,"up",
   {model:str(info.model,120),version:str(info.version,80),
    server:{counts:{pools:pools.length,services:services.length,
     alerts:alerts.length}}})];
  for(const p of pools.slice(0,100))assets.push(asset(`pool:${p.name}`,p.name,
    "storage-pool",host,p.healthy===false?"degraded":"up",
    {server:{healthy:p.healthy!==false,
      size_gb:gb(p.size?.parsed??p.size),allocated_gb:gb(p.allocated?.parsed??p.allocated)}}));
  const events=[
   ...pools.filter(p=>p.healthy===false).map(p=>event(`truenas-pool:${p.name}`,
     "high",`TrueNAS pool ${p.name} unhealthy`,
     `Pool ${p.name} reports healthy=false.`,{asset:info.hostname||host})),
   ...alerts.slice(0,100).map((a,i)=>event(`truenas-alert:${a.uuid||i}`,
     sev(a.level),str(a.formatted||a.klass||"TrueNAS alert",240),
     str(a.formatted||a.text||"",1000),{asset:info.hostname||host}))];
  return result(adapter,detail,{assets,events,
   note:`TrueNAS read: ${many(pools.length, "pool(s)")}, ${many(services.length, "service(s)")}, ${many(alerts.length, "alert(s)")}`});
 }
 if(adapter==="redfish"){
  const sys=payloads.system||{},chassis=list(payloads.chassis,"Members"),
   managers=list(payloads.managers,"Members");
  const health=str(sys.Status?.Health||sys.Status?.State||"unknown",40);
  const assets=[asset(sys.SerialNumber||host,
    sys.HostName||sys.Name||detail.name||host,"server-bmc",host,
    /ok|enabled/i.test(health)?"up":"degraded",
    {model:str(first(sys.Model,sys.Manufacturer),160),
     version:str(sys.BiosVersion,80),serial:str(sys.SerialNumber,120),
     server:{power_state:str(sys.PowerState,40),health,
      cpu_count:num(sys.ProcessorSummary?.Count),
      memory_gb:num(sys.MemorySummary?.TotalSystemMemoryGiB),
      counts:{chassis:chassis.length,managers:managers.length}}})];
  const events=/ok|enabled/i.test(health)?[]:[event(`redfish-health:${host}`,
    /critical/i.test(health)?"critical":"high",
    `BMC health ${health} on ${sys.HostName||host}`,
    `Redfish system health reports ${health}; power ${sys.PowerState||"unknown"}.`,
    {asset:sys.HostName||host})];
  return result(adapter,detail,{assets,events,
   note:`Redfish read: ${sys.Model||"system"} health ${health}, power ${sys.PowerState||"unknown"}`});
 }
 if(adapter==="docker"||adapter==="podman"){
  const version=payloads.version||{},info=payloads.info||{};
  const containers=list(payloads.containers),images=list(payloads.images);
  const running=containers.filter(c=>/running|up/i.test(
    str(c.State||c.Status||c.state,80))).length;
  const assets=[asset(host,info.Name||detail.name||host,"container-host",host,"up",
   {model:adapter==="docker"?"Docker Engine":"Podman",
    version:str(first(version.Version,version.version?.Version,version.ApiVersion),80),
    server:{os:str(first(info.OperatingSystem,info.host?.os),120),
     cpu_count:num(first(info.NCPU,info.host?.cpus)),
     memory_gb:gb(first(info.MemTotal,info.host?.memTotal)),
     counts:{containers:containers.length,running,images:images.length}}})];
  for(const c of containers.slice(0,200)){
   const name=str(arr(c.Names)[0]||c.Name||c.Id||c.id,160).replace(/^\//,"");
   assets.push(asset(`container:${str(c.Id||c.id||name,80)}`,name,"container",
     host,/running|up/i.test(str(c.State||c.Status||c.state,80))?"running":"stopped",
     {server:{image:str(c.Image||c.image,200),
       status:str(c.Status||c.state,120)}}));}
  const events=containers.filter(c=>/exited|dead|restarting/i.test(
    str(c.State||c.Status||c.state,80))).slice(0,50).map(c=>event(
    `container-state:${str(c.Id||c.id,40)}`,"medium",
    `Container ${str(arr(c.Names)[0]||c.Name||c.Id,120).replace(/^\//,"")} ${str(c.Status||c.state,80)}`,
    `Container state: ${str(c.Status||c.state,200)}`,{asset:info.Name||host}));
  return result(adapter,detail,{assets,events,
   note:`${adapter} read: ${many(containers.length, "container(s)")}, ${running} running, ${many(images.length, "image(s)")}`});
 }
 if(adapter==="wazuh"){
  const agents=list(payloads.agents,"data.affected_items","affected_items");
  const alerts=list(payloads.alerts,"data.affected_items","affected_items","alerts");
  const manager=payloads.manager?.data?.affected_items?.[0]||payloads.manager||{};
  const assets=[asset(host,detail.name||host,"siem",host,"up",
   {model:"Wazuh manager",version:str(manager.version,80),
    security:{counts:{agents:agents.length,alerts:alerts.length,
     disconnected:agents.filter(a=>a.status!=="active").length}}})];
  for(const a of agents.slice(0,200))assets.push(asset(`agent:${a.id}`,
    a.name,"endpoint-agent",a.ip||"",a.status==="active"?"protected":a.status,
    {version:str(a.version,80),security:{os:str(a.os?.name||a.os?.platform,120),
      last_keep_alive:str(a.lastKeepAlive,60)}}));
  const events=[
   ...agents.filter(a=>a.status!=="active").slice(0,50).map(a=>event(
     `wazuh-agent:${a.id}`,"medium",`Wazuh agent ${a.name} ${a.status}`,
     `Agent ${a.name} (${a.ip||"no ip"}) status ${a.status}.`,
     {asset:a.name,ip:str(a.ip,80),service:"wazuh-agent"})),
   ...alerts.slice(0,100).map((a,i)=>event(`wazuh-alert:${a.id||i}`,
     Number(a.rule?.level)>=12?"critical":Number(a.rule?.level)>=8?"high":
      Number(a.rule?.level)>=5?"medium":"low",
     str(a.rule?.description||"Wazuh alert",240),
     str(a.full_log||a.rule?.description||"",1000),
     {asset:str(a.agent?.name,160),ip:str(a.data?.srcip||a.agent?.ip,80),
      user:str(a.data?.srcuser||a.data?.dstuser,120),service:"wazuh"}))];
  return result(adapter,detail,{assets,events,
   note:`Wazuh read: ${many(agents.length, "agent(s)")}, ${many(alerts.length, "alert(s)")}`});
 }
 if(adapter==="crowdsec"){
  const decisions=list(payloads.decisions),alerts=list(payloads.alerts);
  const assets=[asset(host,detail.name||host,"ips",host,"up",
   {model:"CrowdSec LAPI",security:{counts:{decisions:decisions.length,
     alerts:alerts.length}}})];
  const events=[
   ...decisions.slice(0,100).map((d,i)=>event(`crowdsec-decision:${d.id||i}`,
     "high",`CrowdSec ${d.type||"ban"} ${d.value||""}`,
     `${d.scenario||"decision"}: ${d.type||"ban"} ${d.scope||"ip"} ${d.value||""} for ${d.duration||""}. ${d.origin||""}`,
     {ip:str(d.scope==="ip"?d.value:"",80),service:"crowdsec",
      asset:host})),
   ...alerts.slice(0,100).map((a,i)=>event(`crowdsec-alert:${a.id||i}`,"high",
     str(a.scenario||"CrowdSec alert",240),
     str(a.message||a.scenario||"",1000),
     {ip:str(a.source?.ip||a.source?.value,80),service:"crowdsec",
      asset:host}))];
  return result(adapter,detail,{assets,events,
   note:`CrowdSec read: ${many(decisions.length, "decision(s)")}, ${many(alerts.length, "alert(s)")}`});
 }
 if(adapter==="suricata"){
  const rows=list(payloads.feed,"events","alerts");
  const alerts=rows.filter(r=>r.event_type==="alert"||r.alert);
  const assets=[asset(host,detail.name||host,"ids",host,"up",
   {model:"Suricata",security:{counts:{events:rows.length,
     alerts:alerts.length}}})];
  const events=rows.slice(0,200).map((r,i)=>{
   const a=r.alert||{};
   return event(`suricata:${r.flow_id||i}-${i}`,
    Number(a.severity)===1?"critical":Number(a.severity)===2?"high":
     r.event_type==="alert"?"medium":"info",
    str(a.signature||`Suricata ${r.event_type||"event"}`,240),
    str(`${r.event_type||"event"} ${r.src_ip||""}:${r.src_port||""} -> `+
     `${r.dest_ip||""}:${r.dest_port||""} ${a.category||""} `+
     `${r.http?.url||r.dns?.rrname||""}`,1000),
    {ip:str(r.src_ip,80),asset:str(r.dest_ip||host,160),
     service:`suricata/${r.event_type||"event"}`,
     port:num(r.dest_port)});});
  return result(adapter,detail,{assets,events,
   note:`Suricata EVE read: ${many(rows.length, "event(s)")}, ${many(alerts.length, "alert(s)")}`});
 }
 if(adapter==="zeek"){
  const rows=list(payloads.feed,"logs","events");
  const assets=[asset(host,detail.name||host,"nsm",host,"up",
   {model:"Zeek",security:{counts:{events:rows.length,
     notices:rows.filter(r=>(r._path||r.path)==="notice").length}}})];
  const events=rows.slice(0,200).map((r,i)=>{
   const path=str(r._path||r.path||"conn",40);
   const src=str(r["id.orig_h"]||r.orig_h||r.src,80);
   const dst=str(r["id.resp_h"]||r.resp_h||r.dst,80);
   return event(`zeek:${r.uid||i}-${i}`,
    path==="notice"?"high":"info",
    str(r.note||r.msg||`Zeek ${path}`,240),
    str(`${path} ${src}:${r["id.orig_p"]||""} -> ${dst}:${r["id.resp_p"]||""} `+
     `${r.proto||""} ${r.service||""} ${r.query||r.server_name||""} ${r.msg||""}`,1000),
    {ip:src,asset:dst||host,service:`zeek/${path}`,
     port:num(r["id.resp_p"]||r.resp_p),bytes:num(r.orig_bytes)||0});});
  return result(adapter,detail,{assets,events,
   note:`Zeek read: ${many(rows.length, "log record(s)")}`});
 }
 if(adapter==="falco"){
  const rows=list(payloads.feed,"events","alerts");
  const assets=[asset(host,detail.name||host,"runtime-security",host,"up",
   {model:"Falco",security:{counts:{events:rows.length}}})];
  const events=rows.slice(0,200).map((r,i)=>{
   const f=r.output_fields||r.fields||{};
   return event(`falco:${i}-${str(r.rule,60)}`,sev(r.priority),
    str(r.rule||"Falco event",240),str(r.output||r.message||"",1000),
    {asset:str(f["container.name"]||f["k8s.pod.name"]||host,160),
     user:str(f["user.name"],120),
     service:`falco/${str(f["proc.name"]||"runtime",60)}`});});
  return result(adapter,detail,{assets,events,
   note:`Falco read: ${many(rows.length, "runtime event(s)")}`});
 }
 if(adapter==="trivy"||adapter==="grype"){
  const vulns=[];
  if(adapter==="trivy"){
   for(const r of list(payloads.report,"Results"))
    for(const v of arr(r.Vulnerabilities))vulns.push({
     id:v.VulnerabilityID,pkg:v.PkgName,installed:v.InstalledVersion,
     fixed:v.FixedVersion,severity:v.Severity,title:v.Title,
     target:r.Target});
  }else{
   for(const m of list(payloads.report,"matches"))vulns.push({
    id:m.vulnerability?.id,pkg:m.artifact?.name,
    installed:m.artifact?.version,
    fixed:arr(m.vulnerability?.fix?.versions).join(", "),
    severity:m.vulnerability?.severity,
    title:m.vulnerability?.description,
    target:payloads.report?.source?.target?.userInput||host});
  }
  const bySev={};for(const v of vulns)bySev[sev(v.severity)]=
    (bySev[sev(v.severity)]||0)+1;
  const assets=[asset(host,detail.name||host,"scanner-report",host,
   bySev.critical?"degraded":"up",
   {model:adapter==="trivy"?"Trivy":"Grype",
    security:{counts:{vulnerabilities:vulns.length,...bySev}}})];
  const events=vulns.filter(v=>["critical","high"].includes(sev(v.severity)))
   .slice(0,100).map(v=>event(`${adapter}:${v.id}:${v.pkg}`,sev(v.severity),
    `${v.id} in ${v.pkg} ${v.installed||""}`,
    str(`${v.title||v.id} Target ${v.target||""}. `+
     (v.fixed?`Fixed in ${v.fixed}.`:"No fixed version reported."),1000),
    {asset:str(v.target||host,200),service:adapter}));
  return result(adapter,detail,{assets,events,
   note:`${adapter} report read: ${many(vulns.length, "vulnerabilit(ies)")}, ${bySev.critical||0} critical, ${bySev.high||0} high`});
 }
 if(adapter==="vault"){
  const health=payloads.health||{};
  const mounts=payloads.mounts?.data||payloads.mounts||{};
  const auth=payloads.auth?.data||payloads.auth||{};
  const mountNames=Object.keys(mounts).filter(k=>k!=="secret/");
  const sealed=health.sealed===true;
  const assets=[asset(host,detail.name||host,"secrets-manager",host,
   sealed?"degraded":"up",
   {model:"HashiCorp Vault",version:str(health.version,80),
    security:{sealed,standby:health.standby===true,
     cluster_name:str(health.cluster_name,120),
     mounts:mountNames.slice(0,50).map(k=>({path:k,
       type:str(mounts[k]?.type,60)})),
     auth_methods:Object.keys(auth).slice(0,50).map(k=>({path:k,
       type:str(auth[k]?.type,60)})),
     counts:{mounts:mountNames.length,
      auth_methods:Object.keys(auth).length}}})];
  const events=sealed?[event(`vault-sealed:${host}`,"critical",
   "Vault is sealed","Vault health reports sealed=true; metadata only, no secret values were read.",
   {asset:host,service:"vault"})]:[];
  return result(adapter,detail,{assets,events,
   note:`Vault metadata read: sealed=${sealed}, ${many(mountNames.length, "mount(s)")}, ${many(Object.keys(auth).length, "auth method(s)")}; no secret values read`});
 }
 if(adapter==="cloudflare-waf"){
  const zone=payloads.zone?.result||{};
  const rows=list(payloads.events,"result");
  const assets=[asset(zone.id||host,zone.name||detail.name||host,"waf",
   zone.name||host,zone.status==="active"?"up":"unknown",
   {model:"Cloudflare",security:{zone_status:str(zone.status,40),
     counts:{events:rows.length,
      blocked:rows.filter(r=>/block|challenge/i.test(
        str(r.action||r.actionTaken,40))).length}}})];
  const events=rows.slice(0,200).map((r,i)=>event(
   `cf-waf:${r.ray_id||r.rayId||i}`,
   /block/i.test(str(r.action||r.actionTaken,40))?"high":"medium",
   str(`Cloudflare WAF ${r.action||r.actionTaken||"event"} ${r.rule_id||r.ruleId||""}`,240),
   str(`${r.method||""} ${r.host||zone.name||""}${r.uri||r.path||""} `+
    `from ${r.client_ip||r.clientIP||""} ${r.user_agent||""}`,1000),
   {ip:str(r.client_ip||r.clientIP,80),asset:str(r.host||zone.name||host,160),
    service:"cloudflare-waf"}));
  return result(adapter,detail,{assets,events,
   note:`Cloudflare WAF read: zone ${zone.name||host}, ${many(rows.length, "event(s)")}`});
 }
 throw Object.assign(Error(`Unsupported server/security adapter ${adapter}`),
  {status:400,public:true});
}
async function optional(request,path,opts={}){
 try{return await request(path,opts);}catch{return null;}
}
export async function syncServerSecurityAdapter(detail,credentials,request){
 const adapter=detail.adapter;
 const token=credentials.token||credentials.api_key||credentials.password||"";
 if(adapter==="proxmox"){
  const auth=token.includes("!")?`PVEAPIToken=${token}`:
   `PVEAPIToken=${detail.username}=${token}`;
  const headers={authorization:auth};
  const nodes=await request("/api2/json/nodes",{auth:"none",headers});
  const [resources,status]=await Promise.all([
   optional(request,"/api2/json/cluster/resources",{auth:"none",headers}),
   optional(request,"/api2/json/cluster/status",{auth:"none",headers})]);
  return normalizeServerSecurityPayload(adapter,{nodes:nodes.json,
   resources:resources?.json,status:status?.json},detail);
 }
 if(adapter==="vmware"){
  const session=await request("/api/session",{method:"POST"});
  const sid=typeof session.json==="string"?session.json:
   str(session.json?.value||session.json?.token,500);
  if(!sid)throw Object.assign(Error("vSphere session returned no token"),
   {status:502,public:true});
  const headers={"vmware-api-session-id":sid};
  const vms=await request("/api/vcenter/vm",{auth:"none",headers});
  const [hosts,datastores]=await Promise.all([
   optional(request,"/api/vcenter/host",{auth:"none",headers}),
   optional(request,"/api/vcenter/datastore",{auth:"none",headers})]);
  return normalizeServerSecurityPayload(adapter,{vms:vms.json,
   hosts:hosts?.json,datastores:datastores?.json},detail);
 }
 if(adapter==="truenas"){
  const info=await request("/api/v2.0/system/info");
  const [pools,services,alerts]=await Promise.all([
   optional(request,"/api/v2.0/pool"),optional(request,"/api/v2.0/service"),
   optional(request,"/api/v2.0/alert/list")]);
  return normalizeServerSecurityPayload(adapter,{info:info.json,
   pools:pools?.json,services:services?.json,alerts:alerts?.json},detail);
 }
 if(adapter==="redfish"){
  const systems=await request("/redfish/v1/Systems");
  const member=list(systems.json,"Members")[0]?.["@odata.id"];
  const [system,chassis,managers]=await Promise.all([
   member?optional(request,member):null,
   optional(request,"/redfish/v1/Chassis"),
   optional(request,"/redfish/v1/Managers")]);
  return normalizeServerSecurityPayload(adapter,{
   system:system?.json||systems.json,chassis:chassis?.json,
   managers:managers?.json},detail);
 }
 if(adapter==="docker"||adapter==="podman"){
  const prefix=adapter==="podman"?"/libpod":"";
  const version=await request(`${prefix}/version`);
  const [containers,images,info]=await Promise.all([
   optional(request,`${prefix}/containers/json?all=1`),
   optional(request,`${prefix}/images/json`),
   optional(request,`${prefix}/info`)]);
  return normalizeServerSecurityPayload(adapter,{version:version.json,
   containers:containers?.json,images:images?.json,info:info?.json},detail);
 }
 if(adapter==="wazuh"){
  const login=await request("/security/user/authenticate",{method:"POST"});
  const jwt=str(login.json?.data?.token,4000);
  if(!jwt)throw Object.assign(Error("Wazuh authenticate returned no token"),
   {status:502,public:true});
  const headers={authorization:`Bearer ${jwt}`};
  const agents=await request("/agents?limit=200",{auth:"none",headers});
  const [manager,alerts]=await Promise.all([
   optional(request,"/manager/status",{auth:"none",headers}),
   optional(request,"/alerts?limit=100",{auth:"none",headers})]);
  return normalizeServerSecurityPayload(adapter,{agents:agents.json,
   manager:manager?.json,alerts:alerts?.json},detail);
 }
 if(adapter==="crowdsec"){
  const decisions=await request("/v1/decisions");
  const alerts=await optional(request,"/v1/alerts?limit=100");
  return normalizeServerSecurityPayload(adapter,
   {decisions:decisions.json,alerts:alerts?.json},detail);
 }
 if(["suricata","zeek","falco"].includes(adapter)){
  const feed=await request(detail.feed_path||
   {suricata:"/eve.json",zeek:"/zeek.json",falco:"/events"}[adapter]);
  return normalizeServerSecurityPayload(adapter,{feed:feed.json},detail);
 }
 if(adapter==="trivy"||adapter==="grype"){
  const report=await request(detail.feed_path||"/report.json");
  return normalizeServerSecurityPayload(adapter,{report:report.json},detail);
 }
 if(adapter==="vault"){
  const headers={"x-vault-token":token};
  const health=await request("/v1/sys/health",{auth:"none",headers});
  const [mounts,auth]=await Promise.all([
   optional(request,"/v1/sys/mounts",{auth:"none",headers}),
   optional(request,"/v1/sys/auth",{auth:"none",headers})]);
  return normalizeServerSecurityPayload(adapter,{health:health.json,
   mounts:mounts?.json,auth:auth?.json},detail);
 }
 if(adapter==="cloudflare-waf"){
  const zoneId=detail.zone_id||(detail.site&&detail.site!=="default"?detail.site:"");
  if(!zoneId)throw Object.assign(
   Error("Cloudflare zone ID is required (set it in the connector form)"),
   {status:400,public:true});
  const zone=await request(`/client/v4/zones/${encodeURIComponent(zoneId)}`);
  const events=await optional(request,
   `/client/v4/zones/${encodeURIComponent(zoneId)}/firewall/events?limit=100`);
  return normalizeServerSecurityPayload(adapter,
   {zone:zone.json,events:events?.json},detail);
 }
 throw Object.assign(Error(`Unsupported server/security adapter ${adapter}`),
  {status:400,public:true});
}
export function sampleServerSecurityData(){
 const base=(adapter,name,host,payloads)=>{
  const meta=SERVER_SECURITY_ADAPTERS[adapter];
  return {catalog_key:adapter,name,host,category:meta.category,
   status:"sample",proof:"stub",
   ...normalizeServerSecurityPayload(adapter,payloads,{host,name,adapter})};};
 return [
  base("proxmox","sample-proxmox","192.0.2.101",{
   nodes:{data:[{node:"pve1",status:"online",pveversion:"8.2",cpu:0.21,mem:8589934592,uptime:86400}]},
   resources:{data:[{type:"qemu",vmid:100,name:"checkout-api",node:"pve1",status:"running",cpu:0.12,mem:2147483648},
    {type:"lxc",vmid:101,name:"worker-01",node:"pve1",status:"stopped"}]},
   status:{data:[{type:"cluster",quorate:true}]}}),
  base("vmware","sample-vmware","192.0.2.102",{
   vms:{value:[{vm:"vm-1",name:"erp-app",power_state:"POWERED_ON",cpu_count:4,memory_size_MiB:8192}]},
   hosts:{value:[{host:"host-1",name:"esxi01",connection_state:"CONNECTED",power_state:"POWERED_ON"}]},
   datastores:{value:[{datastore:"ds-1",name:"datastore1",type:"VMFS",capacity:1099511627776,free_space:549755813888}]}}),
  base("truenas","sample-truenas","192.0.2.103",{
   info:{hostname:"nas01",model:"TrueNAS Mini",version:"24.04"},
   pools:[{name:"tank",healthy:true,size:{parsed:2199023255552},allocated:{parsed:1099511627776}}],
   services:[{service:"smb",state:"RUNNING"}],
   alerts:[{uuid:"a1",level:"WARNING",formatted:"Pool tank scrub completed with warnings"}]}),
  base("redfish","sample-idrac","192.0.2.104",{
   system:{HostName:"srv01",Model:"PowerEdge R750",Manufacturer:"Dell",
    SerialNumber:"SAMPLE123",BiosVersion:"1.10",PowerState:"On",
    Status:{Health:"OK",State:"Enabled"},
    ProcessorSummary:{Count:2},MemorySummary:{TotalSystemMemoryGiB:256}},
   chassis:{Members:[{"@odata.id":"/redfish/v1/Chassis/1"}]},
   managers:{Members:[{"@odata.id":"/redfish/v1/Managers/1"}]}}),
  base("docker","sample-docker","192.0.2.105",{
   version:{Version:"27.0",ApiVersion:"1.46"},
   info:{Name:"docker01",OperatingSystem:"Ubuntu 24.04",NCPU:8,MemTotal:17179869184},
   containers:[{Id:"abc123",Names:["/checkout-api"],Image:"checkout:1.4",State:"running",Status:"Up 3 days"},
    {Id:"def456",Names:["/old-worker"],Image:"worker:0.9",State:"exited",Status:"Exited (1) 2 hours ago"}],
   images:[{Id:"sha256:1"},{Id:"sha256:2"}]}),
  base("podman","sample-podman","192.0.2.106",{
   version:{version:{Version:"5.0",APIVersion:"5.0"}},
   info:{host:{os:"linux",cpus:4,memTotal:8589934592}},
   containers:[{Id:"p1",Names:["api"],Image:"api:latest",State:"running",Status:"Up"}],
   images:[{Id:"sha256:3"}]}),
  base("wazuh","sample-wazuh","192.0.2.107",{
   agents:{data:{affected_items:[
    {id:"001",name:"web01",ip:"192.0.2.50",status:"active",version:"4.8",os:{name:"Ubuntu"}},
    {id:"002",name:"db01",ip:"192.0.2.51",status:"disconnected",version:"4.8"}]}},
   manager:{data:{affected_items:[{version:"4.8"}]}},
   alerts:{data:{affected_items:[{id:"al1",rule:{level:10,
     description:"Multiple authentication failures"},
     full_log:"sshd: Failed password for admin from 198.51.100.23",
     agent:{name:"web01",ip:"192.0.2.50"},
     data:{srcip:"198.51.100.23",srcuser:"admin"}}]}}}),
  base("crowdsec","sample-crowdsec","192.0.2.108",{
   decisions:[{id:1,type:"ban",scope:"ip",value:"198.51.100.23",
     duration:"4h",scenario:"crowdsecurity/ssh-bf",origin:"crowdsec"}],
   alerts:[{id:2,scenario:"crowdsecurity/http-probing",
     message:"HTTP probing from 198.51.100.23",
     source:{ip:"198.51.100.23"}}]}),
  base("suricata","sample-suricata","192.0.2.109",{feed:[
   {event_type:"alert",flow_id:11,src_ip:"198.51.100.23",src_port:4444,
    dest_ip:"192.0.2.50",dest_port:443,
    alert:{signature:"ET EXPLOIT Possible SQL Injection",category:"Web Application Attack",severity:1},
    http:{url:"/login?id=1%20OR%201=1"}},
   {event_type:"dns",flow_id:12,src_ip:"192.0.2.50",dest_ip:"8.8.8.8",
    dest_port:53,dns:{rrname:"example.com"}}]}),
  base("zeek","sample-zeek","192.0.2.110",{feed:[
   {_path:"notice",uid:"C1","id.orig_h":"198.51.100.23","id.orig_p":4444,
    "id.resp_h":"192.0.2.50","id.resp_p":22,proto:"tcp",
    note:"SSH::Password_Guessing",msg:"198.51.100.23 guessing SSH passwords"},
   {_path:"conn",uid:"C2","id.orig_h":"192.0.2.50","id.resp_h":"203.0.113.9",
    "id.resp_p":443,proto:"tcp",service:"ssl",orig_bytes:2048}]}),
  base("falco","sample-falco","192.0.2.111",{feed:{events:[
   {rule:"Terminal shell in container",priority:"Warning",
    output:"Shell spawned in checkout-api by www-data",
    output_fields:{"container.name":"checkout-api","user.name":"www-data",
     "proc.name":"bash"}}]}}),
  base("trivy","sample-trivy","192.0.2.112",{report:{Results:[
   {Target:"checkout:1.4",Vulnerabilities:[
    {VulnerabilityID:"CVE-2026-0001",PkgName:"openssl",
     InstalledVersion:"3.0.0",FixedVersion:"3.0.1",Severity:"CRITICAL",
     Title:"openssl buffer overflow"}]}]}}),
  base("grype","sample-grype","192.0.2.113",{report:{
   source:{target:{userInput:"worker:0.9"}},
   matches:[{vulnerability:{id:"CVE-2026-0002",severity:"High",
     description:"curl credential leak",fix:{versions:["8.5.0"]}},
    artifact:{name:"curl",version:"8.4.0"}}]}}),
  base("vault","sample-vault","192.0.2.114",{
   health:{sealed:false,standby:false,version:"1.17",cluster_name:"vault-prod"},
   mounts:{data:{"secret/":{type:"kv"},"pki/":{type:"pki"}}},
   auth:{data:{"token/":{type:"token"},"oidc/":{type:"oidc"}}}}),
  base("cloudflare-waf","sample-cloudflare","api.cloudflare.com",{
   zone:{result:{id:"zone-sample",name:"example.com",status:"active"}},
   events:{result:[{ray_id:"ray1",action:"block",rule_id:"waf-sqli",
     method:"GET",host:"example.com",uri:"/login?id=1%20OR%201=1",
     client_ip:"198.51.100.23",user_agent:"sqlmap"}]}})];
}
