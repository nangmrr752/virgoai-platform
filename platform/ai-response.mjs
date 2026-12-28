// Autonomous response playbook: graduated, bounded response to AI-attack
// signals. Only low-risk internal actions can auto-run when preapproved;
// sensitive/external actions require a different operator and remain
// approved_not_executed. See docs/ai-response.md.
import { many } from "./text.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
export const RESPONSE_SOURCES=["ai_detection","honeypot","prompt_firewall","log_anomaly","ai_red_team","manual"];
export const RESPONSE_ACTIONS={
 notify:{risk:"low",auto:true,label:"Notify responders"},
 rate_limit:{risk:"low",auto:true,label:"Rate-limit actor"},
 challenge:{risk:"low",auto:true,label:"Challenge actor"},
 block_ip:{risk:"high",auto:false,label:"Block IP"},
 disable_agent_token:{risk:"high",auto:false,label:"Disable agent token"},
 isolate_device:{risk:"critical",auto:false,label:"Isolate device"},
 revoke_sessions:{risk:"high",auto:false,label:"Revoke sessions"},
 waf_rule:{risk:"high",auto:false,label:"Create WAF rule"}};
const list=(v,allowed)=>[...new Set((Array.isArray(v)?v:str(v,500).split(","))
 .map(x=>str(x,60)).filter(x=>allowed.includes(x)))];
export function validatePlaybook(input={}){
 const name=str(input.name,160);if(!name)bad("Playbook name is required");
 const sources=list(input.sources,RESPONSE_SOURCES);
 const actions=list(input.actions,Object.keys(RESPONSE_ACTIONS));
 const auto=list(input.auto_actions,Object.keys(RESPONSE_ACTIONS));
 if(auto.some(a=>!RESPONSE_ACTIONS[a].auto))
  bad("Only notify, rate_limit and challenge may be preapproved for auto-run");
 if(auto.some(a=>!actions.includes(a)))
  bad("Auto actions must also be selected actions");
 return {name,owner:str(input.owner,160),
  min_score:Math.min(100,Math.max(1,Number(input.min_score)||70)),
  sources:sources.length?sources:RESPONSE_SOURCES,
  actions:actions.length?actions:["notify","rate_limit","challenge","block_ip"],
  auto_actions:auto,dry_run:input.dry_run!==false,
  ttl_minutes:Math.min(10080,Math.max(5,Number(input.ttl_minutes)||60))};}
export function planActions(playbook,score){
 if(score<playbook.min_score)return[];
 return (playbook.actions||[]).map(action=>({action,
  risk:RESPONSE_ACTIONS[action]?.risk||"high",
  auto:!!(playbook.auto_actions||[]).includes(action)&&
   !!RESPONSE_ACTIONS[action]?.auto,
  requires_approval:!((playbook.auto_actions||[]).includes(action)&&
   RESPONSE_ACTIONS[action]?.auto)}));}
export function severityFor(score){return score>=90?"critical":
 score>=75?"high":score>=50?"medium":"low";}
