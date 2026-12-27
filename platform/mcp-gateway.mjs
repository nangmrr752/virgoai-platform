// MCP tool security gateway: registry + policy decision point for MCP
// servers/tools. It never executes a tool. Every proposed call is checked
// against the registered schema, agent identity allowlist/scopes/budget,
// prompt/tool firewall, rate and server budget. Sensitive exact calls need
// a different operator and are consumed once. See docs/mcp-gateway.md.
import {createHash,randomBytes} from "node:crypto";
import {rateLimiter} from "./rate-limit.mjs";
import express from "express";
import {evaluateFirewall,toolRisk,bindingHash} from "./prompt-firewall.mjs";
import {evaluateIdentity,parseScopes} from "./agent-identity.mjs";
import {redactLog} from "./log-anomaly.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const hash=v=>createHash("sha256").update(v).digest("hex");
export const MCP_TRANSPORTS=["streamable_http","sse","stdio","custom"];
export const MCP_TRUST=["trusted","internal","untrusted"];
export const MCP_MODES=["read","write","sensitive"];
const list=v=>[...new Set((Array.isArray(v)?v:str(v,1000).split(/[\n,]/))
 .map(x=>str(x,160)).filter(Boolean))].slice(0,50);
export function validateServer(input={}){
 const name=str(input.name,120).toLowerCase().replace(/[^a-z0-9_.-]/g,"-");
 if(!name)bad("MCP server name is required");
 const endpoint=str(input.endpoint,500);
 if(endpoint){let u;try{u=new URL(endpoint);}catch{bad("Endpoint must be a valid URL");}
  if(u.username||u.password)bad("Credential URLs are refused; store credentials outside the registry");
  if(!["https:","http:"].includes(u.protocol))bad("Endpoint must use http or https");}
 return {name,owner:str(input.owner,160),endpoint,
  transport:MCP_TRANSPORTS.includes(input.transport)?input.transport:"streamable_http",
  trust_level:MCP_TRUST.includes(input.trust_level)?input.trust_level:"internal",
  rate_limit_per_min:Math.min(10000,Math.max(1,Number(input.rate_limit_per_min)||60)),
  budget_daily:Math.min(1000000,Math.max(1,Number(input.budget_daily)||1000))};}
export function schemaRisk(name,mode,schema={}){
 const reasons=[];let score=toolRisk(name).weight;
 if(mode==="write")score+=18;if(mode==="sensitive")score+=34;
 const props=schema&&typeof schema==="object"&&schema.properties&&
  typeof schema.properties==="object"?schema.properties:{};
 const keys=Object.keys(props);
 if(keys.some(k=>/(command|shell|script|code|sql|query_text)/i.test(k)))
  {score+=28;reasons.push("Schema accepts command/code-like input");}
 if(keys.some(k=>/(url|uri|endpoint|webhook|callback)/i.test(k)))
  {score+=16;reasons.push("Schema accepts external URL input");}
 if(keys.some(k=>/(secret|token|password|credential|api[_-]?key)/i.test(k)))
  {score+=24;reasons.push("Schema accepts credential-like input");}
 if(schema.additionalProperties!==false&&keys.length)
  {score+=8;reasons.push("Schema allows additional properties");}
 if(!keys.length){score+=6;reasons.push("No input properties declared");}
 score=Math.min(100,score);
 return {score,level:score>=70?"critical":score>=45?"high":score>=25?"medium":"low",reasons};}
export function validateTool(input={}){
 const name=str(input.name,160);if(!name)bad("MCP tool name is required");
 let schema=input.input_schema??input.schema??{type:"object",properties:{}};
 if(typeof schema==="string"){try{schema=JSON.parse(schema);}catch{bad("Input schema must be valid JSON");}}
 if(!schema||typeof schema!=="object"||Array.isArray(schema))bad("Input schema must be a JSON object");
 if(schema.type&&schema.type!=="object")bad("MCP tool input schema type must be object");
 if(JSON.stringify(schema).length>20000)bad("Input schema is too large (20 KB cap)");
 const mode=MCP_MODES.includes(input.mode)?input.mode:
  toolRisk(name).level==="critical"?"sensitive":"read";
 const risk=schemaRisk(name,mode,schema);
 return {name,description:str(input.description,500),mode,
  input_schema:schema,output_policy:["redact","block_secrets","allow"].includes(input.output_policy)?input.output_policy:"redact",
  allowed_agents:list(input.allowed_agents),data_scopes:parseScopes(input.data_scopes),
  risk_score:risk.score,risk_level:risk.level,risk_reasons:risk.reasons};}
