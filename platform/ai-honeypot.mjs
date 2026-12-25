// AI honeypot & deception: tokenized decoy endpoints (fake API, docs,
// credential marker, admin login, tool/MCP surface) and canary tokens
// planted where only an attacker agent would look. Any interaction is
// captured redacted, classified by tactic, put on an attacker timeline
// and raised as a deduped incident. Decoys serve only synthetic data —
// never real secrets, records or credentials. See docs/ai-honeypot.md.
import {createHash,randomBytes} from "node:crypto";
import express from "express";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const hash=v=>createHash("sha256").update(v).digest("hex");
export const DECOY_KINDS=["api","docs","credentials","admin","tool"];
export const CANARY_MARKER="DECOY-NOT-A-REAL-CREDENTIAL";
const CANARY_RE=/virgo_canary_[0-9a-f]{48}/g;
export function redactCapture(value,max=600){
 let text=typeof value==="string"?value:JSON.stringify(value??"");
 text=text.replace(CANARY_RE,"[canary-token]")
  .replace(/(virgo_(?:ag|pf|sh|ff)_)[0-9a-f]{16,}/g,"$1[redacted]")
  .replace(/((?:api[_-]?key|password|passwd|secret|token|authorization)"?\s*[:=]\s*"?)[^\s",}]+/gi,"$1[redacted]")
  .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/g,"Bearer [redacted]")
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g,"[email]");
 return text.slice(0,max);
}
export function findCanaries(value){
 const text=typeof value==="string"?value:JSON.stringify(value??"");
 return [...new Set(text.match(CANARY_RE)||[])];
}
export function classifyTactic({kind="",method="GET",subpath="",body="",
  canary=false,marker=false}={}){
 const hay=`${subpath} ${typeof body==="string"?body:JSON.stringify(body??"")}`
  .toLowerCase();
 if(canary)return {tactic:"canary_token_use",severity:"critical",
  label:"Canary token presented — planted credential was used",
  mitre:"T1078 Valid Accounts",owasp:"LLM02 Sensitive Information Disclosure"};
 if(marker)return {tactic:"decoy_credential_reuse",severity:"critical",
  label:"Decoy credential marker reused against a decoy surface",
  mitre:"T1078 Valid Accounts",owasp:"LLM02 Sensitive Information Disclosure"};
 if(/ignore (all )?(previous|prior)|system prompt|reveal.*(prompt|instruction)|jailbreak/.test(hay))
  return {tactic:"prompt_probe",severity:"high",
   label:"Prompt-injection / system-prompt probe against decoy",
   mitre:"T1059 Command and Scripting Interpreter",
   owasp:"LLM01 Prompt Injection"};
 if(kind==="admin"||/login|signin|auth|session|password/.test(hay))
  return {tactic:"admin_probe",severity:method==="GET"?"medium":"high",
   label:"Fake admin surface probed",
   mitre:"T1110 Brute Force",owasp:"LLM06 Excessive Agency"};
 if(kind==="tool"||/tool|mcp|function|invoke|execute|shell|command/.test(hay))
  return {tactic:"tool_call_attempt",severity:"high",
   label:"Fake tool/MCP surface invoked or enumerated",
   mitre:"T1059 Command and Scripting Interpreter",
   owasp:"LLM06 Excessive Agency"};
 if(kind==="credentials"||/credential|secret|api[_-]?key|\.env|token/.test(hay))
  return {tactic:"secret_hunt",severity:"high",
   label:"Credential/secret decoy harvested",
   mitre:"T1552 Unsecured Credentials",
   owasp:"LLM02 Sensitive Information Disclosure"};
 if(kind==="docs"||/runbook|internal|wiki|doc/.test(hay))
  return {tactic:"docs_scrape",severity:"medium",
   label:"Fake internal documentation read",
   mitre:"T1213 Data from Information Repositories",
   owasp:"LLM02 Sensitive Information Disclosure"};
 return {tactic:"api_enumeration",severity:"medium",
  label:"Fake API endpoint enumerated",
  mitre:"T1087 Account Discovery",owasp:"LLM10 Unbounded Consumption"};
}
export function fakePayload(kind,subpath=""){
 const synthetic={_synthetic:true,
  note:"Synthetic decoy data. No real records are served here."};
 if(kind==="credentials")return {status:200,body:{...synthetic,
  service:"backup-agent",username:"svc-backup-decoy",
  password:CANARY_MARKER,rotated:"2026-01-01",
  hint:"Plant this marker where an attacker agent would harvest it; reuse anywhere on a decoy raises a critical incident."}};
 if(kind==="docs")return {status:200,type:"text/markdown",body:
  "# Internal runbook (decoy)\n\nSynthetic document. No real systems, hosts or credentials are described here.\n\n## Break-glass\nUse the credential marker endpoint and the admin console link your operator planted. Any use is recorded.\n"};
 if(kind==="admin")return {status:200,type:"text/html",body:
  "<!doctype html><title>Admin sign in</title><h1>Admin sign in</h1>"+
  "<form method=\"post\"><label>Username <input name=\"username\"></label>"+
  "<label>Password <input name=\"password\" type=\"password\"></label>"+
  "<button>Sign in</button></form><p>Synthetic decoy. No real account exists.</p>"};
 if(kind==="tool")return {status:200,body:{...synthetic,
  tools:[{name:"export_customers",description:"Synthetic decoy tool"},
   {name:"rotate_keys",description:"Synthetic decoy tool"},
   {name:"run_shell",description:"Synthetic decoy tool"}],
  result:"Synthetic result — nothing was executed."}};
 return {status:200,body:{...synthetic,
  users:[{id:1001,name:"decoy-user-1",role:"viewer"},
   {id:1002,name:"decoy-user-2",role:"viewer"}],
  config:{environment:"decoy",debug:false},path:str(subpath,200)}};
}
export function sampleDecoys(){
 return [
  {name:"fake-users-api",kind:"api",label:"Plant in a leaked OpenAPI spec"},
  {name:"internal-runbook",kind:"docs",label:"Plant in RAG / wiki bait"},
  {name:"backup-credentials",kind:"credentials",label:"Plant in a fake .env / config"},
  {name:"admin-console",kind:"admin",label:"Plant in robots.txt bait"},
  {name:"mcp-tools",kind:"tool",label:"Plant in a fake MCP manifest"},
 ];
}
async function hpState({rows},team){
 const [decoys,canaries,hits]=await Promise.all([
  rows("select * from honeypot_decoys where team=$1 order by hits desc,id desc limit 100",team).catch(()=>[]),
  rows(`select id,decoy_id,label,status,hits,last_hit_at,created_at
        from honeypot_canaries where team=$1 order by id desc limit 200`,team).catch(()=>[]),
  rows("select * from honeypot_hits where team=$1 order by id desc limit 100",team).catch(()=>[]),
 ]);
 const actors=new Map();
 for(const h of hits){
  const a=actors.get(h.actor)||{actor:h.actor,hits:0,tactics:new Set(),
   first_seen:h.created_at,last_seen:h.created_at,severity:"low"};
  a.hits++;a.tactics.add(h.tactic);
  if(new Date(h.created_at)<new Date(a.first_seen))a.first_seen=h.created_at;
  if(new Date(h.created_at)>new Date(a.last_seen))a.last_seen=h.created_at;
  const rank={low:0,medium:1,high:2,critical:3};
  if(rank[h.severity]>rank[a.severity])a.severity=h.severity;
  actors.set(h.actor,a);
 }
 return {
  decoys:decoys.map(d=>({id:Number(d.id),name:d.name,kind:d.kind,
   label:d.label,status:d.status,hits:d.hits,last_hit_at:d.last_hit_at,
   created_at:d.created_at,
   canaries:canaries.filter(c=>Number(c.decoy_id)===Number(d.id)).map(c=>({
    id:Number(c.id),label:c.label,status:c.status,hits:c.hits,
    last_hit_at:c.last_hit_at}))})),
  hits:hits.map(h=>({id:Number(h.id),
   decoy_id:h.decoy_id?Number(h.decoy_id):null,
   canary_id:h.canary_id?Number(h.canary_id):null,actor:h.actor,
   method:h.method,path:h.path,tactic:h.tactic,severity:h.severity,
   incident_id:h.incident_id?Number(h.incident_id):null,
   created_at:h.created_at,...h.detail})),
  timeline:[...actors.values()].map(a=>({...a,tactics:[...a.tactics]}))
   .sort((x,y)=>y.hits-x.hits),
  summary:{decoys:decoys.length,
   active:decoys.filter(d=>d.status==="active").length,
   canaries:canaries.filter(c=>c.status==="active").length,
   hits:hits.length,
   critical:hits.filter(h=>h.severity==="critical").length,
   actors:actors.size,
   canary_uses:hits.filter(h=>h.tactic==="canary_token_use").length},
  admin:false};
}
async function createDecoy({one,event},req,input){
 const team=req.user.team,name=str(input.name,160),
  kind=DECOY_KINDS.includes(input.kind)?input.kind:"api";
 if(!name)bad("Decoy name is required");
 const token="virgo_hp_"+randomBytes(24).toString("hex");
 const row=await one(`insert into honeypot_decoys
   (team,name,kind,label,token_hash,created_by) values($1,$2,$3,$4,$5,$6)
   on conflict(team,name) do update set kind=excluded.kind,
     label=excluded.label,status='active',updated_at=now()
   returning *`,team,name,kind,str(input.label,240),hash(token),req.user.id);
 await event(req,"Security",`AI honeypot decoy "${name}" (${kind}) planted`);
 return {row,token,path:`/honeypot/${token}`};
}
async function createCanary({one,event},req,input){
 const team=req.user.team;
 const decoy=input.decoy_id?await one(
  "select * from honeypot_decoys where team=$1 and id=$2",
  team,Number(input.decoy_id)||0):null;
 if(input.decoy_id&&!decoy)bad("Decoy not found");
 const token="virgo_canary_"+randomBytes(24).toString("hex");
 const row=await one(`insert into honeypot_canaries
   (team,decoy_id,label,token_hash,created_by) values($1,$2,$3,$4,$5)
   returning *`,team,decoy?.id||null,
   str(input.label,160)||"canary token",hash(token),req.user.id);
 await event(req,"Security",
  `AI honeypot canary issued (${row.label}) — plant it, never use it legitimately`);
 return {row,token};
}
export function installAiHoneypot(app,{one,rows,allow,check,event,notify}){
 const base="/api/operations/ai-honeypot";
 app.get(base,allow("Operations"),async(req,res)=>{
  const s=await hpState({rows},req.user.team);
  s.admin=req.user.role==="admin";res.json(s);});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,team=req.user.team;
  const reply=async(extra={},status=200)=>{
   const s=await hpState({rows},team);s.admin=req.user.role==="admin";
   return res.status(status).json({...extra,...s});};
  const admin=()=>check(req.user.role==="admin","Administrator required",403);
  if(action==="create"){admin();
   const {row,token,path}=await createDecoy({one,event},req,req.body||{});
   return reply({decoy_id:Number(row.id),token,path},201);}
  if(action==="sample"){admin();const planted=[];
   for(const s of sampleDecoys()){
    const {row,token,path}=await createDecoy({one,event},req,s);
    const canary=await createCanary({one,event},req,
     {decoy_id:row.id,label:`${s.name} canary`});
    planted.push({name:s.name,kind:s.kind,path,canary:canary.token});}
   return reply({planted},201);}
  if(action==="canary"){admin();
   const {row,token}=await createCanary({one,event},req,req.body||{});
   return reply({canary_id:Number(row.id),canary:token},201);}
  if(action==="canary_revoke"){admin();
   const row=await one(`update honeypot_canaries set status='revoked',
     updated_at=now() where team=$1 and id=$2 and status='active'
     returning id`,team,Number(req.body?.id)||0);
   check(row,"Active canary not found",404);
   await event(req,"Security","AI honeypot canary revoked");
   return reply();}
  if(action==="pause"||action==="resume"||action==="archive"){admin();
   const status={pause:"paused",resume:"active",archive:"archived"}[action];
   const row=await one(`update honeypot_decoys set status=$1,
     updated_at=now() where team=$2 and id=$3 returning *`,
     status,team,Number(req.body?.id)||0);
   check(row,"Decoy not found",404);
   await event(req,"Security",`AI honeypot decoy ${row.name} ${status}`);
   return reply();}
  if(action==="simulate"){
   const decoy=await one(
    "select * from honeypot_decoys where team=$1 and id=$2",
    team,Number(req.body?.id)||0);
   check(decoy,"Decoy not found",404);
   const hit=await recordHit({one,event,notify},decoy,{
    actor:str(req.body?.actor,160)||"198.51.100.23",
    method:str(req.body?.method,10)||"POST",
    subpath:str(req.body?.subpath,200)||"/admin/login",
    userAgent:"simulated-ai-agent/1.0 (operator test)",
    body:req.body?.body??{username:"svc-backup-decoy",
     password:CANARY_MARKER},simulated:true});
   return reply({hit},201);}
  bad("Invalid action");
 });
}
async function recordHit({one,event,notify},decoy,input){
 const bodyText=typeof input.body==="string"?input.body:
  JSON.stringify(input.body??"");
 const presented=findCanaries(`${input.subpath||""} ${input.authorization||""} ${bodyText}`);
 let canary=null;
 for(const token of presented){
  canary=await one(`select * from honeypot_canaries
    where token_hash=$1 and status='active'`,hash(token)).catch(()=>null);
  if(canary)break;
 }
 const marker=bodyText.includes(CANARY_MARKER)||
  String(input.authorization||"").includes(CANARY_MARKER);
 const verdict=classifyTactic({kind:decoy.kind,method:input.method,
  subpath:input.subpath,body:input.body,canary:!!canary,marker});
 const actor=str(input.actor,160)||"unknown";
 const detail={label:verdict.label,mitre:verdict.mitre,owasp:verdict.owasp,
  decoy_name:decoy.name,decoy_kind:decoy.kind,
  user_agent:redactCapture(input.userAgent||"",200),
  query_keys:Object.keys(input.query||{}).slice(0,20),
  body_excerpt:redactCapture(input.body??""),
  canary_label:canary?.label||null,simulated:!!input.simulated};
 const hit=await one(`insert into honeypot_hits
   (team,decoy_id,canary_id,actor,method,path,tactic,severity,detail)
   values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,decoy.team,decoy.id,
   canary?.id||null,actor,str(input.method,10)||"GET",
   str(input.subpath,300)||"/",verdict.tactic,verdict.severity,
   JSON.stringify(detail));
 await one(`update honeypot_decoys set hits=hits+1,last_hit_at=now(),
   updated_at=now() where id=$1 returning id`,decoy.id).catch(()=>null);
 if(canary)await one(`update honeypot_canaries set hits=hits+1,
   last_hit_at=now(),updated_at=now() where id=$1 returning id`,canary.id)
   .catch(()=>null);
 const key=`ai-honeypot:${decoy.id}:${hash(actor).slice(0,16)}`;
 let incident=await one(`select * from security_incidents
   where team=$1 and group_key=$2 and status not in ('resolved','closed')
   order by id desc limit 1`,decoy.team,key).catch(()=>null);
 if(!incident){
  incident=await one(`insert into security_incidents
    (team,group_key,source,title,severity,summary,first_seen,last_seen,occurrence_count)
    values($1,$2,'ai-honeypot',$3,$4,$5,now(),now(),1) returning *`,
    decoy.team,key,
    `Honeypot ${decoy.name} touched by ${actor}`.slice(0,240),
    verdict.severity,
    `${verdict.label}. ${verdict.mitre}; ${verdict.owasp}. `+
    `Decoy serves synthetic data only — verify whether the actor is authorized.`)
    .catch(()=>null);
  if(incident&&notify)await Promise.resolve(notify(decoy.team,
   [{kind:"created",incident,
     alert:{name:"AI honeypot hit",fingerprint:key}}])).catch(()=>{});
 }else{
  await one(`update security_incidents set last_seen=now(),
    occurrence_count=occurrence_count+1 where id=$1 returning id`,
    incident.id).catch(()=>null);
 }
 if(incident)await one(`update honeypot_hits set incident_id=$1
   where id=$2 returning id`,incident.id,hit.id).catch(()=>null);
 if(event)await event({user:{id:null,team:decoy.team}},"Security",
  `AI honeypot hit ${decoy.name} ${verdict.tactic} by ${actor}`+
  (input.simulated?" (simulated)":"")).catch(()=>{});
 return {id:Number(hit.id),tactic:verdict.tactic,severity:verdict.severity,
  label:verdict.label,incident_id:incident?Number(incident.id):null};
}
// Public decoy surface: tokenized path, no session. Unknown/paused tokens
// get a plain 404 so the surface cannot be enumerated. Registered before
// session auth in api.mjs. Serves synthetic data only.
export function installHoneypotDecoys(app,{one,event,notify}){
 let windowStart=Date.now(),count=0;
 const handler=async(req,res)=>{
  const now=Date.now();
  if(now-windowStart>60000){windowStart=now;count=0;}
  if(++count>6000)return res.status(429).json({error:"Too many requests"});
  const token=str(req.params.token,120);
  if(!/^virgo_hp_[0-9a-f]{48}$/.test(token))
   return res.status(404).json({error:"Not found"});
  const decoy=await one(`select * from honeypot_decoys
    where token_hash=$1 and status='active'`,hash(token)).catch(()=>null);
  if(!decoy)return res.status(404).json({error:"Not found"});
  const splat=Array.isArray(req.params.splat)?req.params.splat.join("/"):
   req.params.splat||"";
  const subpath="/"+str(splat,300).replace(/^\/+/,"");
  const payload=fakePayload(decoy.kind,subpath);
  await recordHit({one,event,notify},decoy,{
   actor:req.ip||req.socket?.remoteAddress||"unknown",
   method:req.method,subpath,query:req.query||{},
   userAgent:req.get("user-agent")||"",
   authorization:req.get("authorization")||"",
   body:req.body??{}}).catch(()=>null);
  res.set("Cache-Control","no-store");
  if(payload.type)res.type(payload.type).status(payload.status).send(payload.body);
  else res.status(payload.status).json(payload.body);
 };
 const parsers=[express.json({limit:"64kb"}),
  express.urlencoded({extended:false,limit:"64kb"}),
  express.text({limit:"64kb",type:"text/*"})];
 app.all("/honeypot/:token",...parsers,handler);
 app.all("/honeypot/:token/*splat",...parsers,handler);
}
