// Release automation (Admin -> Release). Prepares a release plan only:
// version bump, changelog section, release notes, QA checklist,
// screenshot/poster prompts, tag/release dry-run validation and a
// rollback plan. Virgo never tags, pushes or publishes from here —
// publishing stays a separate owner gate on GitHub. Plans are stored
// per workspace so the checklist survives reloads and hand-offs.
import { many } from "./text.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
export const RELEASE_BUMPS=["patch","minor","major","prerelease"];
export const DEFAULT_CURRENT_VERSION="0.9.0-alpha";
const SEMVER=/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;
export function parseVersion(value){
 const m=SEMVER.exec(String(value||"").trim().replace(/^v/,""));
 if(!m)return null;
 return {major:+m[1],minor:+m[2],patch:+m[3],pre:m[4]||""};}
export function formatVersion(v){
 return `${v.major}.${v.minor}.${v.patch}${v.pre?"-"+v.pre:""}`;}
export function bumpVersion(current,bump){
 const v=parseVersion(current);
 if(!v)bad("current version must look like 0.9.0 or 0.9.0-alpha");
 if(!RELEASE_BUMPS.includes(bump))
  bad(`bump must be one of ${RELEASE_BUMPS.join(", ")}`);
 const next={...v};
 if(bump==="major"){next.major++;next.minor=0;next.patch=0;}
 if(bump==="minor"){next.minor++;next.patch=0;}
 if(bump==="patch")next.patch++;
 // Prerelease keeps the channel (alpha/beta/rc) and bumps the number
 // after it, or starts at .1; a stable version gains -alpha.
 if(bump==="prerelease"){
  const m=/^([a-z]+)(?:\.(\d+))?$/.exec(v.pre);
  next.pre=m?`${m[1]}.${(+(m[2]||0))+1}`:"alpha";}
 return formatVersion(next);}
export function parsePrLines(text){
 const prs=[];
 for(const line of String(text||"").split(/\n/).map(s=>s.trim())
  .filter(Boolean).slice(0,100)){
  const m=/^#?(\d+)[\s:.-]+(.+)$/.exec(line);
  if(m)prs.push({number:+m[1],title:m[2].trim().slice(0,200)});
  else prs.push({number:null,title:line.slice(0,200)});}
 return prs;}
