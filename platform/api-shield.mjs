// API rate-limit & abuse shield (Operations → Shield): per-route /
// per-key / per-IP token-bucket policies, a token-authenticated
// evaluate API applications call before serving a request, abuse
// signals derived from denials, and an approval-gated blocklist.
// Virgo decides; the application enforces. Buckets persist in
// PostgreSQL so limits hold across replicas.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import express from "express";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const num=(v,lo,hi,dflt)=>{const n=Number(v);return Number.isFinite(n)?Math.min(hi,Math.max(lo,n)):dflt;};
export const DIMENSIONS=["ip","api-key","user","route"];
export const MODES=["enforce","log-only"];
export const METHODS=["ANY","GET","POST","PUT","PATCH","DELETE"];
export function validatePolicy(input={}){
  const name=str(input.name,160); if(!name)bad("Name the policy");
  let route=str(input.route,300)||"/*";
  if(!route.startsWith("/"))bad("Route pattern must start with / (use /* for all routes)");
  const capacity=Math.round(num(input.capacity,1,1000000,100));
  const method=String(input.method||"ANY").toUpperCase();
  return {name,route,method:METHODS.includes(method)?method:"ANY",
    dimension:DIMENSIONS.includes(input.dimension)?input.dimension:"ip",
    capacity,refill_per_minute:num(input.refill_per_minute,0.01,1000000,capacity),
    mode:MODES.includes(input.mode)?input.mode:"enforce",
    enabled:input.enabled!==false,owner:str(input.owner,120),
    description:str(input.description,1000)};
}
// Route patterns: exact, prefix /*, or single-segment * wildcard.
export function routeMatches(pattern,route){
  const p=str(pattern,300)||"/*",r=str(route,300)||"/";
  if(p==="/*"||p==="*")return true;
  if(p.endsWith("/*"))return r===p.slice(0,-2)||r.startsWith(p.slice(0,-1));
  if(p.includes("*")){
    const re=new RegExp("^"+p.split("*").map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"))
      .join("[^/]+")+"$");
    return re.test(r);
  }
  return p===r;
}
export function matchPolicy(policies,ctx={}){
  const route=str(ctx.route,300)||"/";
  const method=String(ctx.method||"GET").toUpperCase();
  const hits=(policies||[]).filter(p=>p.status!=="archived"&&p.detail?.enabled
    &&(p.detail.method==="ANY"||p.detail.method===method)
    &&routeMatches(p.detail.route,route));
  // Most specific route wins; enforce beats log-only on a tie.
  hits.sort((a,b)=>(b.detail.route.length-a.detail.route.length)
    ||((a.detail.mode==="enforce"?0:1)-(b.detail.mode==="enforce"?0:1)));
  return hits[0]||null;
}
export function subjectFor(policy,ctx={}){
  const d=policy.detail||policy;
  const v={ip:ctx.ip,"api-key":ctx.api_key_id||ctx.apiKeyId,
    user:ctx.user||ctx.subject,route:ctx.route}[d.dimension];
  return str(v,200)||"anonymous";
}
// Pure token bucket: refill by elapsed time, cap at capacity.
export function takeToken(bucket,policy,now=Date.now(),cost=1){
  const d=policy.detail||policy;
  const refillPerMs=d.refill_per_minute/60000;
  const elapsed=Math.max(0,now-(bucket?.updated_at_ms??now));
  const tokens=Math.min(d.capacity,(bucket?.tokens??d.capacity)+elapsed*refillPerMs);
  const c=num(cost,1,10000,1);
  if(tokens>=c)return {allowed:true,tokens:tokens-c,remaining:Math.floor(tokens-c),
    retry_after_seconds:0,updated_at_ms:now};
  const deficit=c-tokens;
  return {allowed:false,tokens,remaining:Math.floor(tokens),
    retry_after_seconds:Math.max(1,Math.ceil(deficit/refillPerMs/1000)),
    updated_at_ms:now};
}
export function abuseSignals(bucket,now=Date.now()){
  const signals=[];
  if(!bucket)return signals;
  const denied=Number(bucket.denied_count||0);
  const lastDenied=bucket.last_denied_at?Date.parse(bucket.last_denied_at):null;
  const recent=lastDenied!=null&&now-lastDenied<3600000;
  if(recent&&denied>=100)signals.push({level:"critical",signal:"sustained-denials",
    detail:`${denied} denied requests, last within the hour — propose a blocklist entry`});
  else if(recent&&denied>=20)signals.push({level:"high",signal:"repeated-denials",
    detail:`${denied} denied requests, last within the hour`});
  else if(recent&&denied>=5)signals.push({level:"warning",signal:"burst-denials",
    detail:`${denied} denied requests, last within the hour`});
  if(Number(bucket.allowed_count||0)>=10000&&recent)
    signals.push({level:"warning",signal:"high-volume",
      detail:`${bucket.allowed_count} allowed requests from this subject`});
  return signals;
}
export function validateBlock(input={}){
  const subject_type=DIMENSIONS.includes(input.subject_type)?input.subject_type:"ip";
  const subject=str(input.subject,200);
  if(!subject)bad("Blocklist entry needs a subject (IP, API key id, user or route)");
  const reason=str(input.reason,500);
  if(reason.length<10)bad("Blocklist entry needs a written reason (10+ characters)");
  const hours=num(input.hours,1,24*365,24);
  return {subject_type,subject,reason,hours,
    expires_at:new Date(Date.now()+hours*3600000).toISOString()};
}
const hash=v=>createHash("sha256").update(v).digest("hex");
const TOKEN=/^Bearer (virgo_sh_[0-9a-f]{64})$/;
export function sdkSnippet(origin="https://your-virgo.example.com"){
  return `// Virgo API shield — ask before serving a request (server-side).
const res = await fetch("${origin}/api/shield/evaluate", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: "Bearer " + process.env.VIRGO_SHIELD_TOKEN,
  },
  body: JSON.stringify({
    route: req.path, method: req.method,
    ip: req.ip, api_key_id: req.apiKey?.id, user: req.user?.id,
    cost: 1, // raise for expensive endpoints
  }),
});
const decision = await res.json();
if (!decision.allowed) {
  res.set("Retry-After", String(decision.retry_after_seconds));
  return res.status(429).json({ error: "Rate limit exceeded" });
}`;
}
const pubPolicy=r=>({id:Number(r.id),name:r.name,status:r.status,detail:r.detail,
  history:r.history||[],created_at:r.created_at,updated_at:r.updated_at});
