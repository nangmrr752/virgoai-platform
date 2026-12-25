// Agent identity & least privilege: every AI agent gets an identity with
// owner, purpose, allowed tools, data scope, daily budget, expiry and a
// computed risk score. Short-lived tokens (shown once, stored hashed) are
// evaluated before each tool/data action: allow / require_approval /
// block. Sensitive actions need a different operator's exact-call
// approval, consumed once. Kill revokes every token instantly. Virgo
// decides; the calling app enforces. See docs/agent-identity.md.
import {createHash,randomBytes} from "node:crypto";
import express from "express";
import {toolRisk} from "./prompt-firewall.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const hash=v=>createHash("sha256").update(v).digest("hex");
export const AGENT_MODES=["read","write","sensitive"];
const MODE_RANK={read:0,write:1,sensitive:2};
export function parseTools(v){
 const list=Array.isArray(v)?v:String(v||"").split(/[\n,]/);
 const out=[];
 for(const item of list){
  let name="",mode="read";
  if(item&&typeof item==="object"){name=str(item.name,160);
   mode=AGENT_MODES.includes(item.mode)?item.mode:"read";}
  else{const [n,m]=String(item).split(":");name=str(n,160);
   if(AGENT_MODES.includes(str(m,20)))mode=str(m,20);}
  if(name&&!out.some(t=>t.name===name))out.push({name,mode});
  if(out.length>=50)break;
 }
 return out;
}
export function parseScopes(v){
 const list=Array.isArray(v)?v:String(v||"").split(/[\n,]/);
 return [...new Set(list.map(x=>str(x,160)).filter(Boolean))].slice(0,50);
}
const matchPattern=(pattern,value)=>{
 if(!pattern||!value)return false;
 if(pattern==="*")return true;
 if(pattern.endsWith("*"))
  return value.toLowerCase().startsWith(pattern.slice(0,-1).toLowerCase());
 return pattern.toLowerCase()===value.toLowerCase();
};
export function identityRisk(identity={}){
 const tools=parseTools(identity.tools),scopes=parseScopes(identity.data_scopes);
 const reasons=[];let score=0;
 const add=(n,r)=>{score+=n;reasons.push(r);};
 if(!str(identity.owner,160))add(15,"No named owner");
 if(!str(identity.purpose,500))add(8,"No stated purpose");
 if(tools.some(t=>t.name==="*"))add(35,"Wildcard tool access (*)");
 const sensitive=tools.filter(t=>t.mode==="sensitive"||
  toolRisk(t.name).level==="critical");
 if(sensitive.length)add(Math.min(30,sensitive.length*12),
  `${sensitive.length} sensitive/critical tool(s)`);
 const writes=tools.filter(t=>t.mode==="write");
 if(writes.length)add(Math.min(16,writes.length*4),
  `${writes.length} write tool(s)`);
 if(scopes.some(s=>s==="*"||/^(all|prod|production)/i.test(s)))
  add(20,"Broad/production data scope");
 if(!scopes.length)add(6,"No data scope declared");
 const budget=Number(identity.budget_daily)||0;
 if(budget>=10000)add(14,"Very large daily budget");
 else if(budget>=1000)add(7,"Large daily budget");
 if(!identity.expires_at)add(12,"No identity expiry");
 else if(new Date(identity.expires_at)-Date.now()>180*864e5)
  add(6,"Expiry more than 180 days away");
 if(identity.sensitive_approval===false&&sensitive.length)
  add(15,"Sensitive actions without approval");
 score=Math.min(100,score);
 return {score,level:score>=70?"critical":score>=45?"high":
  score>=25?"medium":"low",reasons};
}
function canonical(v){
 if(Array.isArray(v))return v.map(canonical);
 if(v&&typeof v==="object")return Object.fromEntries(
  Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
 return v;
}
export const agentBindingHash=(identityId,tool,mode,scope,args)=>
 createHash("sha256").update(JSON.stringify({identity:Number(identityId)||0,
  tool:str(tool,160),mode,scope:str(scope,160),
  args:canonical(args??{})})).digest("hex");
export function evaluateIdentity(identity,input={},now=new Date()){
 const tool=str(input.tool?.name||input.tool_name||input.tool,160);
 const mode=AGENT_MODES.includes(input.mode)?input.mode:
  toolRisk(tool).level==="critical"?"sensitive":"read";
 const scope=str(input.data_scope||input.scope,160);
 const cost=Math.max(1,Math.min(100000,Number(input.cost)||1));
 const reasons=[];let decision="allow";
 const block=r=>{decision="block";reasons.push(r);};
 const approve=r=>{if(decision!=="block")decision="require_approval";
  reasons.push(r);};
 if(!identity)block("Unknown agent identity");
 else{
  if(identity.status==="killed")block("Identity killed — all tokens revoked");
  else if(identity.status==="paused")block("Identity paused by operator");
  else if(identity.status==="archived")block("Identity archived");
  if(identity.expires_at&&new Date(identity.expires_at)<=now)
   block("Identity expired");
  const tools=parseTools(identity.tools);
  const grant=tools.find(t=>matchPattern(t.name,tool));
  if(!tool)block("Tool name is required");
  else if(!grant)block(`Tool "${tool}" is not in this agent's allowlist`);
  else if(MODE_RANK[mode]>MODE_RANK[grant.mode])
   block(`Tool "${tool}" granted ${grant.mode}, requested ${mode}`);
  const scopes=parseScopes(identity.data_scopes);
  if(scope&&scopes.length&&!scopes.some(s=>matchPattern(s,scope)))
   block(`Data scope "${scope}" is outside this agent's scope`);
  if(scope&&!scopes.length)
   approve("No data scope declared — operator must confirm");
  const used=Number(identity.budget_used)||0,
   daily=Number(identity.budget_daily)||0;
  if(used+cost>daily)
   block(`Daily budget exceeded (${used}+${cost} > ${daily})`);
  else if(daily&&used+cost>daily*0.9)
   reasons.push("Daily budget over 90% used");
  if(decision!=="block"){
   if(mode==="sensitive"||toolRisk(tool).level==="critical")
    approve("Sensitive/critical tool requires exact-call approval");
   else if(mode==="write"&&identity.sensitive_approval!==false&&
     ["high","critical"].includes(identity.risk_level))
    approve("Write action by high-risk agent requires approval");
   else if(mode==="write"&&identity.sensitive_approval!==false&&
     scope&&/(prod|production|customer|payment|secret)/i.test(scope))
    approve("Write to sensitive data scope requires approval");
  }
 }
 return {decision,reasons,tool_name:tool,mode,data_scope:scope,cost,
  binding_hash:identity?agentBindingHash(identity.id,tool,mode,scope,
   input.tool?.args??input.args??{}):null};
}
export function sampleIdentities(){
 const soon=new Date(Date.now()+30*864e5).toISOString();
 return [
  {name:"support-copilot",owner:"IT Support Lead",
   purpose:"Read tickets and knowledge, draft replies for humans",
   tools:"search_docs:read,read_ticket:read,draft_reply:write",
   data_scopes:"tickets/support,kb/public",budget_daily:500,
   sensitive_approval:true,expires_at:soon,anomaly_actor:""},
  {name:"ops-remediator",owner:"Platform Team",
   purpose:"Approval-gated remediation of known incidents",
   tools:"read_metrics:read,restart_service:sensitive,scale_service:write",
   data_scopes:"metrics/prod,services/prod",budget_daily:100,
   sensitive_approval:true,expires_at:soon,anomaly_actor:""},
  {name:"legacy-admin-bot",owner:"",purpose:"",
   tools:"*:sensitive",data_scopes:"*",budget_daily:50000,
   sensitive_approval:false,expires_at:null,anomaly_actor:"203.0.113.99"},
 ];
}
async function aiState({one,rows},team){
 const [identities,tokens,evals,actors]=await Promise.all([
  rows("select * from agent_identities where team=$1 order by risk_score desc,id desc limit 100",team).catch(()=>[]),
  rows(`select id,identity_id,label,expires_at,revoked_at,last_used_at,created_at
        from agent_identity_tokens where team=$1 order by id desc limit 200`,team).catch(()=>[]),
  rows("select * from agent_identity_evaluations where team=$1 order by id desc limit 100",team).catch(()=>[]),
  rows(`select actor,classification,severity,confidence,status,last_seen
        from ai_defense_actors where team=$1 order by confidence desc limit 100`,team).catch(()=>[]),
 ]);
 const actorByName=new Map(actors.map(a=>[String(a.actor).toLowerCase(),a]));
 const now=Date.now();
 return {
  identities:identities.map(i=>{
   const linked=i.anomaly_actor?
    actorByName.get(String(i.anomaly_actor).toLowerCase())||null:null;
   return {id:Number(i.id),name:i.name,owner:i.owner,purpose:i.purpose,
    tools:parseTools(i.tools),data_scopes:parseScopes(i.data_scopes),
    budget_daily:i.budget_daily,budget_used:i.budget_used,
    risk_score:i.risk_score,risk_level:i.risk_level,
    sensitive_approval:i.sensitive_approval,status:i.status,
    anomaly_actor:i.anomaly_actor,anomaly_linked:linked?{
     actor:linked.actor,classification:linked.classification,
     severity:linked.severity,confidence:linked.confidence,
     status:linked.status,last_seen:linked.last_seen}:null,
    expires_at:i.expires_at,last_seen_at:i.last_seen_at,
    expired:!!(i.expires_at&&new Date(i.expires_at).getTime()<=now),
    tokens:tokens.filter(t=>Number(t.identity_id)===Number(i.id)).map(t=>({
     id:Number(t.id),label:t.label,expires_at:t.expires_at,
     revoked_at:t.revoked_at,last_used_at:t.last_used_at,
     active:!t.revoked_at&&new Date(t.expires_at).getTime()>now}))};
  }),
  evaluations:evals.map(e=>({id:Number(e.id),
   identity_id:e.identity_id?Number(e.identity_id):null,
   decision:e.decision,status:e.status,tool_name:e.tool_name,mode:e.mode,
   data_scope:e.data_scope,cost:e.cost,binding_hash:e.binding_hash,
   incident_id:e.incident_id?Number(e.incident_id):null,
   expires_at:e.expires_at,created_at:e.created_at,...e.detail})),
  summary:{identities:identities.length,
   active:identities.filter(i=>i.status==="active").length,
   killed:identities.filter(i=>i.status==="killed").length,
   high_risk:identities.filter(i=>["high","critical"].includes(i.risk_level)).length,
   active_tokens:tokens.filter(t=>!t.revoked_at&&
    new Date(t.expires_at).getTime()>now).length,
   evaluations:evals.length,
   blocked:evals.filter(e=>e.decision==="block").length,
   pending:evals.filter(e=>e.status==="pending_approval").length,
   anomaly_linked:identities.filter(i=>i.anomaly_actor&&
    actorByName.has(String(i.anomaly_actor).toLowerCase())).length},
  admin:false};
}
function makeRecord({one,rows,event,notify}){
 return async function record(req,identity,input,{via="ui"}={}){
  const team=req.user.team;
  // Daily budget window rolls over on first evaluation of a new day.
  if(identity&&identity.budget_day&&
     new Date(identity.budget_day).toDateString()!==new Date().toDateString()){
   const fresh=await one(`update agent_identities
     set budget_used=0,budget_day=current_date,updated_at=now()
     where id=$1 and budget_day<>current_date returning *`,identity.id)
     .catch(()=>null);
   if(fresh)identity=fresh;
  }
  const result=evaluateIdentity(identity,input);
  let approved=false;
  if(input.approval_id&&result.binding_hash&&
     result.decision==="require_approval"){
   const row=await one(`update agent_identity_evaluations
     set status='consumed',updated_at=now()
     where team=$1 and id=$2 and status='approved'
       and binding_hash=$3 and expires_at>now() returning id`,
     team,Number(input.approval_id)||0,result.binding_hash).catch(()=>null);
   approved=!!row;
   if(approved)result.decision="allow";
  }
  result.approval_consumed=approved;
  if(result.decision==="allow"&&identity){
   const spent=await one(`update agent_identities
     set budget_used=budget_used+$1,last_seen_at=now(),updated_at=now()
     where id=$2 and status='active'
       and budget_used+$1<=budget_daily returning budget_used`,
     result.cost,identity.id).catch(()=>null);
   if(!spent){result.decision="block";
    result.reasons.push("Daily budget exceeded (concurrent spend)");}
   else result.budget_used=spent.budget_used;
  }
  const status=result.decision==="require_approval"?"pending_approval":
   result.decision==="block"?"blocked":"recorded";
  const row=await one(`insert into agent_identity_evaluations
    (team,identity_id,decision,status,tool_name,mode,data_scope,cost,
     binding_hash,detail,expires_at,created_by,via)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
     case when $4='pending_approval' then now()+interval '60 minutes' end,
     $11,$12) returning *`,team,identity?.id||null,result.decision,status,
    result.tool_name,result.mode,result.data_scope,result.cost,
    result.binding_hash,JSON.stringify({reasons:result.reasons,
     agent:identity?.name||str(input.agent,160),
     approval_consumed:approved,budget_used:result.budget_used??null}),
    req.user.id||null,via);
  if(result.decision==="block"&&identity){
   const key=`agent-identity:${identity.id}:${hash(
    result.reasons.join("|")).slice(0,16)}`;
   let incident=await one(`select * from security_incidents
     where team=$1 and group_key=$2 and status not in ('resolved','closed')
     order by id desc limit 1`,team,key).catch(()=>null);
   if(!incident){
    incident=await one(`insert into security_incidents
      (team,group_key,source,title,severity,summary,first_seen,last_seen,occurrence_count)
      values($1,$2,'agent-identity',$3,$4,$5,now(),now(),1) returning *`,
      team,key,`Agent identity blocked ${identity.name}`.slice(0,240),
      ["high","critical"].includes(identity.risk_level)?"high":"medium",
      `Tool ${result.tool_name} (${result.mode}) scope ${result.data_scope||"-"}. `+
      result.reasons.join("; ")).catch(()=>null);
    if(incident&&notify)await Promise.resolve(notify(team,
     [{kind:"created",incident,
       alert:{name:"Agent identity block",fingerprint:key}}])).catch(()=>{});
   }
   if(incident)await one(`update agent_identity_evaluations
     set incident_id=$1 where id=$2 returning id`,incident.id,row.id)
     .catch(()=>null);
  }
  await event(req,"Security",
   `Agent identity ${result.decision} ${identity?.name||"unknown"} `+
   `${result.tool_name} (${result.mode})`);
  return {...result,evaluation_id:Number(row.id),status,
   agent:identity?.name||null};
 };
}
async function upsertIdentity({one,event},req,input){
 const team=req.user.team,name=str(input.name,160);
 if(!name)bad("Agent name is required");
 const tools=parseTools(input.tools),scopes=parseScopes(input.data_scopes);
 if(!tools.length)bad("At least one allowed tool is required (least privilege)");
 const expires=input.expires_at?new Date(input.expires_at):null;
 if(expires&&Number.isNaN(expires.getTime()))bad("Invalid expiry date");
 const draft={owner:str(input.owner,160),purpose:str(input.purpose,500),
  tools,data_scopes:scopes,
  budget_daily:Math.max(1,Math.min(1000000,Number(input.budget_daily)||100)),
  sensitive_approval:input.sensitive_approval!==false,
  expires_at:expires?expires.toISOString():null};
 const risk=identityRisk(draft);
 const row=await one(`insert into agent_identities
   (team,name,owner,purpose,tools,data_scopes,budget_daily,risk_score,
    risk_level,sensitive_approval,anomaly_actor,expires_at,created_by)
   values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
   on conflict(team,name) do update set owner=excluded.owner,
     purpose=excluded.purpose,tools=excluded.tools,
     data_scopes=excluded.data_scopes,budget_daily=excluded.budget_daily,
     risk_score=excluded.risk_score,risk_level=excluded.risk_level,
     sensitive_approval=excluded.sensitive_approval,
     anomaly_actor=excluded.anomaly_actor,expires_at=excluded.expires_at,
     status=case when agent_identities.status='killed'
       then 'killed' else 'active' end,updated_at=now()
   returning *`,team,name,draft.owner,draft.purpose,JSON.stringify(tools),
   JSON.stringify(scopes),draft.budget_daily,risk.score,risk.level,
   draft.sensitive_approval,str(input.anomaly_actor,160),
   draft.expires_at,req.user.id);
 await event(req,"Security",
  `Agent identity "${name}" registered (risk ${risk.level} ${risk.score}/100)`);
 return {...row,risk_reasons:risk.reasons};
}
export function installAgentIdentity(app,{one,rows,allow,check,event,notify}){
 const base="/api/operations/agent-identity";
 const record=makeRecord({one,rows,event,notify});
 app.get(base,allow("Operations"),async(req,res)=>{
  const s=await aiState({one,rows},req.user.team);
  s.admin=req.user.role==="admin";res.json(s);});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,team=req.user.team;
  const reply=async(extra={},status=200)=>{
   const s=await aiState({one,rows},team);s.admin=req.user.role==="admin";
   return res.status(status).json({...extra,...s});};
  const admin=()=>check(req.user.role==="admin","Administrator required",403);
  if(action==="create"){admin();
   const row=await upsertIdentity({one,event},req,req.body||{});
   return reply({identity_id:Number(row.id),
    risk_reasons:row.risk_reasons},201);}
  if(action==="sample"){admin();const ids=[];
   for(const s of sampleIdentities()){
    const row=await upsertIdentity({one,event},req,s);
    ids.push(Number(row.id));}
   return reply({identity_ids:ids},201);}
  if(action==="token"){admin();
   const identity=await one(
    "select * from agent_identities where team=$1 and id=$2",
    team,Number(req.body?.id)||0);
   check(identity,"Identity not found",404);
   check(identity.status==="active","Identity is not active",409);
   const ttl=Math.max(5,Math.min(1440,Number(req.body?.ttl_minutes)||60));
   let expires=new Date(Date.now()+ttl*60000);
   if(identity.expires_at&&new Date(identity.expires_at)<expires)
    expires=new Date(identity.expires_at);
   check(expires>new Date(),"Identity already expired",409);
   if(req.body?.rotate)await one(`update agent_identity_tokens
     set revoked_at=now() where identity_id=$1 and revoked_at is null
     returning id`,identity.id).catch(()=>null);
   const token="virgo_ag_"+randomBytes(32).toString("hex");
   await one(`insert into agent_identity_tokens
     (team,identity_id,token_hash,label,expires_at,created_by)
     values($1,$2,$3,$4,$5,$6) returning id`,team,identity.id,hash(token),
     str(req.body?.label,120)||"agent token",expires.toISOString(),
     req.user.id);
   await event(req,"Security",
    `Agent token issued for ${identity.name} (ttl ${ttl}m`+
    `${req.body?.rotate?", rotated":""})`);
   return reply({token,token_expires_at:expires.toISOString()});}
  if(action==="revoke_token"){admin();
   const row=await one(`update agent_identity_tokens set revoked_at=now()
     where team=$1 and id=$2 and revoked_at is null returning id`,
     team,Number(req.body?.id)||0);
   check(row,"Active token not found",404);
   await event(req,"Security","Agent token revoked");
   return reply();}
  if(action==="pause"||action==="resume"||action==="kill"||
     action==="archive"){admin();
   const status={pause:"paused",resume:"active",kill:"killed",
    archive:"archived"}[action];
   const row=await one(`update agent_identities
     set status=$1,updated_at=now() where team=$2 and id=$3 returning *`,
     status,team,Number(req.body?.id)||0);
   check(row,"Identity not found",404);
   if(action==="kill"||action==="archive")
    await one(`update agent_identity_tokens set revoked_at=now()
      where identity_id=$1 and revoked_at is null returning id`,row.id)
      .catch(()=>null);
   await event(req,"Security",
    `Agent identity ${row.name} ${status}`+
    (action==="kill"?" — all tokens revoked":""));
   return reply();}
  if(action==="budget_reset"){admin();
   const row=await one(`update agent_identities
     set budget_used=0,budget_day=current_date,updated_at=now()
     where team=$1 and id=$2 returning *`,team,Number(req.body?.id)||0);
   check(row,"Identity not found",404);
   await event(req,"Security",`Agent budget reset for ${row.name}`);
   return reply();}
  if(action==="evaluate"){
   const identity=await one(
    "select * from agent_identities where team=$1 and id=$2",
    team,Number(req.body?.id)||0);
   check(identity,"Identity not found",404);
   return reply({result:await record(req,identity,req.body||{})},201);}
  if(action==="approve"||action==="reject"){
   const row=await one(
    "select * from agent_identity_evaluations where team=$1 and id=$2",
    team,Number(req.body?.id)||0);
   check(row,"Evaluation not found",404);
   check(row.status==="pending_approval","Not pending approval",409);
   check(row.created_by!==req.user.id,
    "A different operator must decide this exact call",403);
   const status=action==="approve"?"approved":"rejected";
   await one(`update agent_identity_evaluations set status=$1,
     decided_by=$2,updated_at=now() where id=$3 returning id`,
     status,req.user.id,row.id);
   await event(req,"Security",
    `Agent exact call ${status} (evaluation ${row.id})`);
   return reply();}
  bad("Invalid action");
 });
 return {record};
}
// SDK evaluate: the agent's own short-lived token identifies it.
// Registered before session auth in api.mjs.
export function installAgentIdentityEvaluate(app,{one,rows,event,notify}){
 const record=makeRecord({one,rows,event,notify});
 let windowStart=Date.now(),count=0;
 app.post("/api/agent-identity/evaluate",
  express.json({limit:"256kb"}),async(req,res)=>{
   const now=Date.now();
   if(now-windowStart>60000){windowStart=now;count=0;}
   if(++count>6000)return res.status(429)
    .json({error:"Agent identity evaluate cap — cache decisions briefly"});
   const m=/^Bearer (virgo_ag_[0-9a-f]{64})$/
    .exec(req.get("authorization")||"");
   if(!m)return res.status(401)
    .json({error:"Bearer virgo_ag_ token required"});
   const token=await one(`select * from agent_identity_tokens
     where token_hash=$1 and revoked_at is null and expires_at>now()`,
     hash(m[1])).catch(()=>null);
   if(!token)return res.status(401)
    .json({error:"Invalid, revoked or expired agent token"});
   const identity=await one(
    "select * from agent_identities where id=$1",token.identity_id)
    .catch(()=>null);
   if(!identity)return res.status(401).json({error:"Unknown identity"});
   await one(`update agent_identity_tokens set last_used_at=now()
     where id=$1 returning id`,token.id).catch(()=>null);
   const fakeReq={user:{id:null,team:identity.team},body:req.body||{}};
   const result=await record(fakeReq,identity,req.body||{},{via:"api"});
   res.json({decision:result.decision,reasons:result.reasons,
    agent:result.agent,tool_name:result.tool_name,mode:result.mode,
    evaluation_id:result.evaluation_id,binding_hash:result.binding_hash,
    approval_consumed:!!result.approval_consumed,
    budget_used:result.budget_used??identity.budget_used,
    budget_daily:identity.budget_daily});
  });
}
