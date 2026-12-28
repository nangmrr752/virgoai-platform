// Connector Hub Phase 2: read-only network-device adapters.
// Vendor REST adapters are proven against local stub servers in tests
// and preview E2E; no live vendor device is claimed. NETCONF is a
// fixed read profile with stub transport; SSH fixed profiles run
// through the isolated ssh-winrm-executor when configured.
import { many } from "./text.mjs";
const str=(v,max=300)=>String(v??"").trim().slice(0,max);
const arr=v=>Array.isArray(v)?v:v&&typeof v==="object"?Object.values(v):[];
const num=v=>{const n=Number(v);return Number.isFinite(n)?n:null;};
const bool=v=>v===true||v==="true"||v==="yes"||v===1||v==="1";
const first=(...xs)=>xs.find(x=>x!==undefined&&x!==null&&x!=="");

export const NETWORK_ADAPTERS={
 mikrotik:{label:"MikroTik RouterOS REST",vendor:"MikroTik",kind:"router",
  auth:"basic",description:"RouterOS REST read: system resource, interfaces, addresses, VLANs, ARP, routes and neighbors."},
 unifi:{label:"Ubiquiti UniFi",vendor:"Ubiquiti",kind:"controller",
  auth:"basic",description:"UniFi controller read: devices, clients, networks/VLANs, health and uplink topology hints."},
 cisco:{label:"Cisco IOS-XE RESTCONF",vendor:"Cisco",kind:"router",
  auth:"basic",description:"IOS-XE RESTCONF/YANG read: interfaces, ARP, routes and version data."},
 arista:{label:"Arista eAPI",vendor:"Arista",kind:"switch",
  auth:"basic",description:"Arista eAPI fixed show commands: version, interfaces, VLANs, ARP, routes and LLDP."},
 pfsense:{label:"pfSense REST API",vendor:"Netgate",kind:"firewall",
  auth:"api-key",description:"pfSense REST read: system status, interfaces, gateways and ARP table."},
 opnsense:{label:"OPNsense API",vendor:"OPNsense",kind:"firewall",
  auth:"basic",description:"OPNsense API read: system status, interfaces, gateways, ARP and routes."}};
export const NETWORK_SSH_PROFILES={
 "cisco-show":{label:"Cisco IOS-XE show",commands:["show version","show interfaces status","show vlan brief","show ip arp","show ip route summary","show lldp neighbors"]},
 "arista-show":{label:"Arista EOS show",commands:["show version","show interfaces status","show vlan","show ip arp","show ip route summary","show lldp neighbors"]},
 "mikrotik-read":{label:"MikroTik read",commands:["/system resource print","/interface print","/interface vlan print","/ip arp print","/ip route print"]},
 "pfsense-read":{label:"pfSense/OPNsense read",commands:["ifconfig","netstat -rn","arp -an"]}};
export const NETCONF_PROFILES={
 "ietf-interfaces":{label:"IETF interfaces + IP",
  filter:"<interfaces xmlns=\"urn:ietf:params:xml:ns:yang:ietf-interfaces\"/><interfaces-state xmlns=\"urn:ietf:params:xml:ns:yang:ietf-interfaces\"/>"},
 "ietf-routing":{label:"IETF routing + ARP",
  filter:"<routing xmlns=\"urn:ietf:params:xml:ns:yang:ietf-routing\"/><arp xmlns=\"urn:ietf:params:xml:ns:yang:ietf-ip\"/>"},
 "openconfig-network":{label:"OpenConfig interfaces/VLANs",
  filter:"<interfaces xmlns=\"http://openconfig.net/yang/interfaces\"/><vlans xmlns=\"http://openconfig.net/yang/vlan\"/>"},
 "cisco-iosxe-native":{label:"Cisco IOS-XE native read",
  filter:"<native xmlns=\"http://cisco.com/ns/yang/Cisco-IOS-XE-native\"><version/><interface/></native>"}};
