// Cloud asset inventory (Operations → Governance → Assets): ingest an
// AWS / GCP / Azure resource export (or a generic JSON/CSV list), score
// public exposure, sensitive open ports, encryption and owner/environment
// coverage per asset, keep inventory snapshots and diff each new snapshot
// against the previous one. Virgo holds no cloud credentials and never
// changes a resource — it inventories what you paste/upload; see
// docs/cloud-assets.md.
import { many } from "./text.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=300)=>String(v??"").trim().slice(0,max);
const MAX_CONTENT=500000,MAX_ASSETS=2000;
const SENSITIVE_PORTS=new Set([21,22,23,3389,3306,5432,1433,1521,27017,
  6379,9200,11211,2375,6443]);
export function tagMap(tags){
  const out={};
  if(Array.isArray(tags))for(const t of tags){
    const k=str(t?.Key||t?.key,80).toLowerCase();
    if(k)out[k]=str(t?.Value??t?.value,160);
  }else if(tags&&typeof tags==="object")
    for(const[k,v]of Object.entries(tags))
      out[str(k,80).toLowerCase()]=str(v,160);
  return out;
}
const pick=(tags,keys)=>{for(const k of keys)if(tags[k])return tags[k];return "";};
export function assetCategory(type){
  const t=str(type,160).toLowerCase();
  if(/bucket|storage|blob|s3|gcs|file|disk|volume|efs|fsx/.test(t))return "storage";
  if(/rds|sql|database|cosmos|dynamo|redis|elasticache|firestore|bigquery|aurora|postgres|mysql/.test(t))return "database";
  if(/securitygroup|security-group|firewall|vpc|vnet|network|loadbalancer|load-balancer|gateway|route|subnet|nsg/.test(t))return "network";
  if(/iam|user|role|serviceaccount|service-account|identity|policy|keyvault|secret/.test(t))return "identity";
  if(/eks|gke|aks|kubernetes|cluster|ecs|container|cloudrun|cloud-run/.test(t))return "container";
  if(/lambda|function|serverless/.test(t))return "serverless";
  if(/instance|virtualmachine|virtual-machine|\bvm\b|ec2|compute|server/.test(t))return "compute";
  return "other";
}
const boolish=v=>v===true||/^(true|yes|enabled|public)$/i.test(str(v,20))?true:
  v===false||/^(false|no|disabled|private)$/i.test(str(v,20))?false:null;
