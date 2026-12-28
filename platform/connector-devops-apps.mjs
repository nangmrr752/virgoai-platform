// Connector Hub Phase 4: read-only DevOps + application adapters.
// Vendor REST adapters are proven against local stub servers in tests
// and preview E2E; no live vendor system is claimed. GitLab/Jenkins
// unify with the existing bespoke integrations by normalizing into
// the same Connector Hub assets/events (the older Operations cards
// keep working unchanged). Database/queue health adapters read
// metadata only — status, version, connection/queue counts, lag —
// never table rows, keys, messages or payloads; only whitelisted
// fields are kept. Microsoft Teams reads Graph team/channel status;
// sending a Teams message is a write and stays approval-only,
// never executed. Normalized events carry user/asset/service so the
// log-anomaly correlation scan can chain them with app/network/
// security logs.
import { many } from "./text.mjs";
const str=(v,max=300)=>String(v??"").trim().slice(0,max);
const arr=v=>Array.isArray(v)?v:v&&typeof v==="object"?Object.values(v):[];
const num=v=>{const n=Number(v);return Number.isFinite(n)?n:null;};
const first=(...xs)=>xs.find(x=>x!==undefined&&x!==null&&x!=="");
const list=(v,...keys)=>{for(const k of keys){const x=k.split(".")
  .reduce((o,p)=>o?.[p],v);if(Array.isArray(x))return x;}
  return Array.isArray(v)?v:[];};
const sev=v=>{const s=str(v,40).toLowerCase();
  if(/critical|blocker|emergency|fatal|p1/.test(s))return "critical";
  if(/high|error|severe|major|p2/.test(s))return "high";
  if(/medium|moderate|warning|warn|minor|p3/.test(s))return "medium";
  if(/low|notice|p4|p5/.test(s))return "low";return "info";};
const enc=encodeURIComponent;

export const DEVOPS_APPS_ADAPTERS={
 "github-actions":{label:"GitHub Actions",vendor:"GitHub",category:"devops",
  kind:"ci",auth:"bearer",scope:"owner/repo",
  description:"GitHub Actions read: workflows and recent runs for one repository (scope = owner/repo)."},
 gitlab:{label:"GitLab CI",vendor:"GitLab",category:"devops",kind:"ci",
  auth:"api-key",scope:"project id or group/project (optional)",
  description:"GitLab read: projects and recent pipelines; unifies the existing GitLab CI card into Connector Hub assets/events."},
 jenkins:{label:"Jenkins",vendor:"Jenkins",category:"devops",kind:"ci",
  auth:"basic",scope:"folder/job (optional)",
  description:"Jenkins read: jobs, health colour and last build result; unifies the existing Jenkins card into Connector Hub."},
 argocd:{label:"Argo CD live",vendor:"Argo CD",category:"devops",
  kind:"gitops",auth:"bearer",
  description:"Argo CD live API read: applications sync/health status and revision. Virgo never syncs or rolls back."},
 flux:{label:"Flux live",vendor:"Flux",category:"devops",kind:"gitops",
  auth:"bearer",scope:"namespace (optional)",
  description:"Flux read via Kubernetes API: Kustomizations and HelmReleases readiness. Virgo never reconciles."},
 "terraform-cloud":{label:"Terraform Cloud",vendor:"HashiCorp",category:"devops",
  kind:"iac",auth:"bearer",scope:"organization",
  description:"Terraform Cloud read: organization workspaces and run status. Virgo never applies."},
 "ansible-awx":{label:"Ansible AWX / Tower",vendor:"Ansible",category:"devops",
  kind:"automation",auth:"bearer",
  description:"AWX read: job templates, recent jobs and host counts. Virgo never launches jobs."},
 harbor:{label:"Harbor registry",vendor:"Harbor",category:"devops",
  kind:"registry",auth:"basic",scope:"project (optional)",
  description:"Harbor read: projects, repositories and storage statistics."},
 "oci-registry":{label:"Docker / OCI registry",vendor:"OCI",category:"devops",
  kind:"registry",auth:"basic",
  description:"OCI registry read: catalog repositories and tags (metadata only, no image layers pulled)."},
 sonarqube:{label:"SonarQube",vendor:"SonarSource",category:"devops",
  kind:"code-quality",auth:"bearer",scope:"project key (optional)",
  description:"SonarQube read: projects, quality gate and blocker/critical issues."},
 "microsoft-teams":{label:"Microsoft Teams",vendor:"Microsoft",category:"application",
  kind:"chat",auth:"bearer",
  description:"Microsoft Graph read: joined teams and channels status. Sending messages is approval-only and never executed."},
 pagerduty:{label:"PagerDuty",vendor:"PagerDuty",category:"application",
  kind:"incident",auth:"api-key",
  description:"PagerDuty read: services and triggered/acknowledged incidents. Virgo never acknowledges or resolves."},
 opsgenie:{label:"Opsgenie",vendor:"Atlassian",category:"application",
  kind:"incident",auth:"api-key",
  description:"Opsgenie read: open alerts and teams. Virgo never acknowledges or closes alerts."},
 statuspage:{label:"Statuspage",vendor:"Atlassian",category:"application",
  kind:"status",auth:"api-key",scope:"page id",
  description:"Statuspage read: components and unresolved incidents for one page (scope = page id)."},
 "postgres-health":{label:"PostgreSQL health",vendor:"PostgreSQL",
  category:"application",kind:"database",auth:"bearer",
  description:"PostgreSQL health metadata only from a JSON health/exporter endpoint: status, version, connections, replication lag. No rows or queries."},
 "mysql-health":{label:"MySQL health",vendor:"MySQL",category:"application",
  kind:"database",auth:"bearer",
  description:"MySQL health metadata only from a JSON health/exporter endpoint: status, version, threads, replica lag. No rows or queries."},
 "redis-health":{label:"Redis health",vendor:"Redis",category:"application",
  kind:"cache",auth:"bearer",
  description:"Redis health metadata only from a JSON health/exporter endpoint: status, version, clients, memory, keyspace counts. No keys or values."},
 rabbitmq:{label:"RabbitMQ health",vendor:"RabbitMQ",category:"application",
  kind:"queue",auth:"basic",
  description:"RabbitMQ management read: nodes, queues and message counts (metadata only, messages never read)."},
 "kafka-health":{label:"Kafka health",vendor:"Apache Kafka",
  category:"application",kind:"queue",auth:"bearer",
  description:"Kafka health metadata only from a REST/admin JSON endpoint: brokers, topics, partitions, consumer lag. No records read."}};

