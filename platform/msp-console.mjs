// Multi-tenant MSP console: an operator workspace links client
// workspaces as tenants and sees cross-tenant health, incidents,
// findings, SLOs and connectors ONLY while a delegated-access grant is
// approved by a different administrator and unexpired. Every query is
// scoped to the operator team; tenant detail is locked without a grant.
// See docs/msp-console.md.
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const num=v=>Number(v)||0;
export const MSP_TIERS=["standard","premium","enterprise"];
export const MSP_SCOPES=["read","report","admin"];
export function slugify(v){
 return str(v,100).toLowerCase().replace(/[^a-z0-9]+/g,"-")
  .replace(/^-|-$/g,"").slice(0,80);}
export function validateTenant(input={}){
 const name=str(input.name,160);if(!name)bad("Tenant name is required");
 const client_team=str(input.client_team,160);
 if(!client_team)bad("client_team (linked workspace) is required");
 const slug=slugify(input.slug||name);
 if(!/^[a-z0-9][a-z0-9-]{1,79}$/.test(slug))
  bad("Tenant slug must be 2-80 lowercase letters, digits or dashes");
 const tier=MSP_TIERS.includes(input.tier)?input.tier:"standard";
 const sla_target=Math.min(100,Math.max(50,
  Number(input.sla_target)||99.9));
 const response_minutes=Math.min(10080,Math.max(1,
  Math.round(Number(input.response_minutes)||60)));
 const owner_email=str(input.owner_email,200);
 if(owner_email&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(owner_email))
  bad("owner_email is invalid");
 return {name,client_team,slug,tier,sla_target,response_minutes,
  owner_email,notes:str(input.notes,1000)};}
export function validateGrant(input={}){
 const scope=MSP_SCOPES.includes(input.scope)?input.scope:"read";
 const reason=str(input.reason,500);
 if(reason.length<10)bad("Delegated-access reason (10+ chars) is required");
 const days=Math.min(365,Math.max(1,Math.round(Number(input.days)||30)));
 return {scope,reason,days,
  expires_at:new Date(Date.now()+days*864e5).toISOString()};}
export function grantState(grant,now=new Date()){
 if(!grant)return "none";
 if(grant.status==="active"&&new Date(grant.expires_at)<=now)
  return "expired";
 return grant.status;}
export function hasDelegatedAccess(grants,scope="read",now=new Date()){
 const rank={read:1,report:2,admin:3};
 return (grants||[]).some(g=>grantState(g,now)==="active"&&
  (rank[g.scope]||0)>=(rank[scope]||1));}
export function tenantHealth(m={}){
 let score=100;const reasons=[];
 const deduct=(points,label)=>{if(points>0){score-=points;
  reasons.push(`${label} -${points}`);}};
 deduct(Math.min(40,num(m.incidents_critical)*15),"critical incidents");
 deduct(Math.min(24,num(m.incidents_high)*6),"high incidents");
 deduct(Math.min(30,num(m.findings_critical)*12),"critical findings");
 deduct(Math.min(18,num(m.findings_high)*4),"high findings");
 deduct(Math.min(24,num(m.slo_critical)*12),"critical SLOs");
 deduct(Math.min(12,num(m.slo_warning)*4),"warning SLOs");
 deduct(Math.min(20,num(m.connectors_error)*5),"connector errors");
 deduct(Math.min(10,num(m.connectors_stale)*2),"stale connectors");
 if(m.sla_attainment!=null&&m.sla_target!=null&&
   num(m.sla_attainment)<num(m.sla_target))
  deduct(10,"SLA below target");
 score=Math.max(0,Math.min(100,Math.round(score)));
 return {score,band:score>=90?"healthy":score>=70?"watch":
  score>=45?"at_risk":"critical",reasons};}
export function slaAttainment({responded=0,within=0}={}){
 if(!num(responded))return null;
 return Math.round(num(within)/num(responded)*1000)/10;}