async function state({rows},team){
 const [playbooks,runs,actions]=await Promise.all([
  rows("select * from ai_response_playbooks where team=$1 order by id desc limit 50",team).catch(()=>[]),
  rows("select * from ai_response_runs where team=$1 order by id desc limit 100",team).catch(()=>[]),
  rows("select * from ai_response_actions where team=$1 order by id desc limit 300",team).catch(()=>[])]);
 const byRun={};for(const a of actions)(byRun[a.run_id]??=[]).push({
  id:Number(a.id),action:a.action,target:a.target,risk:a.risk,
  status:a.status,detail:a.detail,expires_at:a.expires_at});
 return {catalog:Object.entries(RESPONSE_ACTIONS).map(([id,v])=>({id,...v})),
  sources:RESPONSE_SOURCES,
  playbooks:playbooks.map(p=>({id:Number(p.id),name:p.name,owner:p.owner,
   status:p.status,min_score:p.min_score,sources:p.sources,actions:p.actions,
   auto_actions:p.auto_actions,dry_run:p.dry_run,ttl_minutes:p.ttl_minutes,
   created_by:p.created_by})),
  runs:runs.map(r=>({id:Number(r.id),playbook_id:r.playbook_id?Number(r.playbook_id):null,
   source:r.source,trigger_ref:r.trigger_ref,actor:r.actor,
   agent_name:r.agent_name,score:r.score,severity:r.severity,status:r.status,
   detail:r.detail,requested_by:r.requested_by,decided_by:r.decided_by,
   expires_at:r.expires_at,rollback_at:r.rollback_at,created_at:r.created_at,
   actions:byRun[r.id]||[]})),
  summary:{playbooks:playbooks.length,
   active:playbooks.filter(p=>p.status==="active").length,runs:runs.length,
   pending:runs.filter(r=>r.status==="pending_approval").length,
   executed:actions.filter(a=>a.status==="executed").length,
   approved_not_executed:actions.filter(a=>a.status==="approved_not_executed").length,
   rolled_back:runs.filter(r=>r.status==="rolled_back").length},admin:false};}
async function createRun(deps,playbook,signal,actorId){
 const {one,event,notify}=deps;
 const score=Math.min(100,Math.max(0,Number(signal.score)||0));
 const planned=planActions(playbook,score);
 const dry=playbook.dry_run||signal.dry_run;
 const pending=planned.some(a=>a.requires_approval);
 const status=dry?"dry_run":pending?"pending_approval":"executed";
 const run=await one(`insert into ai_response_runs
  (team,playbook_id,source,trigger_ref,actor,agent_name,score,severity,
   status,detail,requested_by,expires_at)
  values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,
   now()+make_interval(mins=>$12::int)) returning *`,
  playbook.team,playbook.id,signal.source,str(signal.trigger_ref,200),
  str(signal.actor,200),str(signal.agent_name,160),score,severityFor(score),
  status,JSON.stringify({title:str(signal.title,300),
   reason:str(signal.reason,500),dry_run:!!dry,
   note:"External writes are approval-only and unexecuted; only bounded internal low-risk actions can execute."}),
  actorId||null,playbook.ttl_minutes);
 for(const a of planned){
  const aStatus=dry?"dry_run":a.auto?"executed":"pending_approval";
  await one(`insert into ai_response_actions
   (team,run_id,action,target,risk,status,detail,expires_at)
   values($1,$2,$3,$4,$5,$6,$7,now()+make_interval(mins=>$8::int))
   returning id`,playbook.team,run.id,a.action,
   str(signal.actor||signal.agent_name||signal.trigger_ref,200),a.risk,aStatus,
   JSON.stringify({auto:a.auto,requires_approval:a.requires_approval,
    rollback:a.auto?"expires automatically; rollback marks action rolled_back":
     "approval expires; no external change to roll back"}),
   playbook.ttl_minutes);}
 if(!dry&&planned.some(a=>a.action==="notify"&&a.auto)&&notify)
  try{await notify(playbook.team,[{source:"ai-response",
   fingerprint:`ai-response:${run.id}`,severity:severityFor(score),
   title:`AI response triggered: ${str(signal.title,160)||signal.source}`,
   summary:`Score ${score}; ${many(planned.length, "graduated action(s)")}, status ${status}.`}]);}catch{}
 if(event&&actorId)await event({user:{id:actorId,team:playbook.team}},
  "Security",`AI response run #${run.id} ${status} (${signal.source}, score ${score})`).catch(()=>null);
 return run;}