function result(adapter,detail,{assets=[],events=[],note=""}={}){
 const meta=DEVOPS_APPS_ADAPTERS[adapter]||{};
 const group=meta.category==="application"?"application":"devops";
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
const failState=s=>/fail|error|degraded|unhealthy|down|critical|blocker/i
  .test(str(s,80));

export function normalizeDevOpsAppsPayload(adapter,payloads={},detail={}){
 const host=detail.host||"",scope=str(detail.scope_ref,200);
 if(adapter==="github-actions"){
  const runs=list(payloads.runs,"workflow_runs");
  const workflows=list(payloads.workflows,"workflows");
  const failed=runs.filter(r=>r.conclusion==="failure");
  const assets=[asset(scope||host,scope||detail.name||host,"repository",
   `github.com/${scope}`,failed.length?"degraded":"up",
   {model:"GitHub Actions",devops:{counts:{workflows:workflows.length,
     runs:runs.length,failed:failed.length,
     running:runs.filter(r=>r.status!=="completed").length}}})];
  for(const w of workflows.slice(0,100))assets.push(asset(`workflow:${w.id}`,
   w.name,"workflow",str(w.html_url,300),w.state==="active"?"active":w.state,
   {devops:{path:str(w.path,200)}}));
  const events=failed.slice(0,50).map(r=>event(`gha-run:${r.id}`,"high",
   `GitHub Actions failed: ${r.name||r.display_title||r.id}`,
   str(`${r.head_branch||""} ${r.head_sha?.slice(0,7)||""} ${r.html_url||""}`,1000),
   {asset:scope,user:str(r.actor?.login,120),service:"github-actions"}));
  return result(adapter,detail,{assets,events,
   note:`GitHub Actions read: ${many(workflows.length, "workflow(s)")}, ${many(runs.length, "run(s)")}, ${failed.length} failed`});
 }
 if(adapter==="gitlab"){
  const projects=list(payloads.projects);
  const pipelines=list(payloads.pipelines);
  const failed=pipelines.filter(p=>p.status==="failed");
  const assets=[asset(host,detail.name||host,"gitlab",host,
   failed.length?"degraded":"up",
   {model:"GitLab",devops:{counts:{projects:projects.length,
     pipelines:pipelines.length,failed:failed.length}}})];
  for(const p of projects.slice(0,100))assets.push(asset(`project:${p.id}`,
   p.path_with_namespace||p.name,"project",str(p.web_url,300),
   p.archived?"archived":"active",
   {devops:{visibility:str(p.visibility,40),
     default_branch:str(p.default_branch,80)}}));
  const events=failed.slice(0,50).map(p=>event(`gitlab-pipeline:${p.id}`,
   "high",`GitLab pipeline failed #${p.id}`,
   str(`${p.ref||""} ${p.sha?.slice(0,7)||""} ${p.web_url||""}`,1000),
   {asset:scope||host,user:str(p.user?.username,120),service:"gitlab-ci"}));
  return result(adapter,detail,{assets,events,
   note:`GitLab read: ${many(projects.length, "project(s)")}, ${many(pipelines.length, "pipeline(s)")}, ${failed.length} failed`});
 }
 if(adapter==="jenkins"){
  const jobs=list(payloads.jobs,"jobs");
  const failed=jobs.filter(j=>/red|aborted/.test(str(j.color,40))||
   j.lastBuild?.result==="FAILURE");
  const assets=[asset(host,detail.name||host,"jenkins",host,
   failed.length?"degraded":"up",
   {model:"Jenkins",version:str(payloads.jobs?.version,80),
    devops:{counts:{jobs:jobs.length,failed:failed.length,
     building:jobs.filter(j=>j.lastBuild?.building).length}}})];
  for(const j of jobs.slice(0,200))assets.push(asset(`job:${j.name}`,j.name,
   "ci-job",str(j.url,300),
   j.lastBuild?.building?"running":j.lastBuild?.result==="SUCCESS"?"up":
    j.lastBuild?.result?str(j.lastBuild.result,40).toLowerCase():"unknown",
   {devops:{color:str(j.color,40),
     last_build:num(j.lastBuild?.number)}}));
  const events=failed.slice(0,50).map(j=>event(`jenkins-job:${j.name}`,
   "high",`Jenkins job failing: ${j.name}`,
   str(`${j.url||""} last build ${j.lastBuild?.number||""} ${j.lastBuild?.result||j.color||""}`,1000),
   {asset:j.name,service:"jenkins"}));
  return result(adapter,detail,{assets,events,
   note:`Jenkins read: ${many(jobs.length, "job(s)")}, ${failed.length} failing`});
 }
 if(adapter==="argocd"){
  const apps=list(payloads.apps,"items");
  const bad=apps.filter(a=>failState(a.status?.health?.status)||
   a.status?.sync?.status==="OutOfSync");
  const assets=[asset(host,detail.name||host,"gitops",host,
   bad.length?"degraded":"up",
   {model:"Argo CD",devops:{counts:{applications:apps.length,
     degraded:bad.length}}})];
  for(const a of apps.slice(0,200))assets.push(asset(
   `app:${a.metadata?.namespace||"default"}/${a.metadata?.name}`,
   a.metadata?.name,"argocd-application",host,
   str(a.status?.health?.status||"unknown",40).toLowerCase(),
   {devops:{sync:str(a.status?.sync?.status,40),
     project:str(a.spec?.project,80),
     revision:str(a.status?.sync?.revision,80).slice(0,12)}}));
  const events=bad.slice(0,50).map(a=>event(
   `argocd:${a.metadata?.name}`,
   failState(a.status?.health?.status)?"high":"medium",
   `Argo CD ${a.metadata?.name} ${a.status?.health?.status||""} ${a.status?.sync?.status||""}`,
   "Application is degraded or out of sync. Virgo never syncs or rolls back.",
   {asset:str(a.metadata?.name,160),service:"argocd"}));
  return result(adapter,detail,{assets,events,
   note:`Argo CD read: ${many(apps.length, "application(s)")}, ${bad.length} degraded/out-of-sync`});
 }
 if(adapter==="flux"){
  const kust=list(payloads.kustomizations,"items");
  const helm=list(payloads.helmreleases,"items");
  const ready=x=>arr(x.status?.conditions)
   .some(c=>c.type==="Ready"&&c.status==="True");
  const all=[...kust.map(x=>({...x,_kind:"kustomization"})),
   ...helm.map(x=>({...x,_kind:"helmrelease"}))];
  const bad=all.filter(x=>!ready(x));
  const assets=[asset(host,detail.name||host,"gitops",host,
   bad.length?"degraded":"up",
   {model:"Flux",devops:{counts:{kustomizations:kust.length,
     helmreleases:helm.length,not_ready:bad.length}}})];
  for(const x of all.slice(0,200))assets.push(asset(
   `${x._kind}:${x.metadata?.namespace||"default"}/${x.metadata?.name}`,
   x.metadata?.name,x._kind,host,ready(x)?"ready":"not-ready",
   {devops:{namespace:str(x.metadata?.namespace,80),
     revision:str(x.status?.lastAppliedRevision||
      x.status?.lastAttemptedRevision,120).slice(0,40),
     suspended:x.spec?.suspend===true}}));
  const events=bad.slice(0,50).map(x=>event(
   `flux:${x._kind}:${x.metadata?.name}`,"high",
   `Flux ${x._kind} not ready: ${x.metadata?.name}`,
   str(arr(x.status?.conditions).find(c=>c.type==="Ready")?.message||
    "Ready condition is not True. Virgo never reconciles.",1000),
   {asset:str(x.metadata?.name,160),service:"flux"}));
  return result(adapter,detail,{assets,events,
   note:`Flux read: ${many(kust.length, "kustomization(s)")}, ${many(helm.length, "helmrelease(s)")}, ${bad.length} not ready`});
 }
 if(adapter==="terraform-cloud"){
  const workspaces=list(payloads.workspaces,"data");
  const bad=workspaces.filter(w=>failState(
   w.attributes?.["latest-run"]?.status||w.attributes?.["run-status"]));
  const assets=[asset(scope||host,scope||detail.name||host,
   "terraform-organization",host,bad.length?"degraded":"up",
   {model:"Terraform Cloud",devops:{counts:{workspaces:workspaces.length,
     errored:bad.length}}})];
  for(const w of workspaces.slice(0,200))assets.push(asset(
   `workspace:${w.id}`,w.attributes?.name,"terraform-workspace",host,
   str(w.attributes?.["latest-run"]?.status||
    (w.attributes?.locked?"locked":"active"),40).toLowerCase(),
   {devops:{terraform_version:str(w.attributes?.["terraform-version"],40),
     locked:w.attributes?.locked===true,
     auto_apply:w.attributes?.["auto-apply"]===true}}));
  const events=bad.slice(0,50).map(w=>event(`tfc:${w.id}`,"high",
   `Terraform workspace errored: ${w.attributes?.name}`,
   "Latest run status is errored. Virgo never applies.",
   {asset:str(w.attributes?.name,160),service:"terraform-cloud"}));
  return result(adapter,detail,{assets,events,
   note:`Terraform Cloud read: ${many(workspaces.length, "workspace(s)")}, ${bad.length} errored`});
 }
 if(adapter==="ansible-awx"){
  const templates=list(payloads.templates,"results");
  const jobs=list(payloads.jobs,"results");
  const failed=jobs.filter(j=>j.status==="failed"||j.status==="error");
  const assets=[asset(host,detail.name||host,"automation",host,
   failed.length?"degraded":"up",
   {model:"Ansible AWX",devops:{counts:{templates:templates.length,
     jobs:jobs.length,failed:failed.length,
     hosts:num(payloads.hosts?.count)||0}}})];
  for(const t of templates.slice(0,100))assets.push(asset(
   `template:${t.id}`,t.name,"job-template",host,
   t.last_job_run?"active":"unknown",
   {devops:{last_status:str(t.status,40)}}));
  const events=failed.slice(0,50).map(j=>event(`awx-job:${j.id}`,"high",
   `AWX job failed: ${j.name||j.id}`,
   str(`status ${j.status} finished ${j.finished||""}. Virgo never launches jobs.`,1000),
   {asset:str(j.name,160),service:"ansible-awx"}));
  return result(adapter,detail,{assets,events,
   note:`AWX read: ${many(templates.length, "template(s)")}, ${many(jobs.length, "job(s)")}, ${failed.length} failed`});
 }
 if(adapter==="harbor"){
  const projects=list(payloads.projects);
  const repos=list(payloads.repositories);
  const stats=payloads.statistics||{};
  const assets=[asset(host,detail.name||host,"registry",host,"up",
   {model:"Harbor",devops:{counts:{projects:num(stats.total_project_count)||projects.length,
     repositories:num(stats.total_repo_count)||repos.length}}})];
  for(const p of projects.slice(0,100))assets.push(asset(`project:${p.project_id}`,
   p.name,"registry-project",host,p.metadata?.public==="true"?"public":"private",
   {devops:{repo_count:num(p.repo_count),
     public:p.metadata?.public==="true"}}));
  for(const r of repos.slice(0,100))assets.push(asset(`repo:${r.name}`,r.name,
   "repository",host,"active",
   {devops:{artifact_count:num(r.artifact_count),
     pull_count:num(r.pull_count)}}));
  const events=projects.filter(p=>p.metadata?.public==="true").slice(0,20)
   .map(p=>event(`harbor-public:${p.project_id}`,"medium",
    `Harbor project is public: ${p.name}`,
    "Public registry project — verify this is intended.",
    {asset:str(p.name,160),service:"harbor"}));
  return result(adapter,detail,{assets,events,
   note:`Harbor read: ${many(projects.length, "project(s)")}, ${many(repos.length, "repositor(ies)")}`});
 }
 if(adapter==="oci-registry"){
  const repos=list(payloads.catalog,"repositories");
  const tags=list(payloads.tags,"tags");
  const assets=[asset(host,detail.name||host,"registry",host,"up",
   {model:"OCI registry",devops:{counts:{repositories:repos.length,
     tags:tags.length}}})];
  for(const r of repos.slice(0,200))assets.push(asset(`repo:${r}`,r,
   "repository",host,"active",{devops:{}}));
  return result(adapter,detail,{assets,events:[],
   note:`OCI registry read: ${many(repos.length, "repositor(ies)")}, metadata only`});
 }
 if(adapter==="sonarqube"){
  const projects=list(payloads.projects,"components");
  const gate=payloads.gate?.projectStatus||{};
  const issues=list(payloads.issues,"issues");
  const assets=[asset(host,detail.name||host,"code-quality",host,
   gate.status==="ERROR"||issues.length?"degraded":"up",
   {model:"SonarQube",devops:{quality_gate:str(gate.status,40),
     counts:{projects:projects.length,
      blocker_critical_issues:issues.length}}})];
  for(const p of projects.slice(0,100))assets.push(asset(`project:${p.key}`,
   p.name||p.key,"sonar-project",host,"active",
   {devops:{key:str(p.key,160),visibility:str(p.visibility,40)}}));
  const events=[
   ...(gate.status==="ERROR"?[event(`sonar-gate:${scope||host}`,"high",
     `SonarQube quality gate failed: ${scope||host}`,
     "Quality gate status ERROR.",{asset:scope||host,service:"sonarqube"})]:[]),
   ...issues.slice(0,50).map(i=>event(`sonar-issue:${i.key}`,sev(i.severity),
     str(i.message||"SonarQube issue",240),
     str(`${i.rule||""} ${i.component||""}`,1000),
     {asset:str(i.component||scope||host,200),service:"sonarqube"}))];
  return result(adapter,detail,{assets,events,
   note:`SonarQube read: ${many(projects.length, "project(s)")}, gate ${gate.status||"unknown"}, ${many(issues.length, "blocker/critical issue(s)")}`});
 }
 if(adapter==="microsoft-teams"){
  const teams=list(payloads.teams,"value");
  const channels=list(payloads.channels,"value");
  const assets=[asset(host,detail.name||host,"chat",host,"up",
   {model:"Microsoft Teams",application:{counts:{teams:teams.length,
     channels:channels.length}}})];
  for(const t of teams.slice(0,100))assets.push(asset(`team:${t.id}`,
   t.displayName,"team",host,"active",
   {application:{description:str(t.description,300)}}));
  for(const c of channels.slice(0,100))assets.push(asset(`channel:${c.id}`,
   c.displayName,"channel",host,"active",
   {application:{membership:str(c.membershipType,40)}}));
  return result(adapter,detail,{assets,events:[],
   note:`Teams read: ${many(teams.length, "team(s)")}, ${many(channels.length, "channel(s)")}; sending is approval-only, never executed`});
 }
 if(adapter==="pagerduty"){
  const incidents=list(payloads.incidents,"incidents");
  const services=list(payloads.services,"services");
  const open=incidents.filter(i=>i.status!=="resolved");
  const assets=[asset(host,detail.name||host,"incident-management",host,
   open.some(i=>i.urgency==="high")?"degraded":"up",
   {model:"PagerDuty",application:{counts:{services:services.length,
     open_incidents:open.length}}})];
  for(const s of services.slice(0,100))assets.push(asset(`service:${s.id}`,
   s.name,"service",host,str(s.status||"active",40).toLowerCase(),
   {application:{}}));
  const events=open.slice(0,100).map(i=>event(`pagerduty:${i.id}`,
   i.urgency==="high"?"critical":"high",
   str(i.title||i.summary||"PagerDuty incident",240),
   str(`${i.status} urgency ${i.urgency} service ${i.service?.summary||""}. Virgo never acknowledges or resolves.`,1000),
   {asset:str(i.service?.summary||host,160),
    user:str(i.assignments?.[0]?.assignee?.summary,120),
    service:"pagerduty"}));
  return result(adapter,detail,{assets,events,
   note:`PagerDuty read: ${many(services.length, "service(s)")}, ${many(open.length, "open incident(s)")}`});
 }
 if(adapter==="opsgenie"){
  const alerts=list(payloads.alerts,"data");
  const teams=list(payloads.teams,"data");
  const open=alerts.filter(a=>a.status!=="closed");
  const assets=[asset(host,detail.name||host,"incident-management",host,
   open.some(a=>["P1","P2"].includes(a.priority))?"degraded":"up",
   {model:"Opsgenie",application:{counts:{teams:teams.length,
     open_alerts:open.length}}})];
  const events=open.slice(0,100).map(a=>event(`opsgenie:${a.id}`,
   sev(a.priority),str(a.message||"Opsgenie alert",240),
   str(`${a.priority||""} ${a.status||""} ${arr(a.teams).map(t=>t.name).join(", ")}. Virgo never acknowledges or closes.`,1000),
   {asset:str(a.entity||host,160),user:str(a.owner,120),
    service:"opsgenie"}));
  return result(adapter,detail,{assets,events,
   note:`Opsgenie read: ${many(teams.length, "team(s)")}, ${many(open.length, "open alert(s)")}`});
 }
 if(adapter==="statuspage"){
  const page=payloads.page||{};
  const components=list(payloads.components);
  const incidents=list(payloads.incidents);
  const bad=components.filter(c=>c.status!=="operational");
  const assets=[asset(page.id||scope||host,page.name||detail.name||host,
   "status-page",str(page.url,300)||host,
   incidents.length||bad.length?"degraded":"up",
   {model:"Statuspage",application:{counts:{components:components.length,
     degraded:bad.length,unresolved_incidents:incidents.length}}})];
  for(const c of components.slice(0,100))assets.push(asset(
   `component:${c.id}`,c.name,"component",host,
   str(c.status,60).toLowerCase(),{application:{group:c.group===true}}));
  const events=[
   ...incidents.slice(0,50).map(i=>event(`statuspage:${i.id}`,
     sev(i.impact),str(i.name||"Statuspage incident",240),
     str(`${i.status||""} impact ${i.impact||""}`,1000),
     {asset:str(page.name||host,160),service:"statuspage"})),
   ...bad.slice(0,50).map(c=>event(`statuspage-component:${c.id}`,
     c.status==="major_outage"?"critical":"high",
     `Component ${c.name} ${c.status}`,"Component is not operational.",
     {asset:str(c.name,160),service:"statuspage"}))];
  return result(adapter,detail,{assets,events,
   note:`Statuspage read: ${many(components.length, "component(s)")}, ${many(incidents.length, "unresolved incident(s)")}`});
 }
 if(["postgres-health","mysql-health","redis-health","kafka-health"]
   .includes(adapter)){
  // Metadata whitelist only: any rows/keys/records in the payload are
  // dropped here and never stored.
  const h=payloads.health||{};
  const meta=DEVOPS_APPS_ADAPTERS[adapter];
  const status=str(first(h.status,h.state,h.health,
   h.up===true?"up":h.up===false?"down":"unknown"),40).toLowerCase();
  const counts={};
  for(const k of ["connections","active_connections","threads_connected",
    "connected_clients","brokers","topics","partitions","replicas",
    "keyspace_keys","databases"])
   if(num(h[k])!=null)counts[k]=num(h[k]);
  const lag=num(first(h.replication_lag_seconds,h.replica_lag_seconds,
   h.consumer_lag,h.lag_seconds));
  const degraded=/down|error|unhealthy|critical/.test(status)||
   (lag!=null&&lag>60);
  const assets=[asset(host,detail.name||host,meta.kind,host,
   degraded?"degraded":status,
   {model:meta.vendor,version:str(h.version,80),
    application:{role:str(h.role,40),lag_seconds:lag,counts,
     metadata_only:true}})];
  const events=degraded?[event(`${adapter}:${host}`,
   /down|critical/.test(status)?"critical":"high",
   `${meta.label} degraded: ${status}`,
   str(`status ${status}${lag!=null?`, lag ${lag}s`:""}. Metadata only — no data was read.`,1000),
   {asset:host,service:adapter})]:[];
  return result(adapter,detail,{assets,events,
   note:`${meta.label} metadata read: status ${status}${lag!=null?`, lag ${lag}s`:""}; no data rows/keys/records read`});
 }
 if(adapter==="rabbitmq"){
  const overview=payloads.overview||{};
  const queues=list(payloads.queues);
  const nodes=list(payloads.nodes);
  const totals=overview.queue_totals||{};
  const backed=queues.filter(q=>num(q.messages_ready)>10000);
  const assets=[asset(host,overview.cluster_name||detail.name||host,"queue",
   host,backed.length?"degraded":"up",
   {model:"RabbitMQ",version:str(overview.rabbitmq_version,80),
    application:{counts:{nodes:nodes.length,queues:queues.length,
     messages_ready:num(totals.messages_ready)||0,
     messages_unacknowledged:num(totals.messages_unacknowledged)||0,
     connections:num(overview.object_totals?.connections)||0},
     metadata_only:true}})];
  for(const q of queues.slice(0,100))assets.push(asset(
   `queue:${q.vhost||"/"}/${q.name}`,q.name,"queue",host,
   str(q.state||"running",40).toLowerCase(),
   {application:{vhost:str(q.vhost,80),
     messages_ready:num(q.messages_ready)||0,
     consumers:num(q.consumers)||0,metadata_only:true}}));
  const events=backed.slice(0,50).map(q=>event(
   `rabbitmq-backlog:${q.vhost||"/"}/${q.name}`,"high",
   `RabbitMQ queue backlog: ${q.name}`,
   `${num(q.messages_ready)} messages ready (count only; messages never read).`,
   {asset:str(q.name,160),service:"rabbitmq"}));
  return result(adapter,detail,{assets,events,
   note:`RabbitMQ metadata read: ${many(nodes.length, "node(s)")}, ${many(queues.length, "queue(s)")}; messages never read`});
 }
 throw Object.assign(Error(`Unsupported DevOps/apps adapter ${adapter}`),
  {status:400,public:true});
}
async function optional(request,path,opts={}){
 try{return await request(path,opts);}catch{return null;}
}
export async function syncDevOpsAppsAdapter(detail,credentials,request){
 const adapter=detail.adapter,scope=str(detail.scope_ref,200);
 const token=credentials.token||credentials.api_key||credentials.password||"";
 const needScope=label=>{if(!scope)throw Object.assign(
   Error(`${label} scope is required (set Scope ref in the connector form)`),
   {status:400,public:true});};
 if(adapter==="github-actions"){
  needScope("GitHub owner/repo");
  const runs=await request(`/repos/${scope}/actions/runs?per_page=50`);
  const workflows=await optional(request,
   `/repos/${scope}/actions/workflows?per_page=100`);
  return normalizeDevOpsAppsPayload(adapter,
   {runs:runs.json,workflows:workflows?.json},detail);
 }
 if(adapter==="gitlab"){
  const headers={"private-token":token};
  const projects=await request("/api/v4/projects?per_page=50&membership=true",
   {auth:"none",headers});
  const pipelines=scope?await optional(request,
   `/api/v4/projects/${enc(scope)}/pipelines?per_page=50`,
   {auth:"none",headers}):null;
  return normalizeDevOpsAppsPayload(adapter,
   {projects:projects.json,pipelines:pipelines?.json},detail);
 }
 if(adapter==="jenkins"){
  const prefix=scope?`/job/${scope.split("/").map(enc).join("/job/")}`:"";
  const jobs=await request(`${prefix}/api/json`);
  return normalizeDevOpsAppsPayload(adapter,{jobs:jobs.json},detail);
 }
 if(adapter==="argocd"){
  const apps=await request("/api/v1/applications");
  return normalizeDevOpsAppsPayload(adapter,{apps:apps.json},detail);
 }
 if(adapter==="flux"){
  const ns=scope?`/namespaces/${enc(scope)}`:"";
  const kust=await request(
   `/apis/kustomize.toolkit.fluxcd.io/v1${ns}/kustomizations`);
  const helm=await optional(request,
   `/apis/helm.toolkit.fluxcd.io/v2${ns}/helmreleases`);
  return normalizeDevOpsAppsPayload(adapter,
   {kustomizations:kust.json,helmreleases:helm?.json},detail);
 }
 if(adapter==="terraform-cloud"){
  needScope("Terraform Cloud organization");
  const workspaces=await request(
   `/api/v2/organizations/${enc(scope)}/workspaces?page[size]=100`);
  return normalizeDevOpsAppsPayload(adapter,
   {workspaces:workspaces.json},detail);
 }
 if(adapter==="ansible-awx"){
  const templates=await request("/api/v2/job_templates/?page_size=100");
  const [jobs,hosts]=await Promise.all([
   optional(request,"/api/v2/jobs/?order_by=-finished&page_size=50"),
   optional(request,"/api/v2/hosts/?page_size=1")]);
  return normalizeDevOpsAppsPayload(adapter,{templates:templates.json,
   jobs:jobs?.json,hosts:hosts?.json},detail);
 }
 if(adapter==="harbor"){
  const projects=await request("/api/v2.0/projects?page_size=100");
  const [statistics,repositories]=await Promise.all([
   optional(request,"/api/v2.0/statistics"),
   scope?optional(request,
    `/api/v2.0/projects/${enc(scope)}/repositories?page_size=100`):null]);
  return normalizeDevOpsAppsPayload(adapter,{projects:projects.json,
   statistics:statistics?.json,repositories:repositories?.json},detail);
 }
 if(adapter==="oci-registry"){
  const catalog=await request("/v2/_catalog?n=200");
  const firstRepo=list(catalog.json,"repositories")[0];
  const tags=firstRepo?await optional(request,
   `/v2/${firstRepo}/tags/list?n=100`):null;
  return normalizeDevOpsAppsPayload(adapter,
   {catalog:catalog.json,tags:tags?.json},detail);
 }
 if(adapter==="sonarqube"){
  const projects=await request("/api/projects/search?ps=100");
  const [gate,issues]=await Promise.all([
   scope?optional(request,
    `/api/qualitygates/project_status?projectKey=${enc(scope)}`):null,
   optional(request,
    "/api/issues/search?severities=BLOCKER,CRITICAL&resolved=false&ps=50")]);
  return normalizeDevOpsAppsPayload(adapter,{projects:projects.json,
   gate:gate?.json,issues:issues?.json},detail);
 }
 if(adapter==="microsoft-teams"){
  const teams=await request("/v1.0/me/joinedTeams");
  const firstTeam=list(teams.json,"value")[0];
  const channels=firstTeam?await optional(request,
   `/v1.0/teams/${enc(firstTeam.id)}/channels`):null;
  return normalizeDevOpsAppsPayload(adapter,
   {teams:teams.json,channels:channels?.json},detail);
 }
 if(adapter==="pagerduty"){
  const headers={authorization:`Token token=${token}`,
   accept:"application/vnd.pagerduty+json;version=2"};
  const incidents=await request("/incidents?limit=100",
   {auth:"none",headers});
  const services=await optional(request,"/services?limit=100",
   {auth:"none",headers});
  return normalizeDevOpsAppsPayload(adapter,
   {incidents:incidents.json,services:services?.json},detail);
 }
 if(adapter==="opsgenie"){
  const headers={authorization:`GenieKey ${token}`};
  const alerts=await request("/v2/alerts?limit=100",{auth:"none",headers});
  const teams=await optional(request,"/v2/teams",{auth:"none",headers});
  return normalizeDevOpsAppsPayload(adapter,
   {alerts:alerts.json,teams:teams?.json},detail);
 }
 if(adapter==="statuspage"){
  needScope("Statuspage page id");
  const headers={authorization:`OAuth ${token}`};
  const page=await request(`/v1/pages/${enc(scope)}`,
   {auth:"none",headers});
  const [components,incidents]=await Promise.all([
   optional(request,`/v1/pages/${enc(scope)}/components`,
    {auth:"none",headers}),
   optional(request,`/v1/pages/${enc(scope)}/incidents/unresolved`,
    {auth:"none",headers})]);
  return normalizeDevOpsAppsPayload(adapter,{page:page.json,
   components:components?.json,incidents:incidents?.json},detail);
 }
 if(["postgres-health","mysql-health","redis-health","kafka-health"]
   .includes(adapter)){
  const health=await request(detail.feed_path||"/health");
  return normalizeDevOpsAppsPayload(adapter,{health:health.json},detail);
 }
 if(adapter==="rabbitmq"){
  const overview=await request("/api/overview");
  const [queues,nodes]=await Promise.all([
   optional(request,"/api/queues"),optional(request,"/api/nodes")]);
  return normalizeDevOpsAppsPayload(adapter,{overview:overview.json,
   queues:queues?.json,nodes:nodes?.json},detail);
 }
 throw Object.assign(Error(`Unsupported DevOps/apps adapter ${adapter}`),
  {status:400,public:true});
}
export function sampleDevOpsAppsData(){
 const base=(adapter,name,host,payloads,scope_ref="")=>{
  const meta=DEVOPS_APPS_ADAPTERS[adapter];
  return {catalog_key:adapter,name,host,category:meta.category,
   status:"sample",proof:"stub",
   ...normalizeDevOpsAppsPayload(adapter,payloads,
    {host,name,adapter,scope_ref})};};
 return [
  base("github-actions","sample-github-actions","api.github.com",{
   workflows:{workflows:[{id:1,name:"CI",state:"active",path:".github/workflows/ci.yml"}]},
   runs:{workflow_runs:[
    {id:11,name:"CI",conclusion:"success",status:"completed",head_branch:"main",head_sha:"abc1234",actor:{login:"soknang"}},
    {id:12,name:"CI",conclusion:"failure",status:"completed",head_branch:"feat/x",head_sha:"def5678",actor:{login:"soknang"}}]}},
   "nangmrr752/virgoai-platform"),
  base("gitlab","sample-gitlab","gitlab.example.com",{
   projects:[{id:7,name:"api",path_with_namespace:"ksn/api",visibility:"private",default_branch:"main"}],
   pipelines:[{id:21,status:"failed",ref:"main",sha:"abc1234",user:{username:"soknang"}}]},
   "ksn/api"),
  base("jenkins","sample-jenkins","192.0.2.201",{
   jobs:{jobs:[{name:"checkout-build",color:"blue",lastBuild:{number:42,result:"SUCCESS"}},
    {name:"nightly",color:"red",lastBuild:{number:9,result:"FAILURE"}}]}}),
  base("argocd","sample-argocd","192.0.2.202",{
   apps:{items:[{metadata:{name:"checkout",namespace:"argocd"},
     spec:{project:"default"},
     status:{health:{status:"Degraded"},sync:{status:"OutOfSync",revision:"abc1234"}}},
    {metadata:{name:"worker",namespace:"argocd"},spec:{project:"default"},
     status:{health:{status:"Healthy"},sync:{status:"Synced",revision:"def5678"}}}]}}),
  base("flux","sample-flux","192.0.2.203",{
   kustomizations:{items:[{metadata:{name:"apps",namespace:"flux-system"},
     status:{lastAppliedRevision:"main@sha1:abc1234",
      conditions:[{type:"Ready",status:"True"}]}}]},
   helmreleases:{items:[{metadata:{name:"ingress",namespace:"flux-system"},
     status:{conditions:[{type:"Ready",status:"False",
      message:"Helm upgrade failed"}]}}]}}),
  base("terraform-cloud","sample-terraform","app.terraform.io",{
   workspaces:{data:[{id:"ws-1",attributes:{name:"prod-network",
     "terraform-version":"1.9.0",locked:false,"auto-apply":false,
     "latest-run":{status:"applied"}}},
    {id:"ws-2",attributes:{name:"prod-app","terraform-version":"1.9.0",
     "latest-run":{status:"errored"}}}]}},
   "ksn"),
  base("ansible-awx","sample-awx","192.0.2.204",{
   templates:{results:[{id:3,name:"patch-servers",status:"successful"}]},
   jobs:{results:[{id:31,name:"patch-servers",status:"failed",
     finished:"2026-12-25T10:00:00Z"}]},
   hosts:{count:24}}),
  base("harbor","sample-harbor","192.0.2.205",{
   projects:[{project_id:1,name:"ksn",repo_count:4,metadata:{public:"false"}},
    {project_id:2,name:"public-images",repo_count:2,metadata:{public:"true"}}],
   statistics:{total_project_count:2,total_repo_count:6},
   repositories:[{name:"ksn/checkout",artifact_count:12,pull_count:340}]},
   "ksn"),
  base("oci-registry","sample-registry","192.0.2.206",{
   catalog:{repositories:["checkout","worker","api"]},
   tags:{name:"checkout",tags:["1.4","1.5","latest"]}}),
  base("sonarqube","sample-sonarqube","192.0.2.207",{
   projects:{components:[{key:"checkout",name:"Checkout",visibility:"private"}]},
   gate:{projectStatus:{status:"ERROR"}},
   issues:{issues:[{key:"i1",severity:"BLOCKER",
     message:"SQL injection vulnerability",rule:"javasecurity:S3649",
     component:"checkout:src/Login.java"}]}},
   "checkout"),
  base("microsoft-teams","sample-teams","graph.microsoft.com",{
   teams:{value:[{id:"t1",displayName:"IT Operations",
     description:"Ops team"}]},
   channels:{value:[{id:"c1",displayName:"incidents",
     membershipType:"standard"}]}}),
  base("pagerduty","sample-pagerduty","api.pagerduty.com",{
   services:{services:[{id:"s1",name:"checkout-api",status:"active"}]},
   incidents:{incidents:[{id:"i1",title:"Checkout latency high",
     status:"triggered",urgency:"high",
     service:{summary:"checkout-api"},
     assignments:[{assignee:{summary:"Soknang"}}]}]}}),
  base("opsgenie","sample-opsgenie","api.opsgenie.com",{
   teams:{data:[{id:"t1",name:"platform"}]},
   alerts:{data:[{id:"a1",message:"Disk full on db01",priority:"P2",
     status:"open",entity:"db01",owner:"soknang",
     teams:[{name:"platform"}]}]}}),
  base("statuspage","sample-statuspage","api.statuspage.io",{
   page:{id:"page1",name:"KSN Status",url:"https://status.example.com"},
   components:[{id:"c1",name:"API",status:"operational"},
    {id:"c2",name:"Checkout",status:"partial_outage"}],
   incidents:[{id:"i1",name:"Checkout degraded",status:"investigating",
     impact:"major"}]},
   "page1"),
  base("postgres-health","sample-postgres","192.0.2.208",{
   health:{status:"up",version:"16.4",role:"primary",
    active_connections:42,replication_lag_seconds:2,
    sample_row_must_not_be_stored:"secret-row"}}),
  base("mysql-health","sample-mysql","192.0.2.209",{
   health:{status:"up",version:"8.4",role:"replica",
    threads_connected:18,replica_lag_seconds:95}}),
  base("redis-health","sample-redis","192.0.2.210",{
   health:{status:"up",version:"7.4",connected_clients:64,
    keyspace_keys:120000}}),
  base("rabbitmq","sample-rabbitmq","192.0.2.211",{
   overview:{cluster_name:"rabbit@prod",rabbitmq_version:"4.0",
    queue_totals:{messages_ready:15000,messages_unacknowledged:12},
    object_totals:{connections:38}},
   queues:[{name:"orders",vhost:"/",state:"running",
     messages_ready:15000,consumers:3}],
   nodes:[{name:"rabbit@prod",running:true}]}),
  base("kafka-health","sample-kafka","192.0.2.212",{
   health:{status:"up",version:"3.9",brokers:3,topics:42,
    partitions:318,consumer_lag:1200}})];
}