export function clientReportMarkdown(tenant,metrics,periodDays){
 const h=tenantHealth(metrics);
 const line=(k,v)=>`- ${k}: ${v}`;
 return [`# ${tenant.name} — service report (${periodDays} days)`,
  ``,`Workspace: ${tenant.client_team} · Tier: ${tenant.tier} · `+
  `Health: ${h.score}/100 (${h.band})`,
  ``,`## Incidents`,
  line("Open",num(metrics.incidents_open)),
  line("Critical / high open",
   `${num(metrics.incidents_critical)} / ${num(metrics.incidents_high)}`),
  line(`Resolved in period`,num(metrics.incidents_resolved_period)),
  line("Response SLA target",
   `${tenant.response_minutes} minutes, ${tenant.sla_target}%`),
  line("Response SLA attainment",
   metrics.sla_attainment==null?"no acknowledged incidents in period":
    `${metrics.sla_attainment}% (${num(metrics.sla_within)}/`+
    `${num(metrics.sla_responded)} within target)`),
  ``,`## Security findings`,
  line("Open",num(metrics.findings_open)),
  line("Critical / high open",
   `${num(metrics.findings_critical)} / ${num(metrics.findings_high)}`),
  ``,`## SLOs and connectors`,
  line("SLOs",`${num(metrics.slo_total)} total, `+
   `${num(metrics.slo_warning)} warning, ${num(metrics.slo_critical)} critical`),
  line("Lowest error budget remaining",
   metrics.slo_min_budget==null?"no snapshots":
    `${Math.round(num(metrics.slo_min_budget)*10)/10}%`),
  line("Connectors",`${num(metrics.connectors_active)} active, `+
   `${num(metrics.connectors_error)} error, `+
   `${num(metrics.connectors_stale)} stale`),
  ``,`Generated by Virgo MSP console from this tenant's workspace only.`,
  ``].join("\n");}
async function tenantMetrics({one},clientTeam,tenant,periodDays=30){
 const row=await one(`
  select
   (select count(*)::int from security_incidents where team=$1
     and status in ('open','triaged','awaiting_approval')) incidents_open,
   (select count(*)::int from security_incidents where team=$1
     and status in ('open','triaged','awaiting_approval')
     and severity='critical') incidents_critical,
   (select count(*)::int from security_incidents where team=$1
     and status in ('open','triaged','awaiting_approval')
     and severity='high') incidents_high,
   (select count(*)::int from security_incidents where team=$1
     and resolved_at>=now()-make_interval(days=>$3)) incidents_resolved_period,
   (select count(*)::int from security_incidents where team=$1
     and acknowledged_at>=now()-make_interval(days=>$3)) sla_responded,
   (select count(*)::int from security_incidents where team=$1
     and acknowledged_at>=now()-make_interval(days=>$3)
     and acknowledged_at-created_at<=make_interval(mins=>$2)) sla_within,
   (select count(*)::int from pentest_findings where team=$1
     and status='open') findings_open,
   (select count(*)::int from pentest_findings where team=$1
     and status='open' and severity='critical') findings_critical,
   (select count(*)::int from pentest_findings where team=$1
     and status='open' and severity='high') findings_high,
   (select count(*)::int from slo_definitions where team=$1) slo_total,
   (select count(*)::int from slo_definitions d where d.team=$1 and
     (select status from slo_snapshots s where s.slo_id=d.id
      order by checked_at desc limit 1)='warning') slo_warning,
   (select count(*)::int from slo_definitions d where d.team=$1 and
     (select status from slo_snapshots s where s.slo_id=d.id
      order by checked_at desc limit 1)='critical') slo_critical,
   (select min(budget_remaining) from slo_definitions d
     join lateral (select budget_remaining from slo_snapshots s
      where s.slo_id=d.id order by checked_at desc limit 1) x on true
     where d.team=$1) slo_min_budget,
   (select count(*)::int from connector_instances where team=$1
     and status='active') connectors_active,
   (select count(*)::int from connector_instances where team=$1
     and status='active' and last_status='error') connectors_error,
   (select count(*)::int from connector_instances where team=$1
     and status='active' and (last_sync_at is null or
      last_sync_at<now()-interval '24 hours')) connectors_stale`,
  clientTeam,tenant.response_minutes,periodDays).catch(()=>null);
 if(!row)return null;
 const metrics={...row,sla_target:Number(tenant.sla_target),
  sla_attainment:slaAttainment({responded:row.sla_responded,
   within:row.sla_within})};
 metrics.health=tenantHealth(metrics);
 return metrics;}
