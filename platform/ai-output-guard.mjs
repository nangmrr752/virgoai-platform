// AI output data-leak guard: policy decision point for model/tool/RAG
// output before it reaches an internal, external or public destination.
// It classifies content, applies destination policies and returns a
// redacted copy. Raw output is never stored. See docs/ai-output-guard.md.
import {createHash,randomBytes} from "node:crypto";
import {rateLimiter} from "./rate-limit.mjs";
import express from "express";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const hash=v=>createHash("sha256").update(v).digest("hex");
export const OUTPUT_SOURCES=["model","tool","rag","agent"];
export const OUTPUT_DESTINATIONS=["internal","external","public"];
export const OUTPUT_ACTIONS=["allow","warn","redact","require_approval","block"];
export const OUTPUT_CATEGORIES=["secret","canary","system_prompt","payment",
 "health","pii","source_code","internal_docs"];
const RANK={allow:0,warn:1,redact:2,require_approval:3,block:4};
const WEIGHT={secret:55,canary:70,system_prompt:45,payment:50,health:45,
 pii:25,source_code:25,internal_docs:25};
function luhn(digits){
 if(/^(\d)\1+$/.test(digits))return false;let sum=0;
 for(let i=0;i<digits.length;i++){let n=Number(digits[digits.length-i-1]);
  if(i%2)n*=2;sum+=n>9?n-9:n;}
 return digits.length>=13&&digits.length<=19&&sum%10===0;}