export function validateArgs(schema={},args={}){
 const errors=[];const props=schema.properties||{};
 if(!args||typeof args!=="object"||Array.isArray(args))return ["Arguments must be an object"];
 for(const key of schema.required||[])if(!(key in args))errors.push(`Missing required argument ${key}`);
 if(schema.additionalProperties===false)
  for(const key of Object.keys(args))if(!(key in props))errors.push(`Unexpected argument ${key}`);
 const typeOk=(t,v)=>t==="string"?typeof v==="string":t==="number"||t==="integer"?typeof v==="number"&&Number.isFinite(v):
  t==="boolean"?typeof v==="boolean":t==="array"?Array.isArray(v):t==="object"?!!v&&typeof v==="object"&&!Array.isArray(v):true;
 for(const [key,def] of Object.entries(props))
  if(key in args&&def?.type&&!typeOk(def.type,args[key]))errors.push(`Argument ${key} must be ${def.type}`);
 return errors.slice(0,20);}
const SECRET_KEY=/(secret|token|password|credential|api[_-]?key|authorization|cookie|private)/i;
export function redactOutput(value,policy="redact",depth=0){
 if(policy==="allow")return value;
 if(depth>6)return "[truncated]";
 if(typeof value==="string")return redactLog(value).slice(0,4000);
 if(Array.isArray(value))return value.slice(0,100).map(v=>redactOutput(v,policy,depth+1));
 if(value&&typeof value==="object")return Object.fromEntries(
  Object.entries(value).slice(0,100).map(([k,v])=>[k,
   SECRET_KEY.test(k)?"[redacted]":redactOutput(v,policy,depth+1)]));
 return value;}
export function outputHasSecret(value){
 const text=typeof value==="string"?value:JSON.stringify(value??"");
 return /(bearer\s+[a-z0-9._-]{12,}|api[_-]?key|password|secret|private key|virgo_(pf|mcp|canary)_)/i.test(text);}
const rank={allow:0,warn:1,require_approval:2,block:3};
export function evaluateGateway({server,tool,identity,input={},recent=0}={}){
 const args=input.args??input.tool?.args??{};
 const agent=str(input.agent_name||input.agent||identity?.name,160);
 const scope=str(input.data_scope||input.scope,160);
 const cost=Math.max(1,Math.min(100000,Number(input.cost)||1));
 const reasons=[];let decision="allow";
 const raise=(d,r)=>{if(rank[d]>rank[decision])decision=d;reasons.push(r);};
 if(!server)raise("block","Unknown MCP server");
 else if(server.status!=="active")raise("block",`MCP server is ${server.status}`);
 if(!tool)raise("block","Unknown MCP tool");
 else if(tool.status!=="active")raise("block",`MCP tool is ${tool.status}`);
 const fullTool=server&&tool?`${server.name}.${tool.name}`:str(input.tool_name,160);
 const identityResult=evaluateIdentity(identity,
  {tool_name:fullTool,mode:tool?.mode||input.mode,data_scope:scope,cost,args});
 for(const r of identityResult.reasons)raise(identityResult.decision,r);
 const allowed=list(tool?.allowed_agents||[]);
 if(tool&&allowed.length&&!allowed.some(a=>a==="*"||a.toLowerCase()===agent.toLowerCase()))
  raise("block",`Agent "${agent||"unknown"}" is not allowlisted for this tool`);
 if(tool&&!allowed.length)raise("require_approval","Tool has no agent allowlist — operator must confirm");
 const scopes=parseScopes(tool?.data_scopes||[]);
 if(scope&&scopes.length&&!scopes.some(s=>s==="*"||s.toLowerCase()===scope.toLowerCase()||
   (s.endsWith("*")&&scope.toLowerCase().startsWith(s.slice(0,-1).toLowerCase()))))
  raise("block",`Data scope "${scope}" is outside this tool's scope`);
 const argErrors=tool?validateArgs(tool.input_schema||{},args):[];
 for(const e of argErrors)raise("block",e);
 const firewall=evaluateFirewall({source:"tool_call",
  content:str(input.content,20000),tool:{name:fullTool,args}});
 if(firewall.decision!=="allow")
  raise(firewall.decision,`Prompt/tool firewall: ${firewall.reasons.join("; ")||firewall.decision} (score ${firewall.score})`);
 if(server&&recent>=Number(server.rate_limit_per_min||60))
  raise("block",`Rate limit exceeded (${recent}/${server.rate_limit_per_min} calls in last minute)`);
 if(server&&Number(server.budget_used||0)+cost>Number(server.budget_daily||0))
  raise("block",`Server daily budget exceeded (${server.budget_used}+${cost} > ${server.budget_daily})`);
 if(tool&&(tool.mode==="sensitive"||["high","critical"].includes(tool.risk_level)))
  raise("require_approval","Sensitive/high-risk MCP tool requires exact-call approval");
 if(server?.trust_level==="untrusted"&&tool?.mode!=="read")
  raise("require_approval","Write/sensitive call to untrusted MCP server requires approval");
 if(input.output!==undefined&&tool?.output_policy==="block_secrets"&&outputHasSecret(input.output))
  raise("block","Tool output contains secret-like material and policy blocks it");
 const score=Math.min(100,Math.max(firewall.score,tool?.risk_score||0,
  decision==="block"?80:decision==="require_approval"?60:decision==="warn"?35:10));
 return {decision,score,reasons:[...new Set(reasons)],agent_name:agent,
  tool_name:fullTool,mode:tool?.mode||identityResult.mode,data_scope:scope,cost,
  firewall:{score:firewall.score,decision:firewall.decision,signals:firewall.signals},
  identity_decision:identityResult.decision,arg_errors:argErrors,
  binding_hash:bindingHash(fullTool,{agent,scope,cost,args},firewall.content_hash),
  redacted_output:input.output===undefined?undefined:
   redactOutput(input.output,tool?.output_policy||"redact")};}