function baseAsset(a){
  const tags=tagMap(a.tags||a.labels);
  const type=str(a.type,160)||"resource";
  const provider=/aws|amazon/i.test(a.provider||"")?"aws":
    /gcp|google/i.test(a.provider||"")?"gcp":
    /azure|microsoft/i.test(a.provider||"")?"azure":"generic";
  const name=str(a.name,200);
  const account=str(a.account,160);
  const id=str(a.id,400)||[provider,account,type,name].join("|");
  return {id,name,provider,type,category:assetCategory(type),account,
    region:str(a.region,120),
    environment:str(a.environment,60)||
      pick(tags,["environment","env","stage","lifecycle"]),
    owner:str(a.owner,120)||
      pick(tags,["owner","team","owned-by","ownedby","contact","maintainer"]),
    criticality:(str(a.criticality,30)||
      pick(tags,["criticality","critical","tier"])).toLowerCase(),
    state:str(a.state,60).toLowerCase(),
    exposure:a.exposure==="public"||a.exposure==="private"?a.exposure:"unknown",
    public_storage:a.public_storage===true,
    sensitive_ports:[...new Set((a.sensitive_ports||[])
      .map(Number).filter(n=>SENSITIVE_PORTS.has(n)))].sort((x,y)=>x-y),
    open_ports:[...new Set((a.open_ports||[]).map(Number)
      .filter(n=>n>0&&n<65536))].sort((x,y)=>x-y).slice(0,30),
    encrypted:a.encrypted===true||a.encrypted===false?a.encrypted:null,
    endpoint:str(a.endpoint,240).replace(/(\/\/)[^/@\s]+@/,"$1***@"),
    created_at:str(a.created_at,60)};
}
export function scoreAsset(a){
  let score=0;const reasons=[];
  const add=(pts,why)=>{score+=pts;reasons.push(`${why} (+${pts})`);};
  if(a.public_storage)add(50,"publicly readable storage");
  else if(a.exposure==="public")add(32,"publicly reachable");
  else if(a.exposure==="unknown"&&
    ["storage","database"].includes(a.category))
    add(10,"exposure unknown for a data resource");
  if(a.sensitive_ports.length)
    add(38,`sensitive ports open to the world: ${a.sensitive_ports.join(", ")}`);
  else if(a.open_ports.length)
    add(14,`ports open to the world: ${a.open_ports.slice(0,8).join(", ")}`);
  if(a.encrypted===false)add(22,"encryption reported off");
  if(!a.owner)add(12,"no owner tag");
  if(!a.environment)add(8,"no environment tag");
  if(/stopped|deallocated|terminated|deleted/.test(a.state))
    add(8,`state ${a.state} — confirm it should still exist / be billed`);
  if(a.exposure==="public"&&/high|critical|prod/.test(a.criticality))
    add(10,"public and marked high-criticality");
  score=Math.min(100,score);
  return {score,level:score>=70?"critical":score>=40?"high":
    score>=15?"medium":score>0?"low":"ok",reasons};
}
function worldPorts(rules){
  const open=new Set();
  const addRange=(from,to)=>{
    const lo=Number(from),hi=Number(to??from);
    if(!Number.isFinite(lo))return;
    if(lo<=0&&hi>=65535){for(const p of SENSITIVE_PORTS)open.add(p);return;}
    for(let p=Math.max(1,lo);p<=Math.min(65535,hi||lo);p++)
      if(SENSITIVE_PORTS.has(p)||hi-lo<20)open.add(p);
  };
  for(const r of rules||[]){
    const cidrs=[...(r.IpRanges||[]).map(x=>x.CidrIp),
      ...(r.Ipv6Ranges||[]).map(x=>x.CidrIpv6),
      r.sourceRange,r.sourceAddressPrefix,
      ...(r.sourceAddressPrefixes||[])].filter(Boolean).map(String);
    const world=cidrs.some(c=>["0.0.0.0/0","::/0","*","Internet","Any"]
      .includes(c));
    if(!world)continue;
    if(r.IpProtocol==="-1"||r.protocol==="all")addRange(0,65535);
    else if(r.FromPort!==undefined)addRange(r.FromPort,r.ToPort);
    else for(const p of [].concat(r.ports||r.destinationPortRange||
      r.destinationPortRanges||[])){
      const m=String(p).match(/^(\d+)(?:-(\d+))?$/);
      if(m)addRange(m[1],m[2]||m[1]);else if(p==="*")addRange(0,65535);
    }
  }
  return [...open];
}
function awsConfig(item){
  let cfg=item.configuration||{};
  if(typeof cfg==="string"){try{cfg=JSON.parse(cfg);}catch{cfg={};}}
  const tags=item.tags||cfg.tags||cfg.Tags;
  const ports=worldPorts(cfg.ipPermissions||cfg.IpPermissions);
  const pub=cfg.publiclyAccessible??cfg.PubliclyAccessible;
  const publicIp=cfg.publicIpAddress||cfg.PublicIpAddress;
  const enc=cfg.storageEncrypted??cfg.encrypted??cfg.Encrypted??
    cfg.serverSideEncryptionConfiguration;
  return baseAsset({provider:"aws",id:item.arn||item.ARN||
      `${item.accountId||""}|${item.resourceType}|${item.resourceId}`,
    name:tagMap(tags).name||item.resourceName||item.resourceId,
    type:item.resourceType,account:item.accountId,region:item.awsRegion,
    tags,state:cfg.state?.name||cfg.status||cfg.Status,
    exposure:pub===true||publicIp||ports.length?"public":
      pub===false?"private":"unknown",
    public_storage:/bucket/i.test(item.resourceType||"")&&
      (cfg.policyStatus?.IsPublic===true||cfg.public===true),
    open_ports:ports,sensitive_ports:ports,endpoint:publicIp,
    encrypted:boolish(enc)??(enc?true:null),
    created_at:item.resourceCreationTime||cfg.creationDate});
}
function awsArn(mapping){
  const arn=str(mapping.ResourceARN,400);
  const parts=arn.split(":");
  const resource=parts.slice(5).join(":");
  const seg=resource.split(/[/:]/).filter(Boolean);
  return baseAsset({provider:"aws",id:arn,name:seg.at(-1)||arn,
    type:`${parts[2]||"aws"}/${seg[0]||"resource"}`,
    account:parts[4],region:parts[3],tags:mapping.Tags,
    exposure:"unknown"});
}
function awsInstance(i){
  const az=i.Placement?.AvailabilityZone||"";
  return baseAsset({provider:"aws",id:i.InstanceId,
    name:tagMap(i.Tags).name||i.InstanceId,type:"ec2/instance",
    region:az.replace(/[a-z]$/,""),tags:i.Tags,state:i.State?.Name,
    exposure:i.PublicIpAddress||i.PublicDnsName?"public":"private",
    endpoint:i.PublicDnsName||i.PublicIpAddress,
    encrypted:null,created_at:i.LaunchTime});
}
function awsGeneric(item){
  if(item.DBInstanceIdentifier)return baseAsset({provider:"aws",
    id:item.DbiResourceId||item.DBInstanceIdentifier,
    name:item.DBInstanceIdentifier,type:`rds/${item.Engine||"db"}`,
    region:str(item.AvailabilityZone).replace(/[a-z]$/,""),
    tags:item.TagList||item.Tags,state:item.DBInstanceStatus,
    exposure:item.PubliclyAccessible?"public":"private",
    endpoint:item.Endpoint?.Address,encrypted:boolish(item.StorageEncrypted),
    created_at:item.InstanceCreateTime});
  if(item.BucketName||(item.Name&&item.CreationDate&&!item.kind))
    return baseAsset({provider:"aws",id:item.Name||item.BucketName,
      name:item.Name||item.BucketName,type:"s3/bucket",tags:item.Tags,
      exposure:item.PolicyStatus?.IsPublic?"public":"unknown",
      public_storage:item.PolicyStatus?.IsPublic===true,
      encrypted:item.ServerSideEncryptionConfiguration?true:null,
      created_at:item.CreationDate});
  if(item.FunctionName)return baseAsset({provider:"aws",
    id:item.FunctionArn||item.FunctionName,name:item.FunctionName,
    type:"lambda/function",tags:item.Tags,state:item.State,
    exposure:"unknown",encrypted:item.KMSKeyArn?true:null,
    created_at:item.LastModified});
  if(item.GroupId&&item.IpPermissions){
    const ports=worldPorts(item.IpPermissions);
    return baseAsset({provider:"aws",id:item.GroupId,
      name:item.GroupName||item.GroupId,type:"ec2/security-group",
      tags:item.Tags,exposure:ports.length?"public":"private",
      open_ports:ports,sensitive_ports:ports});
  }
  if(item.ResourceARN)return awsArn(item);
  if(item.resourceType||item.resourceId)return awsConfig(item);
  return null;
}
function gcpAsset(item){
  const data=item.resource?.data||item;
  const namePath=str(item.name||data.name,400);
  const project=namePath.match(/projects\/([^/]+)/)?.[1]||
    item.ancestors?.find(a=>String(a).startsWith("projects/"))
      ?.split("/")[1]||data.project||"";
  const zone=namePath.match(/zones\/([^/]+)/)?.[1]||
    str(data.zone).split("/").at(-1);
  const region=zone?zone.replace(/-[a-z]$/,""):
    str(data.location||data.region).split("/").at(-1);
  const type=str(item.assetType||data.kind||"gcp/resource",160);
  const ifaces=data.networkInterfaces||[];
  const nat=ifaces.flatMap(n=>n.accessConfigs||[])
    .find(c=>c.natIP)?.natIP;
  const sqlPublic=data.settings?.ipConfiguration?.ipv4Enabled===true&&
    (data.settings.ipConfiguration.authorizedNetworks||[])
      .some(n=>n.value==="0.0.0.0/0");
  const ports=worldPorts((data.allowed||[]).map(a=>({
    sourceRange:(data.sourceRanges||[])[0],ports:a.ports,
    protocol:a.IPProtocol})));
  const bucket=/bucket/i.test(type);
  const publicBucket=bucket&&
    data.iamConfiguration?.publicAccessPrevention!=="enforced"&&
    (data.public===true||data.acl?.some(a=>
      /allUsers|allAuthenticatedUsers/.test(a.entity||"")));
  return baseAsset({provider:"gcp",id:namePath||data.selfLink||data.id,
    name:namePath.split("/").at(-1)||data.name,type,account:project,region,
    tags:data.labels||item.labels,state:data.status||data.state,
    exposure:nat||sqlPublic||ports.length||publicBucket?"public":
      ifaces.length||data.settings?.ipConfiguration?"private":"unknown",
    public_storage:publicBucket,open_ports:ports,sensitive_ports:ports,
    endpoint:nat||data.selfLink,
    encrypted:data.encryption?true:bucket?true:null,
    created_at:data.creationTimestamp||data.timeCreated});
}
function azureAsset(item){
  const p=item.properties||{};
  const id=str(item.id,400);
  const sub=item.subscriptionId||id.match(/subscriptions\/([^/]+)/i)?.[1]||"";
  const rules=p.securityRules||item.securityRules||[];
  const ports=worldPorts(rules.map(r=>r.properties||r)
    .filter(r=>/allow/i.test(r.access||"Allow")&&
      /inbound/i.test(r.direction||"Inbound")));
  const publicStorage=/storageaccounts/i.test(item.type||"")&&
    (p.allowBlobPublicAccess===true||item.allowBlobPublicAccess===true);
  const publicNet=p.publicNetworkAccess==="Enabled"||
    p.networkAcls?.defaultAction==="Allow"||ports.length>0||
    (p.ipConfigurations||[]).some(c=>
      c.properties?.publicIPAddress||c.publicIPAddress);
  const httpsOff=p.supportsHttpsTrafficOnly===false||
    p.enableHttpsTrafficOnly===false;
  return baseAsset({provider:"azure",id:id||item.name,name:item.name,
    type:item.type||"azure/resource",account:sub,
    region:item.location,tags:item.tags,
    state:p.provisioningState||p.instanceView?.statuses?.[1]?.displayStatus,
    exposure:publicStorage||publicNet?"public":
      p.publicNetworkAccess==="Disabled"?"private":"unknown",
    public_storage:publicStorage,open_ports:ports,sensitive_ports:ports,
    encrypted:httpsOff?false:p.encryption?true:null,
    created_at:p.creationTime});
}
function genericAsset(c){
  const ports=[].concat(c.open_ports||c.openPorts||c.ports||[])
    .flatMap(x=>String(x).split(/[; ]+/)).map(Number).filter(Boolean);
  const pub=boolish(c.public??c.publicly_accessible??c.publiclyAccessible);
  return baseAsset({provider:c.provider||c.cloud,id:c.id||c.arn||c.resource_id,
    name:c.name||c.resource||c.asset,type:c.type||c.resource_type||c.service,
    account:c.account||c.project||c.subscription||c.account_id,
    region:c.region||c.location,tags:c.tags||c.labels,
    owner:c.owner,environment:c.environment||c.env,
    criticality:c.criticality,state:c.state||c.status,
    exposure:c.exposure||(pub===true?"public":pub===false?"private":"unknown"),
    public_storage:boolish(c.public_storage??c.publicStorage)===true,
    open_ports:ports,sensitive_ports:ports,
    encrypted:boolish(c.encrypted??c.encryption),
    endpoint:c.endpoint||c.public_ip||c.publicIp,created_at:c.created_at});
}
function finish(format,assets){
  const list=assets.filter(a=>a&&a.name).slice(0,MAX_ASSETS);
  if(!list.length)bad("No cloud assets found in that export");
  const byKey=new Map();
  for(const a of list)byKey.set(a.id,a);
  return {format,assets:[...byKey.values()]};
}
export function parseCloudAssets(text){
  const raw=String(text??"");
  if(!raw.trim())bad("Paste or upload a cloud asset export first");
  if(raw.length>MAX_CONTENT)
    bad(`Export is too large (max ${MAX_CONTENT/1000} KB pasted; trim or split it)`);
  let data=null;
  try{data=JSON.parse(raw);}catch{/* CSV below */}
  if(data&&typeof data==="object"){
    if(Array.isArray(data.Results))
      return finish("AWS Config",data.Results.map(r=>{
        try{return awsConfig(typeof r==="string"?JSON.parse(r):r);}
        catch{return null;}}));
    if(Array.isArray(data.ResourceTagMappingList))
      return finish("AWS Resource Groups",
        data.ResourceTagMappingList.map(awsArn));
    if(Array.isArray(data.Reservations))
      return finish("AWS EC2",data.Reservations
        .flatMap(r=>r.Instances||[]).map(awsInstance));
    const items=Array.isArray(data)?data:
      Array.isArray(data.assets)?data.assets:
      Array.isArray(data.resources)?data.resources:
      Array.isArray(data.data)?data.data:
      Array.isArray(data.Buckets)?data.Buckets:
      Array.isArray(data.DBInstances)?data.DBInstances:
      Array.isArray(data.Functions)?data.Functions:
      Array.isArray(data.SecurityGroups)?data.SecurityGroups:null;
    if(items){
      if(items.some(i=>i.provider||i.cloud))
        return finish("JSON",items.map(genericAsset));
      if(items.some(i=>i.assetType||/googleapis\.com/.test(i.name||i.selfLink||"")||
          /^storage#|^sql#|^compute#/.test(i.kind||"")))
        return finish("GCP Cloud Asset",items.map(gcpAsset));
      if(items.some(i=>/^Microsoft\./i.test(i.type||"")||
          /\/subscriptions\//i.test(i.id||"")))
        return finish("Azure Resource Graph",items.map(azureAsset));
      const aws=items.map(awsGeneric);
      if(aws.some(Boolean))return finish("AWS",aws);
      return finish("JSON",items.map(genericAsset));
    }
    bad("Unrecognized JSON — expected AWS Config/EC2/RDS/S3/Lambda, "+
      "GCP Cloud Asset Inventory, Azure Resource Graph, or {assets:[{provider,name,type}]}");
  }
  const lines=raw.split(/\r?\n/).filter(l=>l.trim());
  if(lines.length<2)bad("Could not parse that export (JSON or CSV expected)");
  const splitCsv=line=>line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .map(x=>x.trim().replace(/^"|"$/g,""));
  const head=splitCsv(lines[0]).map(h=>h.toLowerCase());
  const idx=k=>head.findIndex(h=>h.includes(k));
  const col={name:idx("name"),provider:idx("provider"),type:idx("type"),
    account:idx("account"),region:idx("region"),owner:idx("owner"),
    environment:idx("environment"),public:idx("public"),
    encrypted:idx("encrypt"),ports:idx("port"),state:idx("state")};
  if(col.name<0)bad("CSV needs a header row with at least a name column");
  const assets=lines.slice(1).map(line=>{
    const cells=splitCsv(line),get=k=>col[k]>=0?cells[col[k]]:"";
    return genericAsset({name:get("name"),provider:get("provider")||"generic",
      type:get("type"),account:get("account"),region:get("region"),
      owner:get("owner"),environment:get("environment"),
      public:get("public"),encrypted:get("encrypted"),
      ports:get("ports"),state:get("state")});
  });
  return finish("CSV",assets);
}
export function analyzeCloudAssets(parsed){
  const assets=parsed.assets.map(a=>{
    const s=scoreAsset(a);
    return {...a,risk:s.score,level:s.level,reasons:s.reasons};
  }).sort((x,y)=>y.risk-x.risk||x.name.localeCompare(y.name));
  assets.forEach((a,i)=>a.ref=`A${i+1}`);
  const count=f=>assets.filter(f).length;
  const group=k=>Object.fromEntries([...new Set(assets.map(a=>a[k])
    .filter(Boolean))].map(v=>[v,count(a=>a[k]===v)])
    .sort((x,y)=>y[1]-x[1]));
  const owners=group("owner");
  const summary={total:assets.length,providers:group("provider"),
    categories:group("category"),
    accounts:Object.keys(group("account")).length,
    regions:Object.keys(group("region")).length,
    public:count(a=>a.exposure==="public"),
    public_storage:count(a=>a.public_storage),
    sensitive_ports:count(a=>a.sensitive_ports.length),
    unencrypted:count(a=>a.encrypted===false),
    unowned:count(a=>!a.owner),no_environment:count(a=>!a.environment),
    stopped:count(a=>/stopped|deallocated|terminated/.test(a.state)),
    owners:Object.fromEntries(Object.entries(owners).slice(0,8)),
    risk:assets.length?Math.max(...assets.map(a=>a.risk)):0};
  summary.gate=summary.risk>=70?"block":summary.risk>=40?"caution":"proceed";
  summary.reasons=[];
  if(summary.public_storage)
    summary.reasons.push(`${many(summary.public_storage, "publicly readable storage asset(s)")}`);
  if(summary.sensitive_ports)
    summary.reasons.push(`${many(summary.sensitive_ports, "asset(s)")} with sensitive ports open to the world`);
  if(summary.public)
    summary.reasons.push(`${many(summary.public, "publicly reachable asset(s)")}`);
  if(summary.unencrypted)
    summary.reasons.push(`${many(summary.unencrypted, "asset(s)")} with encryption reported off`);
  if(summary.unowned)
    summary.reasons.push(`${many(summary.unowned, "asset(s)")} without an owner`);
  if(!summary.reasons.length)
    summary.reasons.push("no public exposure, sensitive ports or owner gaps in this snapshot");
  return {format:parsed.format,assets,summary};
}
export function diffCloudAssets(prev,curr){
  if(!prev)return null;
  const before=new Map(prev.assets.map(a=>[a.id,a]));
  const after=new Map(curr.assets.map(a=>[a.id,a]));
  const added=[...after.values()].filter(a=>!before.has(a.id)).map(a=>a.name);
  const removed=[...before.values()].filter(a=>!after.has(a.id)).map(a=>a.name);
  const changed=[],newly_public=[],exposure_resolved=[],newly_unowned=[],
    owner_assigned=[];
  for(const a of after.values()){
    const b=before.get(a.id);if(!b)continue;
    const fields=["exposure","owner","environment","encrypted","state"]
      .filter(k=>String(b[k]??"")!==String(a[k]??""));
    if(fields.length||b.risk!==a.risk)
      changed.push(`${a.name} (${fields.join(", ")||"risk"}; risk ${b.risk} → ${a.risk})`);
    if(b.exposure!=="public"&&a.exposure==="public")newly_public.push(a.name);
    if(b.exposure==="public"&&a.exposure!=="public")exposure_resolved.push(a.name);
    if(b.owner&&!a.owner)newly_unowned.push(a.name);
    if(!b.owner&&a.owner)owner_assigned.push(`${a.name} → ${a.owner}`);
  }
  return {added:added.slice(0,50),removed:removed.slice(0,50),
    changed:changed.slice(0,50),newly_public:newly_public.slice(0,50),
    exposure_resolved:exposure_resolved.slice(0,50),
    newly_unowned:newly_unowned.slice(0,50),
    owner_assigned:owner_assigned.slice(0,50),
    counts:{added:added.length,removed:removed.length,changed:changed.length,
      newly_public:newly_public.length,
      exposure_resolved:exposure_resolved.length,
      newly_unowned:newly_unowned.length,
      owner_assigned:owner_assigned.length},
    risk_before:prev.summary.risk,risk_after:curr.summary.risk};
}
export const SAMPLE_CLOUD_ASSETS=JSON.stringify({assets:[
  {provider:"aws",name:"customer-uploads",type:"s3/bucket",
   account:"prod-account",region:"ap-southeast-1",environment:"production",
   public:true,public_storage:true,encrypted:true,state:"active"},
  {provider:"aws",name:"bastion-old",type:"ec2/instance",
   account:"prod-account",region:"ap-southeast-1",owner:"platform-team",
   environment:"production",public:true,ports:[22,443],
   encrypted:false,state:"running",criticality:"high"},
  {provider:"aws",name:"orders-db",type:"rds/postgres",
   account:"prod-account",region:"ap-southeast-1",owner:"backend-team",
   environment:"production",public:false,encrypted:true,state:"available"},
  {provider:"gcp",name:"analytics-vm",type:"compute/instance",
   account:"analytics-project",region:"asia-southeast1",public:true,
   ports:[3389],state:"running"},
  {provider:"gcp",name:"warehouse",type:"bigquery/dataset",
   account:"analytics-project",region:"asia-southeast1",
   owner:"data-team",environment:"production",public:false,
   encrypted:true,state:"active"},
  {provider:"azure",name:"public-media",type:"Microsoft.Storage/storageAccounts",
   account:"prod-subscription",region:"southeastasia",
   owner:"web-team",environment:"production",public:true,
   public_storage:true,encrypted:false,state:"succeeded"},
  {provider:"azure",name:"api-vm",type:"Microsoft.Compute/virtualMachines",
   account:"prod-subscription",region:"southeastasia",
   owner:"platform-team",environment:"production",public:false,
   encrypted:true,state:"running"}]},null,1);
export function installCloudAssets(app,{one,rows,allow,check,event}){
  const base="/api/operations/cloud-assets";
  async function state(team){
    const snaps=await rows(
      "select * from cloud_asset_snapshots where team=$1 order by id desc limit 50",team)
      .catch(()=>[]);
    const list=snaps.map(s=>({id:Number(s.id),name:s.name,status:s.status,
      owner:s.detail.owner||"",environment:s.detail.environment||"",
      format:s.detail.format,summary:s.detail.summary,diff:s.detail.diff||null,
      assets:(s.detail.assets||[]).slice(0,80),created_at:s.created_at}));
    const latestByName=new Map();
    for(const s of list)if(s.status==="active"&&!latestByName.has(s.name))
      latestByName.set(s.name,s);
    const latest=[...latestByName.values()];
    const sum=k=>latest.reduce((n,s)=>n+(s.summary?.[k]||0),0);
    return {snapshots:list,admin:false,summary:{
      inventories:latest.length,assets:sum("total"),public:sum("public"),
      public_storage:sum("public_storage"),
      sensitive_ports:sum("sensitive_ports"),
      unencrypted:sum("unencrypted"),unowned:sum("unowned"),
      blocked:latest.filter(s=>s.summary?.gate==="block").length,
      worst_risk:latest.length?Math.max(...latest.map(s=>s.summary?.risk||0)):null}};
  }
  async function ingest(req,{name,content,owner,environment}){
    const team=req.user.team;
    const inventory=str(name,160);
    if(!inventory)bad("Inventory name is required");
    const analysis=analyzeCloudAssets(parseCloudAssets(content));
    const prev=await one(`select * from cloud_asset_snapshots where team=$1
      and name=$2 and status='active' order by id desc limit 1`,team,inventory)
      .catch(()=>null);
    const diff=diffCloudAssets(prev?.detail,analysis);
    const detail={...analysis,diff,owner:str(owner,120),
      environment:str(environment,60)};
    const row=await one(`insert into cloud_asset_snapshots(team,name,status,detail,created_by)
      values($1,$2,'active',$3,$4) returning *`,team,inventory,
      JSON.stringify(detail),req.user.id);
    const s=analysis.summary,
      key="cloud-assets:"+inventory.toLowerCase().replace(/[^a-z0-9]+/g,"-");
    let incident=0,resolved=0;
    const badAssets=analysis.assets.filter(a=>a.risk>=70||
      a.public_storage||a.sensitive_ports.length);
    if(badAssets.length){
      const existing=await one(`select id from security_incidents where team=$1
        and group_key=$2 and status not in ('resolved','closed')`,team,key)
        .catch(()=>null);
      if(!existing){
        const worst=badAssets.slice(0,5)
          .map(a=>`${a.provider} ${a.name} (risk ${a.risk})`).join("; ");
        const ins=await one(`insert into security_incidents(team,group_key,source,title,severity,summary,first_seen,last_seen,occurrence_count)
          values($1,$2,'cloud-assets',$3,$4,$5,now(),now(),1) returning id`,team,key,
          `Cloud asset exposure: ${inventory}`,
          s.risk>=70?"critical":"high",
          `${analysis.format} inventory for ${inventory} (${s.total} assets) reports `+
          `${s.public} public, ${s.public_storage} public storage, `+
          `${s.sensitive_ports} with sensitive ports open, ${s.unowned} unowned: ${worst}. `+
          `Risk ${s.risk}/100 (${s.gate}). Inventory owner: ${detail.owner||"unassigned"}. `+
          `See Operations → Assets.`)
          .catch(()=>null);
        incident=ins?1:0;
      }
    }else{
      const open=await rows(`select id,status,assigned_to from security_incidents
        where team=$1 and group_key=$2 and status not in ('resolved','closed')`,
        team,key).catch(()=>[]);
      for(const inc of open){
        if(inc.status!=="open"||inc.assigned_to)continue;
        const upd=await one(`update security_incidents set status='resolved',
          resolved_at=now(),last_seen=now(),next_escalation_at=null,
          resolution='Auto-resolved by cloud asset ingest (no critical exposure)',
          updated_at=now() where id=$1 returning id`,inc.id).catch(()=>null);
        if(upd)resolved++;
      }
    }
    await event(req,"Operations",
      `Cloud asset snapshot ingested for "${inventory}": ${analysis.format}, `+
      `${s.total} assets, ${s.public} public / ${s.public_storage} public storage / `+
      `${s.sensitive_ports} sensitive ports / ${s.unowned} unowned, `+
      `risk ${s.risk}/100 (${s.gate})`+
      (diff?`, diff +${diff.counts.added}/-${diff.counts.removed}/`+
        `${diff.counts.changed} changed, ${diff.counts.newly_public} newly public, `+
        `${diff.counts.exposure_resolved} exposure resolved`:"")+
      (incident?", incident raised":"")+(resolved?", incident auto-resolved":""));
    return {row,incident,resolved};
  }
  app.get(base,allow("Operations"),async(req,res)=>{
    const s=await state(req.user.team);
    s.admin=req.user.role==="admin";
    res.json(s);
  });
  app.post(base,allow("Operations"),async(req,res)=>{
    const action=req.body?.action,team=req.user.team;
    const reply=async(extra={})=>{const s=await state(team);
      s.admin=req.user.role==="admin";return res.json({...extra,...s});};
    if(action==="ingest"){
      const {incident,resolved}=await ingest(req,req.body||{});
      return res.status(201).json({...await state(team),
        admin:req.user.role==="admin",incidents_created:incident,resolved});
    }
    if(action==="sample"){
      const {incident,resolved}=await ingest(req,
        {name:"prod-cloud",content:SAMPLE_CLOUD_ASSETS,
         owner:"platform-team",environment:"production"});
      return reply({created:1,incidents_created:incident,resolved});
    }
    const row=await one("select * from cloud_asset_snapshots where team=$1 and id=$2",
      team,Number(req.body?.id)||0);
    check(row,"Cloud asset snapshot not found",404);
    if(action==="archive"||action==="restore"){
      check(req.user.role==="admin","Administrator access required",403);
      await one("update cloud_asset_snapshots set status=$1 where id=$2 returning *",
        action==="archive"?"archived":"active",row.id);
      await event(req,"Operations",
        `Cloud asset snapshot "${row.name}" ${action==="archive"?"archived":"restored"}`);
      return reply();
    }
    bad("Invalid action");
  });
}