const SECRET_SHAPED=/(api[_-]?key|secret|password|token)\s*[:=]\s*\S+|ghp_[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/i;
export const QA_CHECKLIST=[
 {key:"tests",label:"Platform tests pass (count recorded)"},
 {key:"build",label:"Production build succeeds"},
 {key:"smoke",label:"Browser smoke green in CI on the release head"},
 {key:"ui-audit",label:"Every feature page checked desktop/mobile, dark/light, EN/KM"},
 {key:"changelog",label:"CHANGELOG Unreleased renamed to the new version + date"},
 {key:"readme",label:"README screenshot and feature counts refreshed"},
 {key:"migrations",label:"Migration list reviewed; newest migration named in notes"},
 {key:"limits",label:"Honest limits section reviewed — no live claim without proof"},
 {key:"rollback",label:"Rollback target (previous tag) confirmed reachable"}];
export function buildReleasePlan(input={}){
 const current=String(input.current_version||DEFAULT_CURRENT_VERSION)
  .trim().replace(/^v/,"");
 const bump=String(input.bump||"minor");
 const version=bumpVersion(current,bump);
 const prs=Array.isArray(input.prs)?input.prs
  :parsePrLines(input.pr_lines);
 const highlights=String(input.highlights||"").split(/\n/)
  .map(s=>s.trim()).filter(Boolean).slice(0,20);
 const features=Number.isFinite(+input.features)&&+input.features>0
  ?Math.floor(+input.features):null;
 const date=/^\d{4}-\d{2}-\d{2}$/.test(input.date||"")?input.date
  :new Date().toISOString().slice(0,10);
 const tag=`v${version}`;
 const prRange=prs.filter(p=>p.number).map(p=>p.number);
 const range=prRange.length
  ?`PRs #${Math.min(...prRange)}–#${Math.max(...prRange)}`:"";
 const notes=[
  `Virgo AI Platform ${tag} — the self-hosted AI platform for IT teams.`,
  "",
  `Since v${current}${range?`: ${range}`:""}`+
   `${features?`, ${features} features across 9 workflows`:""}.`,
  "",
  "## What's new","",
  ...(highlights.length?highlights.map(h=>`- ${h}`)
   :["- (add highlights before publishing)"]),
  ...(prs.length?["","## Merged pull requests","",
   ...prs.map(p=>`- ${p.number?`#${p.number} `:""}${p.title}`)]:[]),
  "",
  "## Honest limits","",
  "- Alpha software: verify against your own environment before production use.",
  "- Connectors and executors are proven as labelled in the docs; no live vendor, device or tenant is claimed without its real endpoint answering.",
  "- Writes stay approval-gated; detection and guards are triage the operator enforces.",
  "",
  `Full changelog: CHANGELOG.md [${version}] - ${date}.`].join("\n");
 const changelog=[
  `## [${version}] - ${date}`,"","### Added",
  ...(highlights.length?highlights.map(h=>`- ${h}`)
   :prs.map(p=>`- ${p.title}${p.number?` (#${p.number})`:""}`)),
  "","## [Unreleased]",""].join("\n");
 const screenshotPrompt=
  `Capture the Virgo AI Platform ${tag} QA preview: Overview plus the `+
  `newest feature pages, desktop 1440px and mobile 390px, dark and `+
  `light, English and Khmer. Show "${features||"all"} features · 9 `+
  `workflows", test count and 0 critical. Save as docs/qa-preview.png `+
  `(1920x1300) and refresh the README caption to ${tag}.`;
 const posterPrompt=
  `Premium 1080x1350 (4:5) Facebook poster for KSN Group: dark navy, `+
  `cyan/violet AI shield, Angkor Wat silhouette, glass cards. Text: `+
  `"KSN GROUP / NEW RELEASE / VIRGO AI PLATFORM / ${tag} / The `+
  `self-hosted AI platform for IT teams." plus the top three `+
  `highlights, "${features||""} FEATURES · 9 WORKFLOWS", `+
  `github.com/nangmrr752/virgoai-platform and AGPL-3.0 footer. `+
  `Khmer + English caption, no invented discount or live claim.`;
 const rollback=[
  `Keep the previous release tag v${current} published; never move or delete it.`,
  `If ${tag} is broken: mark the GitHub release as pre-release/draft or delete the release (not the tag history), and point the README/download links back to v${current}.`,
  "Redeploy the previous image digest; do not downgrade the database — migrations are forward-only, so restore from the pre-upgrade backup if a migration must be undone.",
  "Announce the rollback on the same channels as the release, naming the affected version and the safe version.",
  "Open a fix PR from main, re-run the QA checklist, and cut a new patch/prerelease version — never re-tag the same version."];
 return {current_version:current,bump,version,tag,
  title:tag,prerelease:version.includes("-"),date,features,
  prs,highlights,notes,changelog,
  checklist:QA_CHECKLIST.map(c=>({...c,done:false})),
  screenshot_prompt:screenshotPrompt,poster_prompt:posterPrompt,
  rollback,dry_run:true,publish:false};}
export function validateReleasePlan(plan){
 const checks=[];
 const add=(key,label,ok,detail)=>checks.push({key,label,ok:!!ok,
  detail:detail||""});
 const v=parseVersion(plan?.version);
 add("version","Version is valid semver",!!v,plan?.version||"");
 add("tag","Tag matches v<version>",plan?.tag===`v${plan?.version}`,
  plan?.tag||"");
 add("bump","Version differs from current",
  plan?.version!==plan?.current_version,
  `${plan?.current_version} -> ${plan?.version}`);
 add("notes","Release notes present with honest limits",
  /Honest limits/.test(plan?.notes||"")&&(plan?.notes||"").length>200);
 add("changelog","Changelog section prepared",
  (plan?.changelog||"").includes(`[${plan?.version}]`));
 add("prs","Merged PRs listed",(plan?.prs||[]).length>0,
  `${many((plan?.prs||[]).length, "PR(s)")}`);
 add("secrets","No secret-shaped text in notes or prompts",
  !SECRET_SHAPED.test([plan?.notes,plan?.changelog,
   plan?.screenshot_prompt,plan?.poster_prompt].join("\n")));
 add("prompts","Screenshot and poster prompts prepared",
  !!(plan?.screenshot_prompt&&plan?.poster_prompt));
 add("rollback","Rollback plan present",(plan?.rollback||[]).length>=3);
 const done=(plan?.checklist||[]).filter(c=>c.done).length;
 add("qa","QA checklist complete",
  done===(plan?.checklist||[]).length&&done>0,
  `${done}/${(plan?.checklist||[]).length}`);
 add("dry-run","Dry run only — Virgo will not tag or publish",
  plan?.dry_run===true&&plan?.publish===false);
 return {checks,ok:checks.every(c=>c.ok),
  passed:checks.filter(c=>c.ok).length,total:checks.length};}
export async function releaseState({rows},user){
 const plans=await rows(
  `select * from release_plans where team=$1 order by id desc limit 20`,
  user.team).catch(()=>[]);
 return {plans:plans.map(p=>({id:Number(p.id),version:p.version,
   bump:p.bump,status:p.status,plan:p.plan,
   validation:validateReleasePlan(p.plan),
   created_at:p.created_at,updated_at:p.updated_at})),
  bumps:RELEASE_BUMPS,default_current:DEFAULT_CURRENT_VERSION,
  checklist:QA_CHECKLIST,admin:user.role==="admin",
  dry_run:true,publish:false};}
export function installReleaseAutomation(app,{one,rows,allow,check,event}){
 const base="/api/operations/release-automation";
 app.get(base,allow("Operations"),async(req,res)=>{
  res.json(await releaseState({rows},req.user));});
 app.post(base,allow("Operations"),async(req,res)=>{
  check(req.user.role==="admin","Administrator required",403);
  if(req.body?.publish||req.body?.tag_now)
   bad("release automation is dry-run only; publishing is a separate owner gate");
  const action=String(req.body?.action||"");
  if(action==="create"){
   const plan=buildReleasePlan(req.body||{});
   const validation=validateReleasePlan(plan);
   await one(`insert into release_plans
    (team,version,bump,status,plan,created_by)
    values($1,$2,$3,'draft',$4,$5) returning id`,
    req.user.team,plan.version,plan.bump,JSON.stringify(plan),
    req.user.id);
   await event?.(req,"Admin",
    `Release plan ${plan.tag} created (dry run, validation ${validation.passed}/${validation.total})`);}
  else if(action==="check"||action==="validate"||action==="delete"){
   const id=Number(req.body?.id);
   const row=await one(
    "select * from release_plans where id=$1 and team=$2",
    id,req.user.team).catch(()=>null);
   check(row,"Release plan not found",404);
   if(action==="delete"){
    await one("delete from release_plans where id=$1 and team=$2 returning id",
     id,req.user.team);
    await event?.(req,"Admin",`Release plan v${row.version} deleted`);}
   else{
    const plan=row.plan;
    if(action==="check"){
     const item=(plan.checklist||[])
      .find(c=>c.key===String(req.body?.key||""));
     check(item,"Unknown checklist item",400);
     item.done=!!req.body?.done;}
    const validation=validateReleasePlan(plan);
    const status=validation.ok?"ready"
     :action==="validate"?"validated":"draft";
    await one(`update release_plans set plan=$1,status=$2,
     updated_at=now() where id=$3 and team=$4 returning id`,
     JSON.stringify(plan),status,id,req.user.team);
    await event?.(req,"Admin",
     `Release plan v${row.version} ${action} (dry run ${validation.passed}/${validation.total})`);}}
  else bad("action must be create, check, validate or delete");
  res.json(await releaseState({rows},req.user));});}