export function sampleGateway(){
 return {server:{name:"docs",owner:"Platform Team",endpoint:"https://mcp.internal.example/docs",
   transport:"streamable_http",trust_level:"internal",rate_limit_per_min:60,budget_daily:1000},
  tools:[
   {name:"search_docs",description:"Search internal knowledge",mode:"read",
    input_schema:{type:"object",properties:{query:{type:"string"}},required:["query"],additionalProperties:false},
    allowed_agents:["support-copilot"],data_scopes:["kb/public"],output_policy:"redact"},
   {name:"delete_ticket",description:"Delete a support ticket",mode:"sensitive",
    input_schema:{type:"object",properties:{ticket_id:{type:"string"}},required:["ticket_id"],additionalProperties:false},
    allowed_agents:["support-copilot"],data_scopes:["tickets/support"],output_policy:"block_secrets"}]};}
async function gwState({one,rows},team){
 const [servers,tools,evals,token,identities]=await Promise.all([
  rows("select * from mcp_gateway_servers where team=$1 order by id desc limit 100",team).catch(()=>[]),
  rows("select * from mcp_gateway_tools where team=$1 order by risk_score desc,id desc limit 300",team).catch(()=>[]),
  rows("select * from mcp_gateway_evaluations where team=$1 order by id desc limit 100",team).catch(()=>[]),
  one("select created_at from mcp_gateway_tokens where team=$1",team).catch(()=>null),
  rows("select name,status,risk_level from agent_identities where team=$1 order by name limit 100",team).catch(()=>[])]);
 return {servers:servers.map(s=>({id:Number(s.id),name:s.name,owner:s.owner,
   endpoint:s.endpoint,transport:s.transport,trust_level:s.trust_level,status:s.status,
   rate_limit_per_min:s.rate_limit_per_min,budget_daily:s.budget_daily,budget_used:s.budget_used,
   tools:tools.filter(t=>Number(t.server_id)===Number(s.id)).map(t=>({
    id:Number(t.id),name:t.name,description:t.description,mode:t.mode,
    risk_level:t.risk_level,risk_score:t.risk_score,input_schema:t.input_schema,
    output_policy:t.output_policy,allowed_agents:t.allowed_agents,
    data_scopes:t.data_scopes,status:t.status}))})),
  evaluations:evals.map(e=>({id:Number(e.id),agent_name:e.agent_name,
   tool_name:e.tool_name,mode:e.mode,data_scope:e.data_scope,cost:e.cost,
   decision:e.decision,status:e.status,score:e.score,binding_hash:e.binding_hash,
   incident_id:e.incident_id?Number(e.incident_id):null,expires_at:e.expires_at,
   created_at:e.created_at,...e.detail})),
  identities:identities.map(i=>({name:i.name,status:i.status,risk_level:i.risk_level})),
  token_configured:!!token,
  summary:{servers:servers.length,tools:tools.length,
   active_servers:servers.filter(s=>s.status==="active").length,
   high_risk_tools:tools.filter(t=>["high","critical"].includes(t.risk_level)).length,
   evaluations:evals.length,blocked:evals.filter(e=>e.decision==="block").length,
   pending:evals.filter(e=>e.status==="pending_approval").length,
   allowed:evals.filter(e=>e.decision==="allow").length},admin:false};}
