// GitOps deploy tracker (Operations → Deliver → GitOps): ingest an
// Argo CD Application / Flux Kustomization+HelmRelease export (or a
// generic JSON/CSV list), score sync + health + drift per application,
// keep fleet snapshots and diff each new snapshot against the previous
// one, and draft rollback guidance. Virgo holds no cluster credentials,
// never syncs, prunes or rolls anything back — it tracks what you
// paste/upload; see docs/gitops-tracker.md.
import { many } from "./text.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=300)=>String(v??"").trim().slice(0,max);
const MAX_CONTENT=300000,MAX_APPS=1000;
const shortRev=r=>{const s=str(r,120);return /^[0-9a-f]{40}$/i.test(s)?s.slice(0,12):s;};
// Redact credential-looking URL parts (https://user:token@host/repo).
const safeRepo=r=>str(r,300).replace(/(\/\/)[^/@\s]+@/,"$1***@");
export function normSync(v){
  const s=str(v,40).toLowerCase().replace(/[\s_-]/g,"");
  if(["synced","insync","ready","uptodate","current"].includes(s))return "synced";
  if(["outofsync","drifted","drift","stale","behind"].includes(s))return "out_of_sync";
  if(["syncing","progressing","reconciling","applying"].includes(s))return "syncing";
  if(["failed","error","syncfailed","applyfailed"].includes(s))return "failed";
  return "unknown";
}
export function normHealth(v){
  const s=str(v,40).toLowerCase().replace(/[\s_-]/g,"");
  if(["healthy","ready","ok","succeeded","available"].includes(s))return "healthy";
  if(["degraded","unhealthy","failed","error","crashloopbackoff"].includes(s))return "degraded";
  if(["progressing","pending","syncing","reconciling","unknownprogress"].includes(s))return "progressing";
  if(["missing","notfound","suspended"].includes(s))return s==="suspended"?"suspended":"missing";
  return "unknown";
}
export function scoreApp(a){
  let score=0;const reasons=[];
  const add=(pts,why)=>{score+=pts;reasons.push(`${why} (+${pts})`);};
  if(a.health==="degraded")add(55,"health degraded");
  else if(a.health==="missing")add(50,"resources missing");
  else if(a.health==="progressing")add(18,"health progressing");
  else if(a.health==="suspended")add(12,"reconciliation suspended");
  else if(a.health==="unknown")add(10,"health unknown");
  if(a.sync==="failed")add(45,"sync failed");
  else if(a.sync==="out_of_sync")add(30,"out of sync / drifted from Git");
  else if(a.sync==="syncing")add(10,"sync in progress");
  else if(a.sync==="unknown")add(8,"sync status unknown");
  if(a.resources_out_of_sync>0)
    add(Math.min(20,a.resources_out_of_sync*2),
      `${many(a.resources_out_of_sync, "resource(s)")} out of sync`);
  if(a.resources_degraded>0)
    add(Math.min(20,a.resources_degraded*5),
      `${many(a.resources_degraded, "degraded resource(s)")}`);
  if(a.conditions?.length)add(Math.min(15,a.conditions.length*5),
    `${many(a.conditions.length, "error condition(s)")}`);
  if(a.desired_revision&&a.live_revision&&
     a.desired_revision!==a.live_revision)
    add(15,`live revision ${shortRev(a.live_revision)} != desired ${shortRev(a.desired_revision)}`);
  if(!a.auto_sync&&a.sync==="out_of_sync")
    add(8,"auto-sync off, drift will not self-heal");
  score=Math.min(100,score);
  return {score,level:score>=70?"critical":score>=40?"high":
    score>=15?"medium":score>0?"low":"ok",reasons};
}
export function rollbackGuidance(a){
  const prev=a.previous_revision?shortRev(a.previous_revision):"";
  const steps=[];
  if(a.controller==="argocd"){
    steps.push(prev
      ?`argocd app rollback ${a.name} ${prev}  # review history first: argocd app history ${a.name}`
      :`argocd app history ${a.name}  # pick the last healthy revision, then: argocd app rollback ${a.name} <id>`);
    steps.push("Or revert the offending commit in Git and let Argo CD sync — preferred, keeps Git as source of truth.");
    if(a.auto_sync)steps.push("Auto-sync is on: a manual rollback will be overwritten unless you disable auto-sync or revert in Git.");
  }else if(a.controller==="flux"){
    steps.push(`flux suspend ${a.kind==="HelmRelease"?"helmrelease":"kustomization"} ${a.name} -n ${a.namespace||"flux-system"}  # stop reconciliation first`);
    steps.push(prev
      ?`Revert Git to ${prev} (git revert / reset the source ref), then: flux resume ${a.kind==="HelmRelease"?"helmrelease":"kustomization"} ${a.name} -n ${a.namespace||"flux-system"}`
      :"Revert the offending commit in the source repository, then resume reconciliation.");
    if(a.kind==="HelmRelease")
      steps.push(`helm history ${a.name} -n ${a.namespace||"default"}  # check the previous release revision before rolling back`);
  }else{
    steps.push(prev?`Roll back to previous revision ${prev} with your deploy tool, or revert the commit in Git.`
      :"Revert the offending commit in Git and redeploy the previous revision.");
  }
  steps.push("Verify health + sync after rollback, then record the incident outcome. Virgo never runs these commands.");
  return steps;
}
function argoApp(item){
  const spec=item.spec||{},status=item.status||{};
  const resources=status.resources||[];
  const history=(status.history||[]).slice().sort((x,y)=>
    (y.id||0)-(x.id||0)||String(y.deployedAt||"").localeCompare(String(x.deployedAt||"")));
  const live=history[0]?.revision||status.sync?.revision||"";
  const prev=history.find(h=>h.revision&&h.revision!==live)?.revision||"";
  const conditions=(status.conditions||[])
    .filter(c=>/error|failed|invalid/i.test(`${c.type} ${c.message||""}`))
    .map(c=>str(`${c.type}: ${c.message||""}`,240));
  if(status.operationState?.phase==="Failed"||status.operationState?.phase==="Error")
    conditions.push(str(`Sync ${status.operationState.phase}: ${status.operationState.message||""}`,240));
  return {name:str(item.metadata?.name||item.name,160),
    namespace:str(spec.destination?.namespace||item.metadata?.namespace,120),
    cluster:str(spec.destination?.name||spec.destination?.server,200),
    project:str(spec.project,120),controller:"argocd",kind:"Application",
    repo:safeRepo(spec.source?.repoURL||spec.sources?.[0]?.repoURL),
    path:str(spec.source?.path||spec.source?.chart||spec.sources?.[0]?.path,240),
    target_revision:str(spec.source?.targetRevision,120),
    sync:normSync(status.sync?.status),
    health:normHealth(status.health?.status),
    desired_revision:str(status.sync?.revision,120),
    live_revision:str(live,120),previous_revision:str(prev,120),
    auto_sync:!!spec.syncPolicy?.automated,
    prune:!!spec.syncPolicy?.automated?.prune,
    self_heal:!!spec.syncPolicy?.automated?.selfHeal,
    resources_total:resources.length,
    resources_out_of_sync:resources.filter(r=>normSync(r.status)==="out_of_sync").length,
    resources_degraded:resources.filter(r=>normHealth(r.health?.status)==="degraded").length,
    conditions:conditions.slice(0,10),
    last_sync:str(status.operationState?.finishedAt||status.reconciledAt,60)};
}
function fluxApp(item){
  const spec=item.spec||{},status=item.status||{};
  const conditions=(status.conditions||[])
    .filter(c=>c.status==="False"||/failed|error/i.test(`${c.reason||""} ${c.message||""}`))
    .map(c=>str(`${c.type||"Ready"} ${c.reason||""}: ${c.message||""}`,240));
  const ready=(status.conditions||[]).find(c=>c.type==="Ready");
  const live=status.lastAppliedRevision||status.history?.[0]?.chartVersion||
    status.lastAttemptedRevision||"";
  const prev=status.history?.find(h=>(h.chartVersion||h.revision)&&
    (h.chartVersion||h.revision)!==live);
  const suspended=spec.suspend===true;
  return {name:str(item.metadata?.name||item.name,160),
    namespace:str(item.metadata?.namespace||spec.targetNamespace,120),
    cluster:str(item.metadata?.labels?.["topology.kubernetes.io/region"],120),
    project:str(spec.sourceRef?.name||spec.chart?.spec?.sourceRef?.name,120),
    controller:"flux",kind:str(item.kind,60)||"Kustomization",
    repo:safeRepo(spec.sourceRef?`${spec.sourceRef.kind||"GitRepository"}/${spec.sourceRef.name||""}`:""),
    path:str(spec.path||spec.chart?.spec?.chart||spec.chart?.spec?.chartRef?.name,240),
    target_revision:str(spec.chart?.spec?.version||spec.ref?.branch||spec.ref?.tag,120),
    sync:suspended?"unknown":conditions.length&&ready?.status==="False"?"failed":
      status.lastAppliedRevision&&status.lastAttemptedRevision&&
      status.lastAppliedRevision!==status.lastAttemptedRevision?"out_of_sync":
      ready?.status==="True"?"synced":"unknown",
    health:suspended?"suspended":ready?.status==="True"?"healthy":
      ready?.status==="False"?"degraded":"unknown",
    desired_revision:str(status.lastAttemptedRevision||spec.chart?.spec?.version,120),
    live_revision:str(live,120),
    previous_revision:str(prev?.chartVersion||prev?.revision,120),
    auto_sync:!suspended,prune:spec.prune===true,self_heal:false,
    resources_total:(status.inventory?.entries||[]).length,
    resources_out_of_sync:0,resources_degraded:0,
    conditions:conditions.slice(0,10),
    last_sync:str(status.lastHandledReconcileAt||ready?.lastTransitionTime,60)};
}
function genericApp(c){
  return {name:str(c.name||c.app||c.application,160),
    namespace:str(c.namespace||c.ns,120),cluster:str(c.cluster,160),
    project:str(c.project,120),
    controller:/flux/i.test(c.controller||"")?"flux":
      /argo/i.test(c.controller||"")?"argocd":"generic",
    kind:str(c.kind,60)||"Application",repo:safeRepo(c.repo||c.repoURL||c.repository),
    path:str(c.path||c.chart,240),target_revision:str(c.target_revision||c.targetRevision,120),
    sync:normSync(c.sync||c.sync_status||c.syncStatus),
    health:normHealth(c.health||c.health_status||c.healthStatus),
    desired_revision:str(c.desired_revision||c.desiredRevision,120),
    live_revision:str(c.live_revision||c.liveRevision||c.revision,120),
    previous_revision:str(c.previous_revision||c.previousRevision,120),
    auto_sync:c.auto_sync===true||c.autoSync===true,
    prune:c.prune===true,self_heal:c.self_heal===true||c.selfHeal===true,
    resources_total:Number(c.resources_total)||0,
    resources_out_of_sync:Number(c.resources_out_of_sync)||0,
    resources_degraded:Number(c.resources_degraded)||0,
    conditions:[].concat(c.conditions||[]).map(x=>str(x,240)).filter(Boolean).slice(0,10),
    last_sync:str(c.last_sync||c.lastSync,60)};
}
function finish(format,apps){
  const list=apps.filter(a=>a.name).slice(0,MAX_APPS);
  if(!list.length)bad("No applications found in that GitOps export");
  const byKey=new Map();
  for(const a of list)byKey.set(`${a.controller}|${a.namespace}|${a.name}`,a);
  return {format,apps:[...byKey.values()]};
}
export function parseGitops(text){
  const raw=String(text??"");
  if(!raw.trim())bad("Paste or upload a GitOps export first");
  if(raw.length>MAX_CONTENT)
    bad(`Export is too large (max ${MAX_CONTENT/1000} KB pasted; trim or split it)`);
  let data=null;
  try{data=JSON.parse(raw);}catch{/* CSV below */}
  if(data&&typeof data==="object"){
    const items=Array.isArray(data)?data:
      Array.isArray(data.items)?data.items:
      Array.isArray(data.applications)?data.applications:
      Array.isArray(data.apps)?data.apps:null;
    if(items){
      const kinds=items.map(i=>str(i.kind,60));
      if(kinds.some(k=>k==="Application")||
         items.some(i=>i.status?.sync||i.spec?.destination))
        return finish("Argo CD",items.map(argoApp));
      if(kinds.some(k=>["Kustomization","HelmRelease"].includes(k))||
         items.some(i=>/toolkit\.fluxcd\.io/.test(i.apiVersion||"")))
        return finish("Flux",items.map(fluxApp));
      return finish("JSON",items.map(genericApp));
    }
    if(data.kind==="Application"||data.status?.sync)
      return finish("Argo CD",[argoApp(data)]);
    if(["Kustomization","HelmRelease"].includes(data.kind))
      return finish("Flux",[fluxApp(data)]);
    bad("Unrecognized JSON — expected Argo CD Application(s), Flux "+
      "Kustomization/HelmRelease(s), or {applications:[{name,sync,health}]}");
  }
  const lines=raw.split(/\r?\n/).filter(l=>l.trim());
  if(lines.length<2)bad("Could not parse that export (JSON or CSV expected)");
  const splitCsv=line=>line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .map(x=>x.trim().replace(/^"|"$/g,""));
  const head=splitCsv(lines[0]).map(h=>h.toLowerCase());
  const idx=k=>head.findIndex(h=>h.includes(k));
  const col={name:idx("name"),namespace:idx("namespace"),cluster:idx("cluster"),
    controller:idx("controller"),sync:idx("sync"),health:idx("health"),
    repo:idx("repo"),revision:idx("revision"),previous:idx("previous")};
  if(col.name<0)bad("CSV needs a header row with at least a name column");
  const apps=lines.slice(1).map(line=>{
    const cells=splitCsv(line),get=k=>col[k]>=0?cells[col[k]]:"";
    return genericApp({name:get("name"),namespace:get("namespace"),
      cluster:get("cluster"),controller:get("controller"),sync:get("sync"),
      health:get("health"),repo:get("repo"),live_revision:get("revision"),
      previous_revision:get("previous")});
  });
  return finish("CSV",apps);
}
export function analyzeGitops(parsed){
  const apps=parsed.apps.map(a=>{
    const s=scoreApp(a);
    return {...a,risk:s.score,level:s.level,reasons:s.reasons,
      rollback:rollbackGuidance(a),
      drifted:a.sync==="out_of_sync"||a.resources_out_of_sync>0||
        (!!a.desired_revision&&!!a.live_revision&&
         a.desired_revision!==a.live_revision)};
  }).sort((x,y)=>y.risk-x.risk||x.name.localeCompare(y.name));
  apps.forEach((a,i)=>a.ref=`G${i+1}`);
  const count=f=>apps.filter(f).length;
  const summary={total:apps.length,
    synced:count(a=>a.sync==="synced"),out_of_sync:count(a=>a.sync==="out_of_sync"),
    sync_failed:count(a=>a.sync==="failed"),syncing:count(a=>a.sync==="syncing"),
    healthy:count(a=>a.health==="healthy"),degraded:count(a=>a.health==="degraded"),
    progressing:count(a=>a.health==="progressing"),
    missing:count(a=>a.health==="missing"),
    drifted:count(a=>a.drifted),
    auto_sync:count(a=>a.auto_sync),
    controllers:Object.fromEntries(["argocd","flux","generic"].map(c=>
      [c,count(a=>a.controller===c)]).filter(([,n])=>n)),
    clusters:[...new Set(apps.map(a=>a.cluster).filter(Boolean))].length,
    risk:apps.length?Math.max(...apps.map(a=>a.risk)):0};
  summary.gate=summary.risk>=70?"block":summary.risk>=40?"caution":"proceed";
  summary.reasons=[];
  if(summary.degraded)summary.reasons.push(`${many(summary.degraded, "degraded application(s)")}`);
  if(summary.sync_failed)summary.reasons.push(`${many(summary.sync_failed, "failed sync(s)")}`);
  if(summary.drifted)summary.reasons.push(many(summary.drifted, "drifted or out-of-sync application(s)"));
  if(summary.missing)summary.reasons.push(`${many(summary.missing, "application(s)")} with missing resources`);
  if(!summary.reasons.length)
    summary.reasons.push("all applications synced and healthy in this snapshot");
  return {format:parsed.format,apps,summary};
}
export function diffGitops(prev,curr){
  if(!prev)return null;
  const key=a=>`${a.controller}|${a.namespace}|${a.name}`;
  const before=new Map(prev.apps.map(a=>[key(a),a]));
  const after=new Map(curr.apps.map(a=>[key(a),a]));
  const added=[...after.values()].filter(a=>!before.has(key(a))).map(a=>a.name);
  const removed=[...before.values()].filter(a=>!after.has(key(a))).map(a=>a.name);
  const revision_changed=[],newly_drifted=[],recovered=[],newly_degraded=[];
  for(const a of after.values()){
    const b=before.get(key(a));if(!b)continue;
    if(b.live_revision!==a.live_revision)
      revision_changed.push(`${a.name} ${shortRev(b.live_revision)||"?"} → ${shortRev(a.live_revision)||"?"}`);
    if(!b.drifted&&a.drifted)newly_drifted.push(a.name);
    if(b.health!=="degraded"&&a.health==="degraded")newly_degraded.push(a.name);
    if((b.drifted||b.health==="degraded"||b.sync==="failed")&&
       !a.drifted&&a.health==="healthy"&&a.sync==="synced")recovered.push(a.name);
  }
  return {added:added.slice(0,50),removed:removed.slice(0,50),
    revision_changed:revision_changed.slice(0,50),
    newly_drifted:newly_drifted.slice(0,50),
    newly_degraded:newly_degraded.slice(0,50),
    recovered:recovered.slice(0,50),
    counts:{added:added.length,removed:removed.length,
      revision_changed:revision_changed.length,
      newly_drifted:newly_drifted.length,
      newly_degraded:newly_degraded.length,recovered:recovered.length},
    risk_before:prev.summary.risk,risk_after:curr.summary.risk};
}
export const SAMPLE_GITOPS=JSON.stringify({apiVersion:"argoproj.io/v1alpha1",
  kind:"ApplicationList",items:[
  {metadata:{name:"storefront",namespace:"argocd"},
   spec:{project:"production",source:{repoURL:"https://github.com/example/storefront.git",
     path:"k8s/prod",targetRevision:"main"},
     destination:{name:"prod-eu",namespace:"storefront"},
     syncPolicy:{automated:{prune:true,selfHeal:true}}},
   status:{sync:{status:"Synced",revision:"a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2"},
     health:{status:"Healthy"},
     history:[{id:12,revision:"a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2"},
       {id:11,revision:"9f8e7d6c5b4a9f8e7d6c5b4a9f8e7d6c5b4a9f8e"}],
     resources:[{kind:"Deployment",name:"web",status:"Synced",health:{status:"Healthy"}}]}},
  {metadata:{name:"checkout-api",namespace:"argocd"},
   spec:{project:"production",source:{repoURL:"https://github.com/example/checkout.git",
     path:"k8s/prod",targetRevision:"main"},
     destination:{name:"prod-eu",namespace:"checkout"}},
   status:{sync:{status:"OutOfSync",revision:"deadbeefcafe0123456789abcdef0123456789ab"},
     health:{status:"Degraded"},
     history:[{id:7,revision:"0123456789abcdef0123456789abcdef01234567"},
       {id:6,revision:"fedcba9876543210fedcba9876543210fedcba98"}],
     conditions:[{type:"ComparisonError",message:"failed to load target state"}],
     resources:[{kind:"Deployment",name:"api",status:"OutOfSync",health:{status:"Degraded"}},
       {kind:"Service",name:"api",status:"OutOfSync",health:{status:"Healthy"}}]}},
  {metadata:{name:"billing-worker",namespace:"argocd"},
   spec:{project:"production",source:{repoURL:"https://github.com/example/billing.git",
     path:"k8s/prod",targetRevision:"main"},
     destination:{name:"prod-us",namespace:"billing"},
     syncPolicy:{automated:{prune:false,selfHeal:true}}},
   status:{sync:{status:"Synced",revision:"1111222233334444555566667777888899990000"},
     health:{status:"Progressing"},resources:[]}}]},null,1);