async function mspState(db,team){
 const [tenants,grants,reports,workspaces]=await Promise.all([
  db.rows(`select * from msp_tenants where operator_team=$1
   order by id desc limit 100`,team).catch(()=>[]),
  db.rows(`select * from msp_access_grants where operator_team=$1
   order by id desc limit 200`,team).catch(()=>[]),
  db.rows(`select id,tenant_id,period_days,title,metrics,created_at
   from msp_reports where operator_team=$1 order by id desc limit 50`,
   team).catch(()=>[]),
  db.rows(`select name from teams order by name limit 200`).catch(()=>[])]);
 const enriched=[];
 for(const t of tenants){
  const own=grants.filter(g=>Number(g.tenant_id)===Number(t.id));
  const unlocked=t.status!=="archived"&&hasDelegatedAccess(own,"read");
  const metrics=unlocked?await tenantMetrics(db,t.client_team,t):null;
  enriched.push({id:Number(t.id),name:t.name,slug:t.slug,
   client_team:t.client_team,tier:t.tier,status:t.status,
   sla_target:Number(t.sla_target),response_minutes:t.response_minutes,
   owner_email:t.owner_email,notes:t.notes,unlocked,
   access:own.length?grantState(own[0]):"none",
   metrics,created_at:t.created_at,updated_at:t.updated_at});}
 return {tenants:enriched,
  grants:grants.map(g=>({id:Number(g.id),tenant_id:Number(g.tenant_id),
   scope:g.scope,reason:g.reason,status:grantState(g),
   requested_by:g.requested_by,approved_by:g.approved_by,
   expires_at:g.expires_at,created_at:g.created_at})),
  reports:reports.map(r=>({id:Number(r.id),
   tenant_id:Number(r.tenant_id),period_days:r.period_days,
   title:r.title,metrics:r.metrics,created_at:r.created_at})),
  workspaces:workspaces.map(w=>w.name),
  summary:{tenants:tenants.length,
   active:enriched.filter(t=>t.unlocked).length,
   locked:enriched.filter(t=>!t.unlocked&&t.status!=="archived").length,
   pending_grants:grants.filter(g=>g.status==="pending").length,
   critical:enriched.filter(t=>t.metrics?.health?.band==="critical").length,
   at_risk:enriched.filter(t=>
    ["at_risk","critical"].includes(t.metrics?.health?.band)).length,
   open_incidents:enriched.reduce((n,t)=>
    n+num(t.metrics?.incidents_open),0),
   open_findings:enriched.reduce((n,t)=>
    n+num(t.metrics?.findings_open),0),
   reports:reports.length},admin:false};}