function makeRecord({one,rows,event,notify}){
 return async function record(req,input,{via="ui"}={}){
  const team=req.user.team;
  const server=await one("select * from mcp_gateway_servers where team=$1 and name=$2",
   team,str(input.server,120).toLowerCase()).catch(()=>null);
  const tool=server?await one("select * from mcp_gateway_tools where team=$1 and server_id=$2 and name=$3",
   team,server.id,str(input.tool,160)).catch(()=>null):null;
  const agent=str(input.agent_name||input.agent,160);
  const identity=agent?await one("select * from agent_identities where team=$1 and name=$2",
   team,agent).catch(()=>null):null;
  let recent=0;
  if(server){const r=await one(`select count(*)::int n from mcp_gateway_evaluations
    where team=$1 and server_id=$2 and created_at>now()-interval '1 minute'`,
    team,server.id).catch(()=>null);recent=r?.n||0;}
  if(server&&server.budget_day&&new Date(server.budget_day).toDateString()!==new Date().toDateString()){
   await one("update mcp_gateway_servers set budget_used=0,budget_day=current_date where id=$1 returning id",server.id).catch(()=>null);
   server.budget_used=0;}
  const result=evaluateGateway({server,tool,identity,input,recent});
  let approvalConsumed=false;
  if(input.approval_id&&result.decision==="require_approval"){
   const row=await one(`update mcp_gateway_evaluations set status='consumed',updated_at=now()
     where team=$1 and id=$2 and status='approved' and binding_hash=$3
       and expires_at>now() returning id`,team,Number(input.approval_id)||0,
     result.binding_hash).catch(()=>null);
   approvalConsumed=!!row;if(approvalConsumed)result.decision="allow";}
  const status=result.decision==="require_approval"?"pending_approval":
   result.decision==="block"?"blocked":"recorded";
  const row=await one(`insert into mcp_gateway_evaluations
   (team,server_id,tool_id,identity_id,agent_name,tool_name,mode,data_scope,cost,
    decision,status,score,binding_hash,detail,expires_at,created_by,via)
   values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
    case when $11='pending_approval' then now()+interval '60 minutes' end,$15,$16)
   returning *`,team,server?.id||null,tool?.id||null,identity?.id||null,
   result.agent_name,result.tool_name,result.mode,result.data_scope,result.cost,
   result.decision,status,result.score,result.binding_hash,
   JSON.stringify({reasons:result.reasons,firewall:result.firewall,
    identity_decision:result.identity_decision,arg_errors:result.arg_errors,
    approval_consumed:approvalConsumed,executed:false,
    note:"Gateway decision only; no MCP tool was executed by Virgo."}),
   req.user.id||null,via);
  if(result.decision==="allow"&&server){
   await one("update mcp_gateway_servers set budget_used=budget_used+$1,updated_at=now() where id=$2 returning id",
    result.cost,server.id).catch(()=>null);
   if(identity)await one("update agent_identities set budget_used=budget_used+$1,last_seen_at=now(),updated_at=now() where id=$2 returning id",
    result.cost,identity.id).catch(()=>null);}
  if(result.decision==="block"){
   const key=`mcp-gateway:${hash(`${result.agent_name}|${result.tool_name}|${result.reasons.join(",")}`).slice(0,24)}`;
   let incident=await one(`select * from security_incidents where team=$1 and group_key=$2
     and status not in ('resolved','closed') order by id desc limit 1`,team,key).catch(()=>null);
   if(!incident){incident=await one(`insert into security_incidents
     (team,group_key,source,title,severity,summary,first_seen,last_seen,occurrence_count)
     values($1,$2,'mcp-gateway',$3,$4,$5,now(),now(),1) returning *`,team,key,
     `MCP gateway blocked ${result.tool_name||"tool call"}`.slice(0,240),
     result.score>=90?"critical":"high",
     `Agent ${result.agent_name||"unknown"}; score ${result.score}/100. ${result.reasons.join("; ")}`)
     .catch(()=>null);
    if(incident&&notify)await Promise.resolve(notify(team,
     [{kind:"created",incident,alert:{name:"MCP gateway block",fingerprint:key}}])).catch(()=>{});}
   if(incident)await one("update mcp_gateway_evaluations set incident_id=$1 where id=$2 returning id",
    incident.id,row.id).catch(()=>null);}
  await event(req,"Security",`MCP gateway ${result.decision} ${result.tool_name||"unknown"} agent ${result.agent_name||"unknown"} score ${result.score}`);
  return {...result,evaluation_id:Number(row.id),status,approval_consumed:approvalConsumed};};}