const pubBlock=r=>({id:Number(r.id),status:r.status,detail:r.detail,
  requested_by:r.requested_by,decided_by:r.decided_by,
  created_at:r.created_at,updated_at:r.updated_at});
export function installShield(app,{one,rows,allow,check,event,origin}){
  const base="/api/operations/shield";
  async function state(team,extra={}){
    const policies=(await rows(
      "select * from api_shield_policies where team=$1 order by id desc limit 200",team)
      .catch(()=>[])).map(pubPolicy);
    const blocks=(await rows(
      "select * from api_shield_blocks where team=$1 order by id desc limit 200",team)
      .catch(()=>[])).map(pubBlock);
    const buckets=await rows(
      `select policy_id,subject,tokens,allowed_count,denied_count,last_denied_at,updated_at
       from api_shield_buckets where team=$1 order by denied_count desc, allowed_count desc limit 50`,
      team).catch(()=>[]);
    const token=await one(
      "select created_at from api_shield_tokens where team=$1",team).catch(()=>null);
    const signals=buckets.flatMap(b=>abuseSignals(b).map(s=>(
      {...s,policy_id:Number(b.policy_id),subject:b.subject})));
    return {policies,blocks,buckets:buckets.map(b=>({...b,policy_id:Number(b.policy_id),
        tokens:Number(b.tokens),signals:abuseSignals(b)})),
      signals,admin:extra.admin??false,token_configured:!!token,
      sdk:sdkSnippet(origin),summary:{
        policies:policies.filter(p=>p.status==="active"&&p.detail.enabled).length,
        enforcing:policies.filter(p=>p.status==="active"&&p.detail.enabled
          &&p.detail.mode==="enforce").length,
        blocks_active:blocks.filter(b=>b.status==="active"
          &&Date.parse(b.detail.expires_at)>Date.now()).length,
        blocks_pending:blocks.filter(b=>b.status==="pending").length,
        denied:buckets.reduce((n,b)=>n+Number(b.denied_count||0),0),
        signals:signals.length},...extra};
  }
  const hist=(row,req,action,note="")=>[...(row.history||[]),
    {at:new Date().toISOString(),actor:req.user.email,action,note:str(note,300)}].slice(-50);
  app.get(base,allow("Operations"),async(req,res)=>
    res.json(await state(req.user.team,{admin:req.user.role==="admin"})));
  app.post(base,allow("Operations"),async(req,res)=>{
    const action=req.body?.action,team=req.user.team;
    const admin=req.user.role==="admin";
    if(action==="create-policy"){
      const detail=validatePolicy(req.body.policy||req.body);
      const row=await one(`insert into api_shield_policies(team,name,status,detail,history,created_by)
        values($1,$2,'active',$3,$4,$5) returning *`,team,detail.name,
        JSON.stringify(detail),JSON.stringify(hist({},req,"created")),req.user.id);
      await event(req,"Operations",
        `API shield policy "${detail.name}" created (${detail.method} ${detail.route}, `+
        `${detail.capacity} burst / ${detail.refill_per_minute} per minute per ${detail.dimension}, ${detail.mode})`);
      return res.status(201).json(await state(team,{admin}));
    }
    if(action==="sample"){
      const detail=validatePolicy({name:"Login attempts",route:"/api/auth/*",method:"POST",
        dimension:"ip",capacity:10,refill_per_minute:10,mode:"enforce",owner:"platform",
        description:"Slow credential stuffing without locking out shared NATs for long."});
      await one(`insert into api_shield_policies(team,name,status,detail,history,created_by)
        values($1,$2,'active',$3,$4,$5) returning *`,team,detail.name,
        JSON.stringify(detail),JSON.stringify(hist({},req,"created","sample")),req.user.id);
      await event(req,"Operations","API shield sample policy created (login attempts)");
      return res.status(201).json(await state(team,{admin}));
    }
    if(action==="token"){
      check(admin,"Administrator access required to manage the shield token",403);
      const token="virgo_sh_"+randomBytes(32).toString("hex");
      await one(`insert into api_shield_tokens(team,token_hash,created_by) values($1,$2,$3)
        on conflict(team) do update set token_hash=excluded.token_hash,
        created_by=excluded.created_by,created_at=now() returning team`,
        team,hash(token),req.user.id);
      await event(req,"Operations","API shield token generated/rotated (shown once)");
      return res.json(await state(team,{admin,token}));
    }
    if(action==="evaluate"){
      // In-UI tester: same decision path, no token needed (session auth).
      const decision=await evaluateShield({one,rows},team,req.body||{});
      return res.json({decision});
    }
    if(action==="propose-block"){
      const detail=validateBlock(req.body.block||req.body);
      const row=await one(`insert into api_shield_blocks(team,status,detail,requested_by,created_by)
        values($1,'pending',$2,$3,$4) returning *`,team,JSON.stringify(detail),
        req.user.email,req.user.id);
      await event(req,"Operations",
        `API shield block proposed by ${req.user.email}: ${detail.subject_type} `+
        `"${detail.subject}" for ${detail.hours}h — ${detail.reason} (awaiting administrator approval)`);
      return res.status(201).json(await state(team,{admin,pending_approval:true}));
    }
    if(action==="decide-block"){
      check(admin,"Administrator access required to decide blocklist entries",403);
      const row=await one("select * from api_shield_blocks where team=$1 and id=$2",
        team,Number(req.body?.id)||0);
      check(row,"Blocklist entry not found",404);
      check(row.status==="pending","Entry is not pending",400);
      check(row.requested_by!==req.user.email,
        "The requester cannot approve their own block — another administrator must decide",403);
      const approve=req.body.decision==="approve";
      if(!approve)check(str(req.body.note),"Rejection needs a written reason",400);
      await one(`update api_shield_blocks set status=$1,decided_by=$2,updated_at=now()
        where id=$3 returning *`,approve?"active":"rejected",req.user.email,row.id);
      await event(req,"Operations",
        `API shield block ${approve?"approved":"rejected"} by ${req.user.email}: `+
        `${row.detail.subject_type} "${row.detail.subject}"`+
        (approve?"":` — ${str(req.body.note,300)}`));
      return res.json(await state(team,{admin}));
    }
    if(action==="lift-block"){
      check(admin,"Administrator access required to lift a block",403);
      const row=await one("select * from api_shield_blocks where team=$1 and id=$2",
        team,Number(req.body?.id)||0);
      check(row,"Blocklist entry not found",404);
      await one(`update api_shield_blocks set status='lifted',decided_by=$1,updated_at=now()
        where id=$2 returning *`,req.user.email,row.id);
      await event(req,"Operations",
        `API shield block lifted by ${req.user.email}: ${row.detail.subject_type} "${row.detail.subject}"`);
      return res.json(await state(team,{admin}));
    }
    const row=await one("select * from api_shield_policies where team=$1 and id=$2",
      team,Number(req.body?.id)||0);
    check(row,"Policy not found",404);
    if(action==="update-policy"){
      const detail=validatePolicy(req.body.policy||req.body);
      await one(`update api_shield_policies set name=$1,detail=$2,history=$3,updated_at=now()
        where id=$4 returning *`,detail.name,JSON.stringify(detail),
        JSON.stringify(hist(row,req,"updated",req.body.note)),row.id);
      await event(req,"Operations",`API shield policy "${detail.name}" updated`);
      return res.json(await state(team,{admin}));
    }
    if(action==="toggle-policy"){
      const detail={...row.detail,enabled:!row.detail.enabled};
      await one(`update api_shield_policies set detail=$1,history=$2,updated_at=now()
        where id=$3 returning *`,JSON.stringify(detail),
        JSON.stringify(hist(row,req,detail.enabled?"enabled":"disabled")),row.id);
      await event(req,"Operations",
        `API shield policy "${row.name}" ${detail.enabled?"enabled":"disabled"}`);
      return res.json(await state(team,{admin}));
    }
    if(action==="archive-policy"||action==="restore-policy"){
      check(admin,"Administrator access required",403);
      await one(`update api_shield_policies set status=$1,history=$2,updated_at=now()
        where id=$3 returning *`,action.startsWith("archive")?"archived":"active",
        JSON.stringify(hist(row,req,action)),row.id);
      await event(req,"Operations",`API shield policy "${row.name}" ${action}`);
      return res.json(await state(team,{admin}));
    }
    bad("Invalid action");
  });
}
export async function evaluateShield({one,rows},team,ctx={}){
  const blocks=(await rows(
    "select * from api_shield_blocks where team=$1 and status='active' limit 200",team)
    .catch(()=>[])).map(pubBlock)
    .filter(b=>Date.parse(b.detail.expires_at)>Date.now());
  const subjects={ip:str(ctx.ip,200),"api-key":str(ctx.api_key_id||ctx.apiKeyId,200),
    user:str(ctx.user||ctx.subject,200),route:str(ctx.route,200)};
  const blocked=blocks.find(b=>subjects[b.detail.subject_type]
    &&subjects[b.detail.subject_type]===b.detail.subject);
  if(blocked)return {allowed:false,reason:"blocklist",remaining:0,
    retry_after_seconds:Math.max(1,Math.ceil(
      (Date.parse(blocked.detail.expires_at)-Date.now())/1000)),
    block:{subject_type:blocked.detail.subject_type,subject:blocked.detail.subject,
      expires_at:blocked.detail.expires_at}};
  const policies=(await rows(
    "select * from api_shield_policies where team=$1 and status='active' limit 200",team)
    .catch(()=>[])).map(pubPolicy);
  const policy=matchPolicy(policies,ctx);
  if(!policy)return {allowed:true,reason:"no-policy",remaining:null,retry_after_seconds:0};
  const subject=subjectFor(policy,ctx);
  const existing=await one(
    "select * from api_shield_buckets where team=$1 and policy_id=$2 and subject=$3",
    team,policy.id,subject).catch(()=>null);
  const now=Date.now();
  const bucket=existing?{tokens:Number(existing.tokens),
    updated_at_ms:Date.parse(existing.updated_at)||now}:null;
  const result=takeToken(bucket,policy,now,ctx.cost);
  const enforced=policy.detail.mode==="enforce";
  const allowed=enforced?result.allowed:true;
  await one(`insert into api_shield_buckets(team,policy_id,subject,tokens,
      allowed_count,denied_count,last_denied_at,updated_at)
    values($1,$2,$3,$4,$5,$6,$7,now())
    on conflict(team,policy_id,subject) do update set
      tokens=excluded.tokens,
      allowed_count=api_shield_buckets.allowed_count+excluded.allowed_count,
      denied_count=api_shield_buckets.denied_count+excluded.denied_count,
      last_denied_at=coalesce(excluded.last_denied_at,api_shield_buckets.last_denied_at),
      updated_at=now()
    returning id`,team,policy.id,subject,result.tokens,
    allowed?1:0,allowed?0:1,allowed?null:new Date(now).toISOString()).catch(()=>null);
  return {allowed,reason:allowed?(enforced?"within-limit":"log-only-would-deny"):"rate-limited",
    policy:{id:policy.id,name:policy.name,route:policy.detail.route,
      dimension:policy.detail.dimension,mode:policy.detail.mode},
    subject,remaining:result.remaining,
    retry_after_seconds:allowed?0:result.retry_after_seconds,
    limit:policy.detail.capacity,refill_per_minute:policy.detail.refill_per_minute};
}
export function installShieldEvaluate(app,{one,rows}){
  // SDK evaluate: token identifies the workspace (flags pattern).
  // Installed before session auth in api.mjs; own JSON parser + cap.
  let windowStart=0,count=0;
  app.post("/api/shield/evaluate",express.json({limit:"64kb"}),async(req,res)=>{
    const now=Date.now();
    if(now-windowStart>60000){windowStart=now;count=0;}
    if(++count>6000)return res.status(429).json({error:"Shield evaluate cap — cache decisions briefly in your app"});
    const token=TOKEN.exec(req.headers.authorization||"")?.[1];
    if(!token)return res.status(401).json({error:"Bearer virgo_sh_ token required"});
    const row=await one(
      "select team,token_hash from api_shield_tokens where token_hash=$1",hash(token))
      .catch(()=>null);
    if(!row||!timingSafeEqual(Buffer.from(hash(token)),Buffer.from(row.token_hash)))
      return res.status(401).json({error:"Invalid shield token"});
    const decision=await evaluateShield({one,rows},row.team,req.body||{});
    if(!decision.allowed)res.set("Retry-After",String(decision.retry_after_seconds));
    res.json(decision);
  });
}