export function buildNetconfRpc(profile){
 const p=NETCONF_PROFILES[profile];
 if(!p)throw Object.assign(Error("Choose a fixed NETCONF read profile"),{status:400,public:true});
 return `<?xml version="1.0" encoding="UTF-8"?>\n<rpc message-id="virgo-read-1" xmlns="urn:ietf:params:xml:ns:netconf:base:1.0"><get><filter type="subtree">${p.filter}</filter></get></rpc>`;
}
export function parseNetconfXml(xml){
 const text=str(xml,200000);
 const tag=name=>[...text.matchAll(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`,"g"))]
  .map(m=>m[1]);
 const leaf=(body,name)=>str(body.match(new RegExp(`<${name}(?:\\s[^>]*)?>([^<]*)</${name}>`))?.[1],200);
 const interfaces=tag("interface").slice(0,200).map(body=>({
  name:leaf(body,"name"),status:leaf(body,"oper-status")||leaf(body,"admin-status")||"unknown",
  mac:leaf(body,"phys-address"),description:leaf(body,"description")})).filter(x=>x.name);
 return {interfaces,vlans:tag("vlan").slice(0,200).map(body=>({
   id:num(leaf(body,"vlan-id")||leaf(body,"id")),name:leaf(body,"name")})).filter(x=>x.id||x.name),
  routes:tag("route").slice(0,200).map(body=>({
   destination:leaf(body,"destination-prefix")||leaf(body,"destination"),
   gateway:leaf(body,"next-hop-address")||leaf(body,"gateway")})).filter(x=>x.destination)};
}
function cleanInterface(x={}){
 return {name:str(first(x.name,x.interface,x.ifname,x.id),160),
  status:str(first(x.status,x.state,x.oper_status,x.operStatus,
   x.running===true?"up":x.running===false?"down":undefined,
   x.enabled===true?"up":x.enabled===false?"down":undefined,"unknown"),40).toLowerCase(),
  admin_status:str(first(x.admin_status,x.adminStatus,x.enabled===true?"up":undefined,""),40).toLowerCase(),
  mac:str(first(x.mac,x.mac_address,x.macAddress,x.phys_address,x.physAddress),40),
  address:str(first(x.address,x.ip,x.ipv4,x.ip_address,x.ipAddress),120),
  vlan:first(x.vlan,x.vlan_id,x.vlanId,num(x.tag))??"",
  speed_mbps:num(first(x.speed_mbps,x.speedMbps,x.speed)),
  description:str(first(x.description,x.descr,x.comment),240),
  neighbor:str(first(x.neighbor,x.neighbor_name,x.lldp_neighbor,x.uplink),200)};
}
function cleanVlan(x={}){
 if(typeof x==="number"||typeof x==="string")return {id:num(x),name:""};
 return {id:num(first(x.id,x.vlan,x.vlan_id,x.vlanId,x.tag)),
  name:str(first(x.name,x.description,x.descr),160),
  interfaces:arr(first(x.interfaces,x.ports,x.members,[])).map(v=>str(v?.name||v,120)).slice(0,100)};
}
function cleanArp(x={}){
 return {ip:str(first(x.ip,x.address,x.ip_address,x.ipAddress),80),
  mac:str(first(x.mac,x.mac_address,x["mac-address"],x.macAddress,x.phys_address,x.physAddress),40),
  interface:str(first(x.interface,x.ifname,x.device),160),
  hostname:str(first(x.hostname,x.name),160)};
}
function cleanRoute(x={}){
 return {destination:str(first(x.destination,x.dst_address,x["dst-address"],x.dst,x.prefix,x.network,x.destination_prefix),120),
  gateway:str(first(x.gateway,x.next_hop,x.nextHop,x.nexthop,x.via),120),
  interface:str(first(x.interface,x.ifname,x.device,x.output_interface),160),
  protocol:str(first(x.protocol,x.proto,x.type,x.source),60),
  distance:num(first(x.distance,x.metric,x.admin_distance))};
}
export function topologyHints({interfaces=[],arp=[],routes=[],vlans=[],neighbors=[]}={}){
 const hints=[];
 for(const i of interfaces)if(i.neighbor)hints.push({type:"link",from:i.name,to:i.neighbor,
  evidence:"LLDP/uplink neighbor reported by device"});
 for(const n of neighbors)hints.push({type:"link",
  from:str(first(n.interface,n.local_interface,n.port),160),
  to:str(first(n.neighbor,n.name,n.system_name,n.remote),200),
  evidence:"Neighbor table reported by device"});
 for(const a of arp.slice(0,100))if(a.ip)hints.push({type:"endpoint",
  from:a.interface||"arp",to:a.hostname?`${a.hostname} (${a.ip})`:a.ip,
  mac:a.mac||"",evidence:"ARP table entry"});
 for(const r of routes)if(r.gateway&&!/^(0\.0\.0\.0\/0|::\/0|default)$/.test(r.destination))
  hints.push({type:"next-hop",from:r.destination,to:r.gateway,
   evidence:`Route via ${r.interface||"unknown interface"}`});
 for(const v of vlans)for(const p of v.interfaces||[])
  hints.push({type:"vlan-member",from:p,to:`VLAN ${v.id??v.name}`,
   evidence:"VLAN membership reported by device"});
 const seen=new Set();
 return hints.filter(h=>{const k=JSON.stringify(h);
  if(seen.has(k)||(!h.from&&!h.to))return false;seen.add(k);return true;}).slice(0,200);
}
function deviceResult(adapter,detail,{name,kind,model,version,serial,interfaces=[],vlans=[],arp=[],routes=[],neighbors=[],extraAssets=[],events=[]}={}){
 const meta=NETWORK_ADAPTERS[adapter]||{};
 const ifs=interfaces.map(cleanInterface).filter(x=>x.name).slice(0,300);
 const vls=vlans.map(cleanVlan).filter(x=>x.id||x.name).slice(0,300);
 const arps=arp.map(cleanArp).filter(x=>x.ip||x.mac).slice(0,500);
 const rts=routes.map(cleanRoute).filter(x=>x.destination).slice(0,500);
 const hints=topologyHints({interfaces:ifs,arp:arps,routes:rts,vlans:vls,neighbors});
 const down=ifs.filter(i=>/down|disabled|notconnect/.test(i.status)&&
  !/down|disabled/.test(i.admin_status));
 const outEvents=[...events];
 for(const i of down.slice(0,50))outEvents.push({
  external_id:`interface-down:${i.name}`,severity:"medium",
  title:`Interface down: ${i.name}`,
  summary:`${name||detail.host||adapter} reports ${i.name} ${i.status}.`,
  detail:{asset:detail.host||name||"",source:adapter,interface:i.name}});
 outEvents.push({external_id:`network-sync:${adapter}`,severity:"info",
  title:`${meta.label||adapter} inventory read`,
  summary:`${many(ifs.length, "interface(s)")}, ${many(vls.length, "VLAN(s)")}, ${many(arps.length, "ARP entr(ies)")}, ${many(rts.length, "route(s)")}, ${many(hints.length, "topology hint(s)")}.`,
  detail:{asset:detail.host||name||"",source:adapter}});
 return {assets:[{external_id:detail.host||name||adapter,
   name:str(name||detail.name||detail.host||meta.label,240),
   kind:kind||meta.kind||"network-device",address:detail.host||"",
   status:down.length?"degraded":"up",
   detail:{vendor:meta.vendor||"",model:str(model,160),version:str(version,120),
    serial:str(serial,120),adapter,proof:"stub-proven-adapter",
    network:{interfaces:ifs,vlans:vls,arp:arps,routes:rts,topology:hints,
     counts:{interfaces:ifs.length,vlans:vls.length,arp:arps.length,
      routes:rts.length,topology:hints.length}}}} ,...extraAssets],
  events:outEvents.slice(0,200),
  note:`${meta.label||adapter} read-only sync: ${ifs.length} interfaces, ${vls.length} VLANs, ${arps.length} ARP, ${rts.length} routes`};
}
const list=(v,...keys)=>{for(const k of keys){const x=k.split(".").reduce((o,p)=>o?.[p],v);
 if(Array.isArray(x))return x;}return Array.isArray(v)?v:[];};
export function normalizeNetworkPayload(adapter,payloads={},detail={}){
 if(adapter==="mikrotik"){
  const r=payloads.resource||{};
  const addresses=list(payloads.addresses);
  const interfaces=list(payloads.interfaces).map(i=>({...i,
   address:addresses.find(a=>a.interface===i.name)?.address||""}));
  return deviceResult(adapter,detail,{name:r["identity"]||detail.host,
   model:r["board-name"]||r.platform,version:r.version,interfaces,
   vlans:list(payloads.vlans),arp:list(payloads.arp),
   routes:list(payloads.routes),neighbors:list(payloads.neighbors)});
 }
 if(adapter==="unifi"){
  const devices=list(payloads.devices,"data");
  const clients=list(payloads.clients,"data");
  const networks=list(payloads.networks,"data");
  const health=list(payloads.health,"data");
  const firstDev=devices[0]||{};
  const interfaces=devices.flatMap(d=>arr(d.port_table||d.ethernet_table).map(p=>({
   name:`${d.name||d.mac}:${p.name||p.port_idx}`,status:p.up?"up":"down",
   mac:p.mac||d.mac,speed_mbps:p.speed,neighbor:p.uplink||d.uplink?.name||""})));
  const extraAssets=devices.slice(0,200).map(d=>({
   external_id:str(d.mac||d._id||d.name,200),name:str(d.name||d.model||d.mac,240),
   kind:str(d.type||"unifi-device",80),address:str(d.ip||d.mac,120),
   status:d.state===1||d.adopted?"up":"unknown",
   detail:{vendor:"Ubiquiti",model:str(d.model,120),version:str(d.version,80),
    adapter,network:{clients:clients.filter(c=>c.ap_mac===d.mac).length,
     uplink:str(d.uplink?.name||d.uplink?.mac,160)}}}));
  const events=health.filter(h=>h.status&&h.status!=="ok").map((h,i)=>({
   external_id:`unifi-health:${h.subsystem||i}`,severity:"medium",
   title:`UniFi subsystem ${h.subsystem||"health"} ${h.status}`,
   summary:str(h.status,300),detail:{source:adapter}}));
  return deviceResult(adapter,detail,{name:detail.name||"UniFi controller",
   model:firstDev.model,version:firstDev.version,interfaces,
   vlans:networks.map(n=>({id:n.vlan,name:n.name,interfaces:[]})),
   arp:clients.map(c=>({ip:c.ip,mac:c.mac,hostname:c.hostname||c.name,
    interface:c.ap_mac||c.sw_mac||""})),routes:[],extraAssets,events});
 }
 if(adapter==="cisco"){
  const ifs=list(payloads.interfaces,"ietf-interfaces:interfaces.interface",
   "interfaces.interface","interface");
  const arpRows=list(payloads.arp,"Cisco-IOS-XE-arp-oper:arp-data.arp-vrf",
   "arp-data.arp-vrf","arp");
  const arp=arpRows.flatMap(v=>arr(v["arp-oper"]||v.arp||v));
  const routeRows=list(payloads.routes,
   "ietf-routing:routing.routing-instance","routing.routing-instance","routes");
  const routes=routeRows.flatMap(inst=>arr(inst.ribs?.rib||inst.rib).flatMap(rib=>
   arr(rib.routes?.route||rib.route)));
  const version=payloads.version?.["Cisco-IOS-XE-native:native"]?.version||
   payloads.version?.native?.version||payloads.version?.version||"";
  return deviceResult(adapter,detail,{name:detail.host,version,
   interfaces:ifs.map(i=>({name:i.name,status:i["oper-status"]||i.enabled,
    admin_status:i.enabled===false?"down":"up",
    mac:i["phys-address"],description:i.description,
    address:i["ietf-ip:ipv4"]?.address?.[0]?.ip||i.ipv4?.address?.[0]?.ip||""})),
   vlans:list(payloads.vlans,"Cisco-IOS-XE-vlan-oper:vlans.vlan","vlans.vlan","vlan"),
   arp:arp.map(a=>({ip:a.address||a.ip,mac:a["hardware-address"]||a.mac,
    interface:a.interface})),
   routes:routes.map(r=>({destination:r["destination-prefix"]||r.destination,
    gateway:r["next-hop"]?.["next-hop-address"]||r.gateway,
    interface:r["next-hop"]?.["outgoing-interface"]||r.interface,
    protocol:r["source-protocol"]||r.protocol}))});
 }
 if(adapter==="arista"){
  const result=payloads.result||payloads;
  const rows=Array.isArray(result)?result:[];
  const version=rows[0]||payloads.version||{};
  const ifObj=rows[1]?.interfaces||payloads.interfaces?.interfaces||payloads.interfaces||{};
  const vlanObj=rows[2]?.vlans||payloads.vlans?.vlans||payloads.vlans||{};
  const arpRows=rows[3]?.ipV4Neighbors||payloads.arp?.ipV4Neighbors||list(payloads.arp);
  const routeObj=rows[4]?.vrfs?.default?.routes||payloads.routes?.vrfs?.default?.routes||payloads.routes||{};
  const lldp=rows[5]?.lldpNeighbors||payloads.lldp?.lldpNeighbors||[];
  return deviceResult(adapter,detail,{name:version.hostname||detail.host,
   model:version.modelName,version:version.version,serial:version.serialNumber,
   interfaces:Object.entries(ifObj).map(([name,i])=>({name,
    status:i.interfaceStatus||i.lineProtocolStatus,mac:i.physicalAddress,
    address:i.interfaceAddress?.[0]?.primaryIp?.address||"",
    description:i.description,speed_mbps:i.bandwidth?i.bandwidth/1000000:null})),
   vlans:Object.entries(vlanObj).map(([id,v])=>({id,name:v.name,
    interfaces:Object.keys(v.interfaces||{})})),
   arp:arr(arpRows).map(a=>({ip:a.address,mac:a.hwAddress,interface:a.interface})),
   routes:Object.entries(routeObj).map(([destination,r])=>({destination,
    gateway:r.vias?.[0]?.nexthopAddr,interface:r.vias?.[0]?.interface,
    protocol:r.routeType,distance:r.preference})),
   neighbors:arr(lldp).map(n=>({interface:n.port,neighbor:n.neighborDevice}))});
 }
 if(adapter==="pfsense"||adapter==="opnsense"){
  const system=payloads.system?.data||payloads.system||{};
  const ifs=list(payloads.interfaces,"data","interfaces");
  const gateways=list(payloads.gateways,"data","gateways","rows");
  const arp=list(payloads.arp,"data","arp","rows");
  const routes=list(payloads.routes,"data","routes","rows");
  const events=gateways.filter(g=>/down|offline|loss/i.test(str(g.status||g.state)))
   .map((g,i)=>({external_id:`gateway-down:${g.name||i}`,severity:"high",
    title:`Gateway down: ${g.name||g.gateway||"gateway"}`,
    summary:str(g.status||g.state,300),detail:{source:adapter}}));
  return deviceResult(adapter,detail,{
   name:system.hostname||system.name||detail.host,
   model:system.platform||system.model,version:system.version||system.product_version,
   interfaces:ifs.map(i=>({name:i.name||i.descr||i.interface,
    status:i.status||i.state||(i.enabled===false?"down":"up"),
    mac:i.macaddr||i.mac,address:i.ipaddr||i.ipv4||i.address,
    description:i.descr||i.description})),
   vlans:list(payloads.vlans,"data","vlans"),arp,routes:[
    ...routes,...gateways.map(g=>({destination:"default",gateway:g.gateway||g.address,
     interface:g.interface,protocol:"gateway"}))],events});
 }
 throw Object.assign(Error(`Unsupported network adapter ${adapter}`),{status:400,public:true});
}
async function optional(request,path,opts={}){
 try{return await request(path,opts);}catch{return null;}
}
export async function syncNetworkAdapter(detail,credentials,request){
 const adapter=detail.adapter;
 if(adapter==="mikrotik"){
  const resource=await request("/rest/system/resource");
  const [interfaces,addresses,vlans,arp,routes,neighbors]=await Promise.all([
   optional(request,"/rest/interface"),optional(request,"/rest/ip/address"),
   optional(request,"/rest/interface/vlan"),optional(request,"/rest/ip/arp"),
   optional(request,"/rest/ip/route"),optional(request,"/rest/ip/neighbor")]);
  return normalizeNetworkPayload(adapter,{resource:resource.json,
   interfaces:interfaces?.json,addresses:addresses?.json,vlans:vlans?.json,
   arp:arp?.json,routes:routes?.json,neighbors:neighbors?.json},detail);
 }
 if(adapter==="unifi"){
  const os=detail.controller_type==="unifi-os";
  const login=await request(os?"/api/auth/login":"/api/login",{
   method:"POST",auth:"none",body:{username:detail.username,
    password:credentials.password||credentials.token||"",remember:false}});
  const cookie=arr(login.headers?.["set-cookie"]).map(x=>str(x).split(";")[0])
   .filter(Boolean).join("; ");
  if(!cookie)throw Object.assign(Error("UniFi login returned no session cookie"),
   {status:502,public:true});
  const prefix=os?"/proxy/network":"";
  const site=encodeURIComponent(detail.site||"default");
  const headers={cookie};
  const devices=await request(`${prefix}/api/s/${site}/stat/device`,{auth:"none",headers});
  const [clients,networks,health]=await Promise.all([
   optional(request,`${prefix}/api/s/${site}/stat/sta`,{auth:"none",headers}),
   optional(request,`${prefix}/api/s/${site}/rest/networkconf`,{auth:"none",headers}),
   optional(request,`${prefix}/api/s/${site}/stat/health`,{auth:"none",headers})]);
  return normalizeNetworkPayload(adapter,{devices:devices.json,
   clients:clients?.json,networks:networks?.json,health:health?.json},detail);
 }
 if(adapter==="cisco"){
  const headers={accept:"application/yang-data+json"};
  const interfaces=await request("/restconf/data/ietf-interfaces:interfaces",{headers});
  const [arp,routes,version]=await Promise.all([
   optional(request,"/restconf/data/Cisco-IOS-XE-arp-oper:arp-data",{headers}),
   optional(request,"/restconf/data/ietf-routing:routing",{headers}),
   optional(request,"/restconf/data/Cisco-IOS-XE-native:native/version",{headers})]);
  return normalizeNetworkPayload(adapter,{interfaces:interfaces.json,
   arp:arp?.json,routes:routes?.json,version:version?.json},detail);
 }
 if(adapter==="arista"){
  const cmds=["show version","show interfaces","show vlan","show ip arp",
   "show ip route","show lldp neighbors"];
  const r=await request("/command-api",{method:"POST",body:{
   jsonrpc:"2.0",method:"runCmds",params:{version:1,cmds,format:"json"},
   id:"virgo-read"}});
  if(r.json?.error)throw Object.assign(
   Error(`Arista eAPI error: ${str(r.json.error.message||r.json.error,300)}`),
   {status:502,public:true});
  return normalizeNetworkPayload(adapter,{result:r.json?.result||[]},detail);
 }
 if(adapter==="pfsense"){
  const system=await request("/api/v1/status/system");
  const [interfaces,gateways,arp]=await Promise.all([
   optional(request,"/api/v1/interface"),optional(request,"/api/v1/status/gateway"),
   optional(request,"/api/v1/diagnostics/arp_table")]);
  return normalizeNetworkPayload(adapter,{system:system.json,
   interfaces:interfaces?.json,gateways:gateways?.json,arp:arp?.json},detail);
 }
 if(adapter==="opnsense"){
  const system=await request("/api/core/system/status");
  const [interfaces,gateways,arp,routes]=await Promise.all([
   optional(request,"/api/interfaces/overview/export"),
   optional(request,"/api/routes/gateway/status"),
   optional(request,"/api/diagnostics/interface/getArp"),
   optional(request,"/api/routes/routes/search")]);
  return normalizeNetworkPayload(adapter,{system:system.json,
   interfaces:interfaces?.json,gateways:gateways?.json,arp:arp?.json,
   routes:routes?.json},detail);
 }
 throw Object.assign(Error(`Unsupported network adapter ${adapter}`),{status:400,public:true});
}
export function normalizeSnmpTables(detail,system={},tables={}){
 const byIndex=(rows)=>new Map(rows.map(r=>[r.index,r.value]));
 const descr=byIndex(tables.ifDescr||[]),oper=byIndex(tables.ifOperStatus||[]),
  admin=byIndex(tables.ifAdminStatus||[]),mac=byIndex(tables.ifPhysAddress||[]),
  speed=byIndex(tables.ifSpeed||[]);
 const addrRows=tables.ipAdEntAddr||[],addrIf=byIndex(tables.ipAdEntIfIndex||[]);
 const addressByIf=new Map(addrRows.map(r=>[String(addrIf.get(r.index)||""),r.value]));
 const interfaces=[...descr.entries()].map(([index,name])=>({name,
  status:Number(oper.get(index))===1?"up":"down",
  admin_status:Number(admin.get(index))===1?"up":"down",
  mac:mac.get(index)||"",address:addressByIf.get(String(index))||"",
  speed_mbps:speed.get(index)?Number(speed.get(index))/1000000:null}));
 const vlanNames=tables.dot1qVlanStaticName||[];
 const arpPhys=byIndex(tables.ipNetToMediaPhysAddress||[]),
  arpIf=byIndex(tables.ipNetToMediaIfIndex||[]);
 const arp=(tables.ipNetToMediaNetAddress||[]).map(r=>({ip:r.value,
  mac:arpPhys.get(r.index)||"",interface:descr.get(String(arpIf.get(r.index)||""))||""}));
 const routeNext=byIndex(tables.ipRouteNextHop||[]),
  routeIf=byIndex(tables.ipRouteIfIndex||[]),routeType=byIndex(tables.ipRouteType||[]);
 const routes=(tables.ipRouteDest||[]).map(r=>({destination:r.value,
  gateway:routeNext.get(r.index)||"",
  interface:descr.get(String(routeIf.get(r.index)||""))||"",
  protocol:String(routeType.get(r.index)||"")}));
 return deviceResult("generic-snmp",detail,{
  name:system.sysName||detail.host,model:"SNMP device",
  version:system.sysDescr||"SNMPv2c",interfaces,
  vlans:vlanNames.map(r=>({id:num(r.index),name:r.value})),arp,routes});
}
export function sampleNetworkData(){
 const base=(adapter,name,host,payloads)=>({catalog_key:adapter,name,host,
  category:"network",status:"sample",proof:"stub",
  ...normalizeNetworkPayload(adapter,payloads,{host,name,adapter})});
 return [
  base("mikrotik","sample-mikrotik","192.0.2.1",{
   resource:{identity:"sample-mikrotik","board-name":"RB5009",version:"7.15"},
   interfaces:[{name:"ether1",running:true,mac_address:"00:11:22:33:44:01"},
    {name:"ether2",running:false,mac_address:"00:11:22:33:44:02"}],
   addresses:[{interface:"ether1",address:"192.0.2.1/24"}],
   vlans:[{name:"staff","vlan-id":10,interface:"ether1"}],
   arp:[{address:"192.0.2.20","mac-address":"00:aa:bb:cc:dd:01",interface:"ether1"}],
   routes:[{"dst-address":"0.0.0.0/0",gateway:"192.0.2.254"}]}),
  base("unifi","sample-unifi","192.0.2.2",{devices:{data:[
    {name:"ap-office",model:"U6-Pro",version:"7.0",mac:"00:11:22:33:44:10",
     ip:"192.0.2.11",state:1,adopted:true,port_table:[{name:"eth0",up:true,speed:1000}]}]},
   clients:{data:[{hostname:"laptop-01",ip:"192.0.2.31",mac:"00:aa:bb:cc:dd:02",ap_mac:"00:11:22:33:44:10"}]},
   networks:{data:[{name:"Staff",vlan:10}]},health:{data:[{subsystem:"wlan",status:"ok"}]}}),
  base("cisco","sample-cisco","192.0.2.3",{interfaces:{"ietf-interfaces:interfaces":{interface:[
    {name:"GigabitEthernet0/0",enabled:true,"oper-status":"up","phys-address":"00:11:22:33:44:20",
     "ietf-ip:ipv4":{address:[{ip:"192.0.2.3"}]}}]}},
   arp:{"Cisco-IOS-XE-arp-oper:arp-data":{"arp-vrf":[{"arp-oper":[
    {address:"192.0.2.40","hardware-address":"00:aa:bb:cc:dd:03",interface:"GigabitEthernet0/0"}]}]}},
   routes:{"ietf-routing:routing":{"routing-instance":[{ribs:{rib:[{routes:{route:[
    {"destination-prefix":"0.0.0.0/0","next-hop":{"next-hop-address":"192.0.2.254",
     "outgoing-interface":"GigabitEthernet0/0"}}]}}]}}]}},
   version:{"Cisco-IOS-XE-native:native":{version:"17.9"}}}),
  base("arista","sample-arista","192.0.2.4",{result:[
   {hostname:"sample-arista",modelName:"DCS-7050",version:"4.32",serialNumber:"SAMPLE"},
   {interfaces:{Ethernet1:{interfaceStatus:"connected",physicalAddress:"00:11:22:33:44:30",bandwidth:10000000000}}},
   {vlans:{10:{name:"staff",interfaces:{Ethernet1:{}}}}},
   {ipV4Neighbors:[{address:"192.0.2.50",hwAddress:"00:aa:bb:cc:dd:04",interface:"Ethernet1"}]},
   {vrfs:{default:{routes:{"0.0.0.0/0":{routeType:"static",vias:[{nexthopAddr:"192.0.2.254",interface:"Ethernet1"}]}}}}},
   {lldpNeighbors:[{port:"Ethernet1",neighborDevice:"core-router"}]}]}),
  base("pfsense","sample-pfsense","192.0.2.5",{
   system:{data:{hostname:"sample-pfsense",version:"2.7"}},
   interfaces:{data:[{name:"wan",status:"up",ipaddr:"192.0.2.5",macaddr:"00:11:22:33:44:40"}]},
   gateways:{data:[{name:"WAN_GW",gateway:"192.0.2.254",status:"online",interface:"wan"}]},
   arp:{data:[{ip:"192.0.2.60",mac:"00:aa:bb:cc:dd:05",interface:"wan"}]}}),
  base("opnsense","sample-opnsense","192.0.2.6",{
   system:{hostname:"sample-opnsense",product_version:"24.7"},
   interfaces:[{name:"wan",status:"up",ipv4:"192.0.2.6",mac:"00:11:22:33:44:50"}],
   gateways:[{name:"WAN_GW",gateway:"192.0.2.254",status:"online",interface:"wan"}],
   arp:[{ip:"192.0.2.70",mac:"00:aa:bb:cc:dd:06",interface:"wan"}],
   routes:[{destination:"0.0.0.0/0",gateway:"192.0.2.254",interface:"wan"}]})];
}