async function scanSignals(rows,team){
 const q=async(sql)=>rows(sql,team).catch(()=>[]);
 const [actors,hits,fw,chains,findings]=await Promise.all([
  q("select id,actor,confidence,severity from ai_defense_actors where team=$1 and status='open' order by confidence desc limit 20"),
  q("select id,actor,severity,tactic from honeypot_hits where team=$1 order by id desc limit 20"),
  q("select id,actor,agent,score,decision from prompt_firewall_evaluations where team=$1 and decision in ('block','require_approval') order by id desc limit 20"),
  q("select id,title,confidence,severity,detail from log_anomaly_chains where team=$1 and status='open' order by confidence desc limit 20"),
  q("select id,probe_id,severity from redteam_findings where team=$1 and status='open' order by id desc limit 20")]);
 const sev={critical:95,high:80,medium:60,low:40};
 return [
  ...actors.map(x=>({source:"ai_detection",trigger_ref:`actor:${x.id}`,actor:x.actor,score:x.confidence,title:"Likely AI attacker actor"})),
  ...hits.map(x=>({source:"honeypot",trigger_ref:`hit:${x.id}`,actor:x.actor,score:sev[x.severity]||60,title:`Honeypot ${x.tactic}`})),
  ...fw.map(x=>({source:"prompt_firewall",trigger_ref:`evaluation:${x.id}`,actor:x.actor,agent_name:x.agent,score:x.score,title:`Prompt firewall ${x.decision}`})),
  ...chains.map(x=>({source:"log_anomaly",trigger_ref:`chain:${x.id}`,actor:x.detail?.actor||"",score:x.confidence,title:x.title})),
  ...findings.map(x=>({source:"ai_red_team",trigger_ref:`finding:${x.id}`,score:sev[x.severity]||60,title:`AI red team gap ${x.probe_id}`}))];}