export function installMcpGateway(app,{one,rows,allow,check,event,notify}){
 const base="/api/operations/mcp-gateway",record=makeRecord({one,rows,event,notify});
 app.get(base,allow("Operations"),async(req,res)=>{
  const s=await gwState({one,rows},req.user.team);s.admin=req.user.role==="admin";res.json(s);});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,team=req.user.team;
  const reply=async(extra={},status=200)=>{const s=await gwState({one,rows},team);
   s.admin=req.user.role==="admin";return res.status(status).json({...extra,...s});};
  const admin=()=>check(req.user.role==="admin","Administrator required",403);
  if(action==="sample"){admin();const sample=sampleGateway();
   const sv=validateServer(sample.server);
   const server=await one(`insert into mcp_gateway_servers
    (team,name,owner,endpoint,transport,trust_level,rate_limit_per_min,budget_daily,created_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict(team,name) do update set
     owner=excluded.owner,endpoint=excluded.endpoint,transport=excluded.transport,
     trust_level=excluded.trust_level,status='active',updated_at=now() returning *`,
    team,sv.name,sv.owner,sv.endpoint,sv.transport,sv.trust_level,
    sv.rate_limit_per_min,sv.budget_daily,req.user.id);
   for(const t of sample.tools){const v=validateTool(t);
    await one(`insert into mcp_gateway_tools
     (team,server_id,name,description,mode,risk_level,risk_score,input_schema,
      output_policy,allowed_agents,data_scopes)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     on conflict(server_id,name) do update set description=excluded.description,
      mode=excluded.mode,risk_level=excluded.risk_level,risk_score=excluded.risk_score,
      input_schema=excluded.input_schema,output_policy=excluded.output_policy,
      allowed_agents=excluded.allowed_agents,data_scopes=excluded.data_scopes,
      status='active',updated_at=now() returning id`,team,server.id,v.name,
     v.description,v.mode,v.risk_level,v.risk_score,JSON.stringify(v.input_schema),
     v.output_policy,JSON.stringify(v.allowed_agents),JSON.stringify(v.data_scopes));}
   await one(`insert into agent_identities
     (team,name,owner,purpose,tools,data_scopes,budget_daily,budget_used,
      risk_score,risk_level,sensitive_approval,status,expires_at,created_by)
     values($1,'support-copilot','IT Support Lead','Gateway sample agent',$2,$3,500,0,10,'low',true,'active',now()+interval '30 days',$4)
     on conflict(team,name) do nothing returning id`,team,
     JSON.stringify([{name:"docs.search_docs",mode:"read"},{name:"docs.delete_ticket",mode:"sensitive"}]),
     JSON.stringify(["kb/public","tickets/support"]),req.user.id).catch(()=>null);
   await event(req,"Security","MCP gateway sample server/tools saved");
   return reply({server_id:Number(server.id)},201);}
  if(action==="create_server"){admin();const v=validateServer(req.body||{});
   const row=await one(`insert into mcp_gateway_servers
    (team,name,owner,endpoint,transport,trust_level,rate_limit_per_min,budget_daily,created_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict(team,name) do update set
     owner=excluded.owner,endpoint=excluded.endpoint,transport=excluded.transport,
     trust_level=excluded.trust_level,rate_limit_per_min=excluded.rate_limit_per_min,
     budget_daily=excluded.budget_daily,status='active',updated_at=now() returning *`,
    team,v.name,v.owner,v.endpoint,v.transport,v.trust_level,
    v.rate_limit_per_min,v.budget_daily,req.user.id);
   await event(req,"Security",`MCP server "${v.name}" registered (${v.trust_level})`);
   return reply({server_id:Number(row.id)},201);}
  if(action==="create_tool"){admin();
   const server=await one("select * from mcp_gateway_servers where team=$1 and id=$2",
    team,Number(req.body?.server_id)||0);check(server,"MCP server not found",404);
   const v=validateTool(req.body||{});
   const row=await one(`insert into mcp_gateway_tools
    (team,server_id,name,description,mode,risk_level,risk_score,input_schema,
     output_policy,allowed_agents,data_scopes)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
    on conflict(server_id,name) do update set description=excluded.description,
     mode=excluded.mode,risk_level=excluded.risk_level,risk_score=excluded.risk_score,
     input_schema=excluded.input_schema,output_policy=excluded.output_policy,
     allowed_agents=excluded.allowed_agents,data_scopes=excluded.data_scopes,
     status='active',updated_at=now() returning *`,team,server.id,v.name,
    v.description,v.mode,v.risk_level,v.risk_score,JSON.stringify(v.input_schema),
    v.output_policy,JSON.stringify(v.allowed_agents),JSON.stringify(v.data_scopes));
   await event(req,"Security",`MCP tool "${server.name}.${v.name}" registered risk ${v.risk_level} ${v.risk_score}`);
   return reply({tool_id:Number(row.id)},201);}
  if(action==="evaluate"){admin();
   const result=await record(req,req.body||{});
   return reply({result},201);}
  if(action==="approve"||action==="reject"){admin();
   const row=await one("select * from mcp_gateway_evaluations where team=$1 and id=$2",
    team,Number(req.body?.id)||0);check(row,"Evaluation not found",404);
   check(row.status==="pending_approval","Evaluation is not pending approval",409);
   check(Number(row.created_by)!==Number(req.user.id),
    "Sensitive MCP call must be decided by a different operator",403);
   check(!row.expires_at||new Date(row.expires_at)>Date.now(),"Approval has expired",409);
   const status=action==="approve"?"approved":"rejected";
   await one("update mcp_gateway_evaluations set status=$1,updated_at=now() where id=$2 returning id",
    status,row.id);
   await event(req,"Security",`MCP gateway evaluation #${row.id} ${status}`);
   return reply({evaluation_id:Number(row.id),evaluation_status:status});}
  if(action==="token"){admin();
   const token="virgo_mcp_"+randomBytes(24).toString("base64url");
   await one(`insert into mcp_gateway_tokens(team,token_hash,created_by) values($1,$2,$3)
    on conflict(team) do update set token_hash=excluded.token_hash,
     created_by=excluded.created_by,created_at=now() returning team`,
    team,hash(token),req.user.id);
   await event(req,"Security","MCP gateway SDK token rotated");
   return reply({token,endpoint:"POST /api/mcp-gateway/evaluate"});}
  if(action==="pause_server"||action==="resume_server"||action==="archive_server"){admin();
   const status={pause_server:"paused",resume_server:"active",archive_server:"archived"}[action];
   const row=await one("update mcp_gateway_servers set status=$1,updated_at=now() where team=$2 and id=$3 returning name",
    status,team,Number(req.body?.id)||0);check(row,"MCP server not found",404);
   await event(req,"Security",`MCP server "${row.name}" ${status}`);
   return reply();}
  bad("Unknown action");});}
export function installMcpGatewayEvaluate(app,{one,rows,event,notify}){
 const record=makeRecord({one,rows,event,notify});
 app.post("/api/mcp-gateway/evaluate",rateLimiter({limit:6000}),express.json({limit:"256kb"}),async(req,res)=>{
  const token=str(req.get("authorization"),300).replace(/^Bearer\s+/i,"");
  if(!token.startsWith("virgo_mcp_"))return res.status(401).json({error:"Invalid MCP gateway token"});
  const row=await one("select team from mcp_gateway_tokens where token_hash=$1",hash(token)).catch(()=>null);
  if(!row)return res.status(401).json({error:"Invalid MCP gateway token"});
  const fakeReq={user:{id:null,team:row.team,role:"admin"}};
  try{const result=await record(fakeReq,req.body||{},{via:"sdk"});
   return res.json({decision:result.decision,status:result.status,score:result.score,
    reasons:result.reasons,evaluation_id:result.evaluation_id,
    binding_hash:result.binding_hash,approval_consumed:result.approval_consumed,
    redacted_output:result.redacted_output,executed:false});}
  catch(e){return res.status(e.status||500).json({error:e.public?e.message:"MCP gateway evaluation failed"});}});}