export function installGitops(app,{one,rows,allow,check,event}){
  const base="/api/operations/gitops";
  async function state(team){
    const snaps=await rows(
      "select * from gitops_snapshots where team=$1 order by id desc limit 50",team)
      .catch(()=>[]);
    const list=snaps.map(s=>({id:Number(s.id),name:s.name,status:s.status,
      owner:s.detail.owner||"",environment:s.detail.environment||"",
      format:s.detail.format,summary:s.detail.summary,diff:s.detail.diff||null,
      apps:(s.detail.apps||[]).slice(0,60),created_at:s.created_at}));
    const latestByName=new Map();
    for(const s of list)if(s.status==="active"&&!latestByName.has(s.name))
      latestByName.set(s.name,s);
    const latest=[...latestByName.values()];
    const sum=k=>latest.reduce((n,s)=>n+(s.summary?.[k]||0),0);
    return {snapshots:list,admin:false,summary:{
      fleets:latest.length,apps:sum("total"),drifted:sum("drifted"),
      degraded:sum("degraded"),sync_failed:sum("sync_failed"),
      healthy:sum("healthy"),
      blocked:latest.filter(s=>s.summary?.gate==="block").length,
      worst_risk:latest.length?Math.max(...latest.map(s=>s.summary?.risk||0)):null}};
  }
  async function ingest(req,{name,content,owner,environment}){
    const team=req.user.team;
    const fleet=str(name,160);
    if(!fleet)bad("Fleet / cluster name is required");
    const analysis=analyzeGitops(parseGitops(content));
    const prev=await one(`select * from gitops_snapshots where team=$1
      and name=$2 and status='active' order by id desc limit 1`,team,fleet)
      .catch(()=>null);
    const diff=diffGitops(prev?.detail,analysis);
    const detail={...analysis,diff,owner:str(owner,120),
      environment:str(environment,60)};
    const row=await one(`insert into gitops_snapshots(team,name,status,detail,created_by)
      values($1,$2,'active',$3,$4) returning *`,team,fleet,
      JSON.stringify(detail),req.user.id);
    const s=analysis.summary,
      key="gitops:"+fleet.toLowerCase().replace(/[^a-z0-9]+/g,"-");
    let incident=0,resolved=0;
    const badApps=analysis.apps.filter(a=>a.health==="degraded"||
      a.health==="missing"||a.sync==="failed");
    if(badApps.length){
      const existing=await one(`select id from security_incidents where team=$1
        and group_key=$2 and status not in ('resolved','closed')`,team,key)
        .catch(()=>null);
      if(!existing){
        const worst=badApps.slice(0,5)
          .map(a=>`${a.name} (${a.sync}/${a.health})`).join("; ");
        const ins=await one(`insert into security_incidents(team,group_key,source,title,severity,summary,first_seen,last_seen,occurrence_count)
          values($1,$2,'gitops',$3,$4,$5,now(),now(),1) returning id`,team,key,
          `GitOps deploy unhealthy: ${fleet}`,
          s.risk>=70?"critical":"high",
          `${analysis.format} snapshot for ${fleet} (${s.total} applications) reports `+
          `${s.degraded} degraded, ${many(s.sync_failed, "failed sync(s)")}, `+
          `${s.drifted} drifted: ${worst}. Risk ${s.risk}/100 (${s.gate}). `+
          `Owner: ${detail.owner||"unassigned"}. See Operations → GitOps for rollback guidance.`)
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
          resolution='Auto-resolved by GitOps ingest (no degraded/missing/failed applications)',
          updated_at=now() where id=$1 returning id`,inc.id).catch(()=>null);
        if(upd)resolved++;
      }
    }
    await event(req,"Operations",
      `GitOps snapshot ingested for "${fleet}": ${analysis.format}, ${s.total} apps, `+
      `${s.drifted} drifted / ${s.degraded} degraded / ${s.sync_failed} sync-failed, `+
      `risk ${s.risk}/100 (${s.gate})`+
      (diff?`, diff +${diff.counts.added}/-${diff.counts.removed}/`+
        `${diff.counts.revision_changed} revision-changed, `+
        `${diff.counts.newly_drifted} newly drifted, ${diff.counts.recovered} recovered`:"")+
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
        {name:"prod-fleet",content:SAMPLE_GITOPS,owner:"platform-team",
         environment:"production"});
      return reply({created:1,incidents_created:incident,resolved});
    }
    const row=await one("select * from gitops_snapshots where team=$1 and id=$2",
      team,Number(req.body?.id)||0);
    check(row,"GitOps snapshot not found",404);
    if(action==="archive"||action==="restore"){
      check(req.user.role==="admin","Administrator access required",403);
      await one("update gitops_snapshots set status=$1 where id=$2 returning *",
        action==="archive"?"archived":"active",row.id);
      await event(req,"Operations",
        `GitOps snapshot "${row.name}" ${action==="archive"?"archived":"restored"}`);
      return reply();
    }
    bad("Invalid action");
  });
}