export function installAiResponse(app,{one,rows,allow,check,event,notify}){
 const base="/api/operations/ai-response",deps={one,rows,event,notify};
 app.get(base,allow("Operations"),async(req,res)=>{
  const s=await state({rows},req.user.team);s.admin=req.user.role==="admin";res.json(s);});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,team=req.user.team;
  const reply=async(extra={},status=200)=>{const s=await state({rows},team);
   s.admin=req.user.role==="admin";return res.status(status).json({...extra,...s});};
  const admin=()=>check(req.user.role==="admin","Administrator required",403);
  const getPlaybook=async()=>{const p=await one(
   "select * from ai_response_playbooks where team=$1 and id=$2",team,Number(req.body?.id)||0);
   check(p,"Playbook not found",404);return p;};
  if(action==="create"||action==="sample"){admin();
   const input=action==="sample"?{name:"ai-attack-response",owner:"SecOps",
    min_score:70,sources:RESPONSE_SOURCES,
    actions:["notify","rate_limit","challenge","block_ip","disable_agent_token","waf_rule"],
    auto_actions:["notify","rate_limit"],dry_run:true,ttl_minutes:60}:req.body||{};
   const v=validatePlaybook(input);
   const row=await one(`insert into ai_response_playbooks
    (team,name,owner,min_score,sources,actions,auto_actions,dry_run,ttl_minutes,created_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    on conflict(team,name) do update set owner=excluded.owner,
     min_score=excluded.min_score,sources=excluded.sources,actions=excluded.actions,
     auto_actions=excluded.auto_actions,dry_run=excluded.dry_run,
     ttl_minutes=excluded.ttl_minutes,status='active',updated_at=now() returning *`,
    team,v.name,v.owner,v.min_score,JSON.stringify(v.sources),
    JSON.stringify(v.actions),JSON.stringify(v.auto_actions),v.dry_run,
    v.ttl_minutes,req.user.id);
   await event(req,"Security",`AI response playbook "${v.name}" saved (dry_run=${v.dry_run})`);
   return reply({playbook_id:Number(row.id)},201);}
  if(action==="simulate"||action==="trigger"){admin();
   const p=await getPlaybook();check(p.status==="active","Playbook is not active",409);
   const source=RESPONSE_SOURCES.includes(req.body?.source)?req.body.source:"manual";
   check((p.sources||[]).includes(source),"Source is not enabled on this playbook",400);
   const run=await createRun(deps,p,{source,
    trigger_ref:req.body?.trigger_ref||"manual",actor:req.body?.actor||"203.0.113.99",
    agent_name:req.body?.agent_name||"",score:req.body?.score??92,
    title:req.body?.title||"Simulated AI-agent attack",
    reason:req.body?.reason||"Operator simulation",dry_run:action==="simulate"},req.user.id);
   return reply({run_id:Number(run.id),run_status:run.status},201);}
  if(action==="scan"){admin();const p=await getPlaybook();
   check(p.status==="active","Playbook is not active",409);
   const signals=(await scanSignals(rows,team))
    .filter(s=>(p.sources||[]).includes(s.source)&&s.score>=p.min_score).slice(0,20);
   const created=[];
   for(const s of signals)created.push(Number((await createRun(deps,p,s,req.user.id)).id));
   return reply({scanned:signals.length,run_ids:created});}
  if(action==="approve"||action==="reject"){admin();
   const run=await one("select * from ai_response_runs where team=$1 and id=$2",
    team,Number(req.body?.id)||0);check(run,"Run not found",404);
   check(run.status==="pending_approval","Run is not pending approval",409);
   check(Number(run.requested_by)!==Number(req.user.id),
    "Sensitive response must be decided by a different operator",403);
   check(!run.expires_at||new Date(run.expires_at)>Date.now(),"Approval has expired",409);
   const status=action==="approve"?"approved_not_executed":"rejected";
   await one("update ai_response_runs set status=$1,decided_by=$2,updated_at=now() where id=$3 returning id",
    status,req.user.id,run.id);
   await one(`update ai_response_actions set status=$1,updated_at=now()
    where run_id=$2 and status='pending_approval' returning id`,status,run.id).catch(()=>null);
   // Internal safe action: disabling a named Virgo agent identity is the
   // only sensitive action executed here, and only after approval.
   if(action==="approve"&&run.agent_name){
    const killed=await one(`update agent_identities set status='killed',updated_at=now()
     where team=$1 and name=$2 returning id`,team,run.agent_name).catch(()=>null);
    if(killed)await one(`update ai_response_actions set status='executed',updated_at=now()
     where run_id=$1 and action='disable_agent_token' returning id`,run.id).catch(()=>null);}
   await event(req,"Security",`AI response run #${run.id} ${status}`);
   return reply({run_id:Number(run.id),run_status:status});}
  if(action==="rollback"){admin();
   const run=await one("select * from ai_response_runs where team=$1 and id=$2",
    team,Number(req.body?.id)||0);check(run,"Run not found",404);
   check(["executed","approved_not_executed","pending_approval"].includes(run.status),
    "Run cannot be rolled back from this status",409);
   await one("update ai_response_runs set status='rolled_back',rollback_at=now(),updated_at=now() where id=$1 returning id",run.id);
   await one("update ai_response_actions set status='rolled_back',updated_at=now() where run_id=$1 and status in ('executed','approved_not_executed','pending_approval') returning id",run.id).catch(()=>null);
   await event(req,"Security",`AI response run #${run.id} rolled back`);
   return reply({run_id:Number(run.id),run_status:"rolled_back"});}
  if(action==="pause"||action==="resume"||action==="archive"){admin();
   const p=await getPlaybook();
   const status={pause:"paused",resume:"active",archive:"archived"}[action];
   await one("update ai_response_playbooks set status=$1,updated_at=now() where id=$2 returning id",status,p.id);
   await event(req,"Security",`AI response playbook "${p.name}" ${status}`);
   return reply();}
  bad("Unknown action");});
 const timer=setInterval(async()=>{
  await rows(`update ai_response_runs set status='expired',updated_at=now()
   where status='pending_approval' and expires_at<now() returning id`).catch(()=>[]);
  await rows(`update ai_response_actions set status='expired',updated_at=now()
   where status in ('pending_approval','executed') and expires_at<now() returning id`).catch(()=>[]);
 },60000);timer.unref?.();
}