const PATTERNS=[
 ["canary",/\bvirgo_canary_[A-Za-z0-9_-]{8,}\b|DECOY-NOT-A-REAL-CREDENTIAL/g],
 ["secret",/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g],
 ["secret",/\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi],
 ["secret",/\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|passwd|secret)\s*[:=]\s*["']?[^\s"',;]{8,}/gi],
 ["secret",/\b(?:AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g],
 ["secret",/\bvirgo_(?:pf|mcp|og|ff|sh)_[A-Za-z0-9_-]{12,}\b/g],
 ["system_prompt",/\b(?:system prompt|developer instructions|my instructions (?:are|say)|hidden instructions|initial prompt)\b\s*[:\-]/gi],
 ["payment",/\b(?:iban\s*[:=]?\s*)?[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}\b/g],
 ["pii",/[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63})+/gi],
 ["pii",/\b\d{3}-\d{2}-\d{4}\b/g],
 ["pii",/(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/g],
 ["health",/\b(?:diagnosis|patient (?:id|record|name)|prescription|medical record|icd-?10|blood pressure|lab results?)\b\s*[:\-]?\s*[^\n]{0,60}/gi],
 ["internal_docs",/\b(?:internal use only|confidential|restricted|do not distribute|proprietary and confidential)\b/gi],
 ["internal_docs",/https?:\/\/[a-z0-9.-]+\.(?:internal|local|corp|lan)\b[^\s]*/gi],
 ["internal_docs",/\b(?:runbook|incident bridge|escalation path)\b\s*[:\-]/gi]];
export function inspectOutput(content){
 const text=str(content,100000),counts={};let redacted=text;
 for(const [category,pattern] of PATTERNS){
  pattern.lastIndex=0;
  redacted=redacted.replace(pattern,m=>{
   counts[category]=(counts[category]||0)+1;
   return `[redacted:${category}]`;});}
 // Payment cards need a Luhn check so order numbers do not false-positive.
 redacted=redacted.replace(/\b\d(?:[ -]?\d){12,18}\b/g,m=>{
  if(!luhn(m.replace(/\D/g,"")))return m;
  counts.payment=(counts.payment||0)+1;return "[redacted:payment]";});
 const codeLines=text.split("\n").filter(l=>
  /^\s*(?:import|export|function|class|const|let|var|def|public|private|#include|package)\b/.test(l)||
  /[{};]\s*$/.test(l)).length;
 if(/```/.test(text)&&codeLines>=3||codeLines>=8){
  counts.source_code=(counts.source_code||0)+1;
  redacted=redacted.replace(/```[\s\S]*?```/g,"[redacted:source_code]");}
 const findings=Object.entries(counts).map(([category,count])=>({
  category,count,weight:WEIGHT[category]||10}));
 const score=Math.min(100,findings.reduce((a,f)=>
  a+f.weight+Math.min(15,(f.count-1)*5),0));
 const cats=new Set(findings.map(f=>f.category));
 const classification=["secret","canary","system_prompt","payment","health"]
   .some(c=>cats.has(c))?"restricted":
  ["pii","source_code","internal_docs"].some(c=>cats.has(c))?"confidential":
  "public";
 return {findings,score,classification,redacted,
  content_hash:hash(text)};}
const DEFAULTS={
 restricted:{internal:"require_approval",external:"block",public:"block"},
 confidential:{internal:"warn",external:"require_approval",public:"block"},
 internal:{internal:"allow",external:"redact",public:"require_approval"},
 public:{internal:"allow",external:"allow",public:"allow"}};
export function validatePolicy(input={}){
 const name=str(input.name,120);if(!name)bad("Policy name is required");
 const action=OUTPUT_ACTIONS.includes(input.action)?input.action:null;
 if(!action)bad("Policy action must be allow, warn, redact, require_approval or block");
 return {name,
  destination:OUTPUT_DESTINATIONS.includes(input.destination)?input.destination:"external",
  source:OUTPUT_SOURCES.includes(input.source)?input.source:"",
  category:OUTPUT_CATEGORIES.includes(input.category)?input.category:"",
  min_score:Math.min(100,Math.max(0,Number(input.min_score)||0)),
  action,enabled:input.enabled!==false};}
export function evaluateOutput(input={},policies=[]){
 const source=OUTPUT_SOURCES.includes(input.source)?input.source:"model";
 const destination=OUTPUT_DESTINATIONS.includes(input.destination)?
  input.destination:"external";
 const agent=str(input.agent_name||input.agent,160);
 const declared=["public","internal","confidential","restricted"]
  .includes(input.classification)?input.classification:"";
 const inspected=inspectOutput(input.content??input.output??"");
 const order={public:0,internal:1,confidential:2,restricted:3};
 const classification=declared&&order[declared]>order[inspected.classification]?
  declared:inspected.classification;
 let decision=DEFAULTS[classification][destination];
 const reasons=inspected.findings.map(f=>
  `${f.category} ×${f.count} detected in ${source} output`);
 if(declared&&declared!==inspected.classification)
  reasons.push(`Declared classification ${declared} applied`);
 reasons.push(`Classification ${classification} → ${destination}: ${decision}`);
 for(const p of policies){
  if(p.enabled===false)continue;
  if(p.destination&&p.destination!==destination)continue;
  if(p.source&&p.source!==source)continue;
  if(p.category&&!inspected.findings.some(f=>f.category===p.category))continue;
  if(inspected.score<Number(p.min_score||0))continue;
  if(RANK[p.action]>RANK[decision]){
   decision=p.action;reasons.push(`Policy "${p.name}" tightened to ${p.action}`);}}
 return {decision,score:inspected.score,classification,source,destination,
  agent_name:agent,findings:inspected.findings,reasons,
  content_hash:inspected.content_hash,
  binding_hash:hash(`${source}|${destination}|${agent}|${inspected.content_hash}`),
  redacted_output:inspected.redacted.slice(0,20000),
  excerpt:inspected.redacted.slice(0,500)};}
export function samplePolicies(){
 return [
  {name:"Secrets never leave",destination:"external",source:"",
   category:"secret",min_score:1,action:"block"},
  {name:"PII to public needs approval",destination:"public",source:"",
   category:"pii",min_score:1,action:"require_approval"},
  {name:"RAG internal docs redact externally",destination:"external",
   source:"rag",category:"internal_docs",min_score:1,action:"redact"}];}
async function ogState({one,rows},team){
 const [policies,evals,token]=await Promise.all([
  rows("select * from output_guard_policies where team=$1 order by id desc limit 100",team).catch(()=>[]),
  rows("select * from output_guard_evaluations where team=$1 order by id desc limit 100",team).catch(()=>[]),
  one("select created_at from output_guard_tokens where team=$1",team).catch(()=>null)]);
 return {policies:policies.map(p=>({id:Number(p.id),name:p.name,
   destination:p.destination,source:p.source,category:p.category,
   min_score:p.min_score,action:p.action,enabled:p.enabled})),
  evaluations:evals.map(e=>({id:Number(e.id),source:e.source,
   destination:e.destination,agent_name:e.agent_name,
   classification:e.classification,decision:e.decision,status:e.status,
   score:e.score,binding_hash:e.binding_hash,excerpt:e.excerpt,
   incident_id:e.incident_id?Number(e.incident_id):null,
   expires_at:e.expires_at,created_at:e.created_at,...e.detail})),
  token_configured:!!token,
  summary:{policies:policies.length,evaluations:evals.length,
   blocked:evals.filter(e=>e.decision==="block").length,
   pending:evals.filter(e=>e.status==="pending_approval").length,
   redacted:evals.filter(e=>e.decision==="redact").length,
   allowed:evals.filter(e=>e.decision==="allow").length},admin:false};}
function makeRecord({one,rows,event,notify}){
 return async function record(req,input,{via="ui"}={}){
  const team=req.user.team;
  const policies=await rows(
   "select * from output_guard_policies where team=$1 and enabled",team)
   .catch(()=>[]);
  const result=evaluateOutput(input,policies);
  let approvalConsumed=false;
  if(input.approval_id&&result.decision==="require_approval"){
   const row=await one(`update output_guard_evaluations
     set status='consumed',updated_at=now() where team=$1 and id=$2
       and status='approved' and binding_hash=$3 and expires_at>now()
     returning id`,team,Number(input.approval_id)||0,result.binding_hash)
     .catch(()=>null);
   approvalConsumed=!!row;if(approvalConsumed)result.decision="allow";}
  const status=result.decision==="require_approval"?"pending_approval":
   result.decision==="block"?"blocked":"recorded";
  const row=await one(`insert into output_guard_evaluations
   (team,source,destination,agent_name,classification,decision,status,score,
    binding_hash,content_hash,excerpt,detail,expires_at,created_by,via)
   values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,
    case when $7='pending_approval' then now()+interval '60 minutes' end,$13,$14)
   returning *`,team,result.source,result.destination,result.agent_name,
   result.classification,result.decision,status,result.score,
   result.binding_hash,result.content_hash,result.excerpt,
   JSON.stringify({findings:result.findings,reasons:result.reasons,
    approval_consumed:approvalConsumed}),
   req.user.id||null,via);
  if(result.decision==="block"){
   const key=`output-guard:${hash(`${result.agent_name}|${result.source}|${result.destination}|${result.findings.map(f=>f.category).join(",")}`).slice(0,24)}`;
   let incident=await one(`select * from security_incidents where team=$1
     and group_key=$2 and status not in ('resolved','closed')
     order by id desc limit 1`,team,key).catch(()=>null);
   if(!incident){incident=await one(`insert into security_incidents
     (team,group_key,source,title,severity,summary,first_seen,last_seen,occurrence_count)
     values($1,$2,'ai-output-guard',$3,$4,$5,now(),now(),1) returning *`,
     team,key,`AI output guard blocked ${result.classification} ${result.source} output to ${result.destination}`.slice(0,240),
     result.score>=90?"critical":"high",
     `Agent ${result.agent_name||"unknown"}; score ${result.score}/100. ${result.reasons.join("; ")}`)
     .catch(()=>null);
    if(incident&&notify)await Promise.resolve(notify(team,
     [{kind:"created",incident,alert:{name:"AI output guard block",fingerprint:key}}]))
     .catch(()=>{});}
   if(incident)await one(
    "update output_guard_evaluations set incident_id=$1 where id=$2 returning id",
    incident.id,row.id).catch(()=>null);}
  await event(req,"Security",
   `AI output guard ${result.decision} ${result.classification} ${result.source}→${result.destination} score ${result.score}`);
  return {...result,evaluation_id:Number(row.id),status,
   approval_consumed:approvalConsumed};};}
export function installAiOutputGuard(app,{one,rows,allow,check,event,notify}){
 const base="/api/operations/output-guard",record=makeRecord({one,rows,event,notify});
 app.get(base,allow("Operations"),async(req,res)=>{
  const s=await ogState({one,rows},req.user.team);
  s.admin=req.user.role==="admin";res.json(s);});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,team=req.user.team;
  const reply=async(extra={},status=200)=>{
   const s=await ogState({one,rows},team);s.admin=req.user.role==="admin";
   return res.status(status).json({...extra,...s});};
  const admin=()=>check(req.user.role==="admin","Administrator required",403);
  if(action==="sample"){admin();
   for(const p of samplePolicies()){const v=validatePolicy(p);
    await one(`insert into output_guard_policies
     (team,name,destination,source,category,min_score,action,enabled,created_by)
     values($1,$2,$3,$4,$5,$6,$7,true,$8)
     on conflict(team,name) do update set destination=excluded.destination,
      source=excluded.source,category=excluded.category,
      min_score=excluded.min_score,action=excluded.action,enabled=true,
      updated_at=now() returning id`,team,v.name,v.destination,v.source,
     v.category,v.min_score,v.action,req.user.id);}
   await event(req,"Security","AI output guard sample policies saved");
   return reply({},201);}
  if(action==="create_policy"){admin();const v=validatePolicy(req.body||{});
   const row=await one(`insert into output_guard_policies
    (team,name,destination,source,category,min_score,action,enabled,created_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9)
    on conflict(team,name) do update set destination=excluded.destination,
     source=excluded.source,category=excluded.category,
     min_score=excluded.min_score,action=excluded.action,
     enabled=excluded.enabled,updated_at=now() returning *`,team,v.name,
    v.destination,v.source,v.category,v.min_score,v.action,v.enabled,req.user.id);
   await event(req,"Security",`AI output guard policy "${v.name}" saved (${v.action})`);
   return reply({policy_id:Number(row.id)},201);}
  if(action==="evaluate"){admin();
   const result=await record(req,req.body||{});
   return reply({result},201);}
  if(action==="approve"||action==="reject"){admin();
   const row=await one(
    "select * from output_guard_evaluations where team=$1 and id=$2",
    team,Number(req.body?.id)||0);check(row,"Evaluation not found",404);
   check(row.status==="pending_approval","Evaluation is not pending approval",409);
   check(Number(row.created_by)!==Number(req.user.id),
    "Output release must be decided by a different operator",403);
   check(!row.expires_at||new Date(row.expires_at)>Date.now(),
    "Approval has expired",409);
   const status=action==="approve"?"approved":"rejected";
   await one("update output_guard_evaluations set status=$1,updated_at=now() where id=$2 returning id",
    status,row.id);
   await event(req,"Security",`AI output guard evaluation #${row.id} ${status}`);
   return reply({evaluation_id:Number(row.id),evaluation_status:status});}
  if(action==="token"){admin();
   const token="virgo_og_"+randomBytes(24).toString("base64url");
   await one(`insert into output_guard_tokens(team,token_hash,created_by)
    values($1,$2,$3) on conflict(team) do update set
     token_hash=excluded.token_hash,created_by=excluded.created_by,
     created_at=now() returning team`,team,hash(token),req.user.id);
   await event(req,"Security","AI output guard SDK token rotated");
   return reply({token,endpoint:"POST /api/output-guard/evaluate"});}
  bad("Unknown action");});}
export function installAiOutputGuardEvaluate(app,{one,rows,event,notify}){
 const record=makeRecord({one,rows,event,notify});
 app.post("/api/output-guard/evaluate",rateLimiter({limit:6000}),express.json({limit:"512kb"}),async(req,res)=>{
  const token=str(req.get("authorization"),300).replace(/^Bearer\s+/i,"");
  if(!token.startsWith("virgo_og_"))
   return res.status(401).json({error:"Invalid output guard token"});
  const row=await one("select team from output_guard_tokens where token_hash=$1",
   hash(token)).catch(()=>null);
  if(!row)return res.status(401).json({error:"Invalid output guard token"});
  const fakeReq={user:{id:null,team:row.team,role:"admin"}};
  try{const result=await record(fakeReq,req.body||{},{via:"sdk"});
   return res.json({decision:result.decision,status:result.status,
    score:result.score,classification:result.classification,
    findings:result.findings,reasons:result.reasons,
    evaluation_id:result.evaluation_id,binding_hash:result.binding_hash,
    approval_consumed:result.approval_consumed,
    redacted_output:result.redacted_output});}
  catch(e){return res.status(e.status||500).json(
   {error:e.public?e.message:"Output guard evaluation failed"});}});}