export function installMspConsole(app,{one,rows,allow,check,event}){
 const db={one,rows},base="/api/operations/msp";
 app.get(base,allow("Operations"),async(req,res)=>{
  const s=await mspState(db,req.user.team);
  s.admin=req.user.role==="admin";res.json(s);});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,team=req.user.team;
  const reply=async(extra={},status=200)=>{
   const s=await mspState(db,team);
   s.admin=req.user.role==="admin";
   return res.status(status).json({...extra,...s});};
  const admin=()=>check(req.user.role==="admin","Administrator required",403);
  const tenant=async id=>{
   const t=await one(`select * from msp_tenants
    where operator_team=$1 and id=$2`,team,Number(id)||0).catch(()=>null);
   check(t,"Tenant not found",404);return t;};
  const grantsFor=id=>rows(`select * from msp_access_grants
   where operator_team=$1 and tenant_id=$2 order by id desc`,team,id)
   .catch(()=>[]);
  if(action==="sample"){admin();
   const samples=[
    {name:"Acme Retail",client_team:"MSP Sample Acme",tier:"premium",
     sla_target:99.9,response_minutes:30,incidents:[
      ["critical","Checkout API down"],["high","Payment webhook retries"]],
     findings:0,connectors:2,connectorError:1},
    {name:"Beta Bank",client_team:"MSP Sample Beta",tier:"enterprise",
     sla_target:99.95,response_minutes:15,incidents:[
      ["medium","Branch VPN latency"]],findings:0,connectors:3,
     connectorError:0},
    {name:"Gamma Health",client_team:"MSP Sample Gamma",tier:"standard",
     sla_target:99.5,response_minutes:60,incidents:[],findings:0,
     connectors:1,connectorError:0}];
   for(const s of samples){
    await one(`insert into teams(name) values($1)
     on conflict do nothing returning name`,s.client_team).catch(()=>null);
    const v=validateTenant(s);
    let t=await one(`select * from msp_tenants
     where operator_team=$1 and client_team=$2`,team,v.client_team)
     .catch(()=>null);
    if(!t)t=await one(`insert into msp_tenants
     (operator_team,client_team,name,slug,tier,status,sla_target,
      response_minutes,owner_email,notes,created_by)
     values($1,$2,$3,$4,$5,'active',$6,$7,'ops@example.org',
      'Sample tenant (synthetic client workspace)',$8) returning *`,
     team,v.client_team,v.name,v.slug,v.tier,v.sla_target,
     v.response_minutes,req.user.id);
    // Sample grant is pre-approved for the demo and labelled as such;
    // real grants need a different administrator (see request_access).
    const existing=await grantsFor(t.id);
    if(!hasDelegatedAccess(existing,"report"))
     await one(`insert into msp_access_grants
      (operator_team,tenant_id,scope,reason,status,requested_by,
       approved_by,decided_at,expires_at)
      values($1,$2,'report','Sample delegated access (demo only)',
       'active',$3,$3,now(),now()+interval '90 days') returning id`,
      team,t.id,req.user.id);
    for(const [severity,title] of s.incidents)
     await one(`insert into security_incidents
      (team,group_key,source,title,severity,status,summary)
      values($1,$2,'msp-sample',$3,$4,'open','Synthetic sample incident')
      on conflict do nothing returning id`,
      s.client_team,`msp-sample:${v.slug}:${title}`,title,severity)
      .catch(()=>null);
    for(let i=0;i<s.connectors;i++)
     await one(`insert into connector_instances
      (team,name,catalog_key,category,protocol,status,last_status,
       last_sync_at,created_by)
      values($1,$2,'generic-rest','application','rest','active',$3,now(),$4)
      on conflict(team,name) do update set last_status=excluded.last_status,
       last_sync_at=now() returning id`,
      s.client_team,`sample-connector-${i+1}`,
      i<s.connectorError?"error":"ok",req.user.id).catch(()=>null);
    await one(`insert into slo_definitions
     (team,name,service,connection,target,window_days,query,created_by)
     values($1,'Availability','core','sample',99.9,30,'sample',$2)
     on conflict(team,name) do nothing returning id`,
     s.client_team,req.user.id).catch(()=>null);}
   await event(req,"Governance",
    "MSP sample tenants registered (3 synthetic client workspaces)");
   return reply({sample:true},201);}
  if(action==="create_tenant"){admin();
   const v=validateTenant(req.body||{});
   check(v.client_team!==team,
    "Client workspace must differ from your operator workspace",400);
   let workspace=await one("select name from teams where name=$1",
    v.client_team).catch(()=>null);
   if(!workspace){
    if(req.body?.create_workspace!==true)
     bad(`Workspace "${v.client_team}" does not exist — `+
      "pass create_workspace to create it, or link an existing workspace");
    workspace=await one(`insert into teams(name) values($1)
     returning name`,v.client_team);}
   const t=await one(`insert into msp_tenants
    (operator_team,client_team,name,slug,tier,sla_target,
     response_minutes,owner_email,notes,created_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
    team,v.client_team,v.name,v.slug,v.tier,v.sla_target,
    v.response_minutes,v.owner_email,v.notes,req.user.id)
    .catch(e=>{if(/unique|duplicate/.test(e.message||""))
     bad("Tenant workspace or slug already linked");throw e;});
   const g=validateGrant(req.body||{});
   await one(`insert into msp_access_grants
    (operator_team,tenant_id,scope,reason,requested_by,expires_at)
    values($1,$2,$3,$4,$5,$6) returning id`,
    team,t.id,g.scope,g.reason,req.user.id,g.expires_at);
   await event(req,"Governance",
    `MSP tenant "${v.name}" linked to workspace "${v.client_team}"; `+
    "delegated access pending approval");
   return reply({tenant_id:Number(t.id)},201);}
  if(action==="request_access"){admin();
   const t=await tenant(req.body?.tenant_id);
   const g=validateGrant(req.body||{});
   const row=await one(`insert into msp_access_grants
    (operator_team,tenant_id,scope,reason,requested_by,expires_at)
    values($1,$2,$3,$4,$5,$6) returning *`,
    team,t.id,g.scope,g.reason,req.user.id,g.expires_at);
   await event(req,"Governance",
    `MSP delegated ${g.scope} access requested for "${t.name}" `+
    `(${g.days} days): ${g.reason}`);
   return reply({grant_id:Number(row.id)},201);}
  if(action==="decide_access"){admin();
   const grant=await one(`select * from msp_access_grants
    where operator_team=$1 and id=$2`,team,Number(req.body?.grant_id)||0)
    .catch(()=>null);
   check(grant,"Access grant not found",404);
   check(grant.status==="pending","Grant is not pending",409);
   check(Number(grant.requested_by)!==Number(req.user.id),
    "Delegated access must be approved by a different administrator",403);
   const approve=req.body?.approve===true;
   const row=await one(`update msp_access_grants
    set status=$1,approved_by=$2,decided_at=now(),updated_at=now()
    where id=$3 returning *`,approve?"active":"rejected",
    req.user.id,grant.id);
   if(approve)await one(`update msp_tenants set status='active',
    updated_at=now() where id=$1 and status='pending_access' returning id`,
    grant.tenant_id).catch(()=>null);
   await event(req,"Governance",
    `MSP delegated access ${approve?"approved":"rejected"} `+
    `(grant #${grant.id}, scope ${grant.scope})`);
   return reply({grant_id:Number(row.id),status:row.status});}
  if(action==="revoke_access"){admin();
   const reason=str(req.body?.reason,300);
   if(reason.length<4)bad("Revocation reason is required");
   const row=await one(`update msp_access_grants set status='revoked',
    updated_at=now() where operator_team=$1 and id=$2
    and status in ('pending','active') returning *`,
    team,Number(req.body?.grant_id)||0).catch(()=>null);
   check(row,"Active or pending grant not found",404);
   await event(req,"Governance",
    `MSP delegated access revoked (grant #${row.id}): ${reason}`);
   return reply({revoked:Number(row.id)});}
  if(action==="set_tenant_status"){admin();
   const t=await tenant(req.body?.tenant_id);
   const status=["active","suspended","archived"].includes(req.body?.status)?
    req.body.status:"";
   if(!status)bad("status must be active, suspended or archived");
   await one(`update msp_tenants set status=$1,updated_at=now()
    where id=$2 returning id`,status,t.id);
   await event(req,"Governance",
    `MSP tenant "${t.name}" status ${status}`);
   return reply({tenant_id:Number(t.id),status});}
  if(action==="generate_report"){
   const t=await tenant(req.body?.tenant_id);
   const grants=await grantsFor(t.id);
   check(hasDelegatedAccess(grants,"report"),
    "Client report needs an approved, unexpired report-scope grant",403);
   const period=[7,30,90].includes(Number(req.body?.period_days))?
    Number(req.body.period_days):30;
   const metrics=await tenantMetrics(db,t.client_team,t,period);
   check(metrics,"Tenant metrics unavailable",502);
   const title=`${t.name} — service report (${period} days)`;
   const body=clientReportMarkdown(t,metrics,period);
   const row=await one(`insert into msp_reports
    (operator_team,tenant_id,period_days,title,body,metrics,created_by)
    values($1,$2,$3,$4,$5,$6,$7) returning *`,
    team,t.id,period,title,body,JSON.stringify(metrics),req.user.id);
   await event(req,"Governance",
    `MSP client report generated for "${t.name}" (${period} days)`);
   return reply({report:{id:Number(row.id),title,body,
    period_days:period,metrics}},201);}
  bad("Unknown action");});}
