// Feature flags & kill switches (Operations → Flags): per-environment
// enablement, deterministic percentage rollout, user/group targeting,
// an emergency kill switch that overrides everything, administrator
// approval for production exposure increases, a full change history,
// and a token-authenticated evaluate API for application SDKs.
// Evaluation is deterministic: the same subject always lands in the
// same bucket for a flag, so raising rollout only ever adds subjects.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import express from "express";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const num=(v,lo,hi,dflt)=>{const n=Number(v);return Number.isFinite(n)?Math.min(hi,Math.max(lo,n)):dflt;};
export const ENVIRONMENTS=["production","staging","development"];
export const KINDS=["release","experiment","ops","kill-switch"];
const list=v=>[...new Set((Array.isArray(v)?v:String(v??"").split(/[,\n]/))
  .map(x=>str(x,160)).filter(Boolean))].slice(0,200);
export function validateEnv(input={}){
  return {enabled:!!input.enabled,
    rollout_percent:num(input.rollout_percent,0,100,0),
    allow_users:list(input.allow_users),deny_users:list(input.deny_users),
    allow_groups:list(input.allow_groups)};
}
export function validateFlag(input={}){
  const key=str(input.key,80).toLowerCase();
  if(!/^[a-z][a-z0-9_-]{1,79}$/.test(key))
    bad("Flag key must start with a letter and use lowercase letters, digits, - or _");
  const name=str(input.name,160); if(!name)bad("Name the flag");
  const envs={};
  for(const e of ENVIRONMENTS)envs[e]=validateEnv(input.environments?.[e]||{});
  return {key,name,description:str(input.description,1000),
    owner:str(input.owner,120),
    kind:KINDS.includes(input.kind)?input.kind:"release",
    tags:list(input.tags).slice(0,20),environments:envs,
    killed:false,kill_reason:"",stale_after_days:num(input.stale_after_days,7,730,90)};
}
// Stable bucket 0..9999 from flag key + subject. Rollout percent maps
// to bucket < percent*100, so increasing percent is monotonic.
export function bucketFor(key,subject){
  const h=createHash("sha256").update(`${key}:${subject}`).digest();
  return h.readUInt32BE(0)%10000;
}
export function evaluateFlag(flag,ctx={}){
  const environment=ENVIRONMENTS.includes(ctx.environment)?ctx.environment:"production";
  const subject=str(ctx.subject||ctx.user||"anonymous",160)||"anonymous";
  const groups=list(ctx.groups);
  const off=reason=>({key:flag.key,environment,subject,value:false,reason,bucket:null});
  if(flag.status==="archived")return off("archived");
  const d=flag.detail||flag;
  if(d.killed)return {...off("kill-switch"),kill_reason:d.kill_reason||""};
  const env=d.environments?.[environment];
  if(!env)return off("environment-not-configured");
  if(env.deny_users.includes(subject))return off("deny-list");
  if(!env.enabled)return off("environment-disabled");
  if(env.allow_users.includes(subject))
    return {key:flag.key,environment,subject,value:true,reason:"allow-list",bucket:null};
  const group=groups.find(g=>env.allow_groups.includes(g));
  if(group)return {key:flag.key,environment,subject,value:true,
    reason:`group:${group}`,bucket:null};
  const bucket=bucketFor(flag.key,subject);
  const value=bucket<env.rollout_percent*100;
  return {key:flag.key,environment,subject,value,bucket,
    reason:value?`rollout-${env.rollout_percent}%`:"outside-rollout"};
}
// A change needs approval when it increases production exposure:
// enabling production, raising its rollout, or adding allow targets.
export function needsApproval(before,after){
  const a=before?.environments?.production,b=after?.environments?.production;
  if(!b)return false;
  if(before?.killed&&!after.killed)return true; // un-kill re-exposes
  if(!a)return b.enabled&&b.rollout_percent>0;
  if(!a.enabled&&b.enabled&&b.rollout_percent>0)return true;
  if(b.enabled&&b.rollout_percent>a.rollout_percent)return true;
  const added=(x,y)=>(y||[]).some(v=>!(x||[]).includes(v));
  return b.enabled&&(added(a.allow_users,b.allow_users)||added(a.allow_groups,b.allow_groups));
}
export function staleInfo(flag,now=Date.now()){
  const updated=Date.parse(flag.updated_at||flag.created_at||"");
  const days=Number.isFinite(updated)?Math.floor((now-updated)/86400000):null;
  const limit=flag.detail?.stale_after_days??90;
  return {age_days:days,stale:days!=null&&days>limit&&flag.status!=="archived"};
}
const hash=v=>createHash("sha256").update(v).digest("hex");
const TOKEN=/^Bearer (virgo_ff_[0-9a-f]{64})$/;
export function sdkSnippet(origin="https://your-virgo.example.com"){
  return `// Virgo feature flags — evaluate from your app (server-side).
const res = await fetch("${origin}/api/flags/evaluate", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: "Bearer " + process.env.VIRGO_FLAG_TOKEN,
  },
  body: JSON.stringify({
    environment: "production",
    subject: user.id,            // stable id for rollout bucketing
    groups: user.groups,         // optional, for group targeting
    keys: ["new-checkout"],      // omit to evaluate every flag
  }),
});
const { flags } = await res.json();
if (flags["new-checkout"]?.value) { /* new path */ }`;
}
const pub=r=>({id:Number(r.id),key:r.key,name:r.name,status:r.status,
  detail:r.detail,pending:r.pending||null,history:r.history||[],
  stale:staleInfo(r),created_at:r.created_at,updated_at:r.updated_at});
export function installFeatureFlags(app,{one,rows,allow,check,event,origin}){
  const base="/api/operations/flags";
  async function state(team,extra={}){
    const listFlags=await rows(
      "select * from feature_flags where team=$1 order by id desc limit 200",team).catch(()=>[]);
    const flags=listFlags.map(pub);
    const token=await one(
      "select created_at from feature_flag_tokens where team=$1",team).catch(()=>null);
    return {flags,admin:extra.admin??false,token_configured:!!token,
      sdk:sdkSnippet(origin),summary:{
        total:flags.filter(f=>f.status==="active").length,
        killed:flags.filter(f=>f.detail.killed).length,
        pending:flags.filter(f=>f.pending).length,
        stale:flags.filter(f=>f.stale.stale).length,
        production_on:flags.filter(f=>f.status==="active"&&!f.detail.killed
          &&f.detail.environments?.production?.enabled).length},...extra};
  }
  const hist=(row,req,action,note="")=>[...(row.history||[]),
    {at:new Date().toISOString(),actor:req.user.email,action,note:str(note,300)}].slice(-50);
  app.get(base,allow("Operations"),async(req,res)=>
    res.json(await state(req.user.team,{admin:req.user.role==="admin"})));
  app.post(base,allow("Operations"),async(req,res)=>{
    const action=req.body?.action,team=req.user.team;
    const admin=req.user.role==="admin";
    if(action==="create"){
      const detail=validateFlag(req.body.flag||req.body);
      const dupe=await one("select id from feature_flags where team=$1 and key=$2",team,detail.key);
      check(!dupe,`Flag key "${detail.key}" already exists in this workspace`,409);
      // New flags start safe: production exposure needs approval like any increase.
      const pending=needsApproval(null,detail)
        ?{detail,requested_by:req.user.email,requested_at:new Date().toISOString(),
          note:"Initial production exposure"}:null;
      const safe=pending?{...detail,environments:{...detail.environments,
        production:{...detail.environments.production,enabled:false,rollout_percent:0,allow_users:[],allow_groups:[]}}}:detail;
      const row=await one(`insert into feature_flags(team,key,name,status,detail,pending,history,created_by)
        values($1,$2,$3,'active',$4,$5,$6,$7) returning *`,team,detail.key,detail.name,
        JSON.stringify(safe),pending?JSON.stringify(pending):null,
        JSON.stringify(hist({},req,"created",pending?"production pending approval":"")),
        req.user.id);
      await event(req,"Operations",
        `Feature flag "${detail.key}" created (${detail.kind})`+
        (pending?" — production exposure awaiting administrator approval":""));
      return res.status(201).json(await state(team,{admin}));
    }
    if(action==="token"){
      check(admin,"Administrator access required to manage the SDK token",403);
      const token="virgo_ff_"+randomBytes(32).toString("hex");
      await one(`insert into feature_flag_tokens(team,token_hash,created_by) values($1,$2,$3)
        on conflict(team) do update set token_hash=excluded.token_hash,
        created_by=excluded.created_by,created_at=now() returning team`,
        team,hash(token),req.user.id);
      await event(req,"Operations","Feature-flag SDK token generated/rotated (shown once)");
      return res.json(await state(team,{admin,token}));
    }
    if(action==="evaluate"){
      const listFlags=await rows(
        "select * from feature_flags where team=$1 order by key limit 200",team).catch(()=>[]);
      const keys=list(req.body?.keys);
      const flags={};
      for(const r of listFlags)if(!keys.length||keys.includes(r.key))
        flags[r.key]=evaluateFlag(pub(r),req.body||{});
      return res.json({flags});
    }
    const row=await one("select * from feature_flags where team=$1 and id=$2",
      team,Number(req.body?.id)||0);
    check(row,"Flag not found",404);
    if(action==="update"){
      const detail={...validateFlag({...(req.body.flag||req.body),key:row.key}),
        killed:row.detail.killed,kill_reason:row.detail.kill_reason};
      if(needsApproval(row.detail,detail)){
        const pending={detail,requested_by:req.user.email,
          requested_at:new Date().toISOString(),note:str(req.body.note,300)};
        await one("update feature_flags set pending=$1,history=$2,updated_at=now() where id=$3 returning *",
          JSON.stringify(pending),JSON.stringify(hist(row,req,"approval-requested",pending.note)),row.id);
        await event(req,"Operations",
          `Feature flag "${row.key}" production increase requested by ${req.user.email} — awaiting administrator approval`);
        return res.json(await state(team,{admin,pending_approval:true}));
      }
      await one(`update feature_flags set name=$1,detail=$2,history=$3,updated_at=now()
        where id=$4 returning *`,detail.name,JSON.stringify(detail),
        JSON.stringify(hist(row,req,"updated",req.body.note)),row.id);
      await event(req,"Operations",`Feature flag "${row.key}" updated`);
      return res.json(await state(team,{admin}));
    }
    if(action==="approve"||action==="reject"){
      check(admin,"Administrator access required to decide flag approvals",403);
      check(row.pending,"No pending change on this flag",400);
      check(row.pending.requested_by!==req.user.email,
        "The requester cannot approve their own production increase — another administrator must decide",403);
      if(action==="approve"){
        const detail=row.pending.detail;
        await one(`update feature_flags set name=$1,detail=$2,pending=null,history=$3,
          updated_at=now() where id=$4 returning *`,detail.name,JSON.stringify(detail),
          JSON.stringify(hist(row,req,"approved",req.body.note)),row.id);
        await event(req,"Operations",
          `Feature flag "${row.key}" production change approved by ${req.user.email} `+
          `(requested by ${row.pending.requested_by})`);
      }else{
        check(str(req.body.note),"Rejection needs a written reason",400);
        await one("update feature_flags set pending=null,history=$1,updated_at=now() where id=$2 returning *",
          JSON.stringify(hist(row,req,"rejected",req.body.note)),row.id);
        await event(req,"Operations",
          `Feature flag "${row.key}" production change rejected by ${req.user.email}: ${str(req.body.note,300)}`);
      }
      return res.json(await state(team,{admin}));
    }
    if(action==="kill"){
      // Emergency stop: administrators kill instantly, no approval queue.
      check(admin,"Administrator access required to pull the kill switch",403);
      check(!row.detail.killed,"Flag is already killed",400);
      const detail={...row.detail,killed:true,kill_reason:str(req.body.note,300)||"Killed from Operations"};
      await one("update feature_flags set detail=$1,pending=null,history=$2,updated_at=now() where id=$3 returning *",
        JSON.stringify(detail),JSON.stringify(hist(row,req,"killed",detail.kill_reason)),row.id);
      await event(req,"Operations",
        `KILL SWITCH: feature flag "${row.key}" killed by ${req.user.email} — ${detail.kill_reason}`);
      return res.json(await state(team,{admin}));
    }
    if(action==="unkill"){
      // Re-exposing production goes through approval like any increase.
      check(row.detail.killed,"Flag is not killed",400);
      const detail={...row.detail,killed:false,kill_reason:""};
      const pending={detail,requested_by:req.user.email,
        requested_at:new Date().toISOString(),note:str(req.body.note,300)||"Un-kill request"};
      await one("update feature_flags set pending=$1,history=$2,updated_at=now() where id=$3 returning *",
        JSON.stringify(pending),JSON.stringify(hist(row,req,"unkill-requested",pending.note)),row.id);
      await event(req,"Operations",
        `Feature flag "${row.key}" un-kill requested by ${req.user.email} — awaiting administrator approval`);
      return res.json(await state(team,{admin,pending_approval:true}));
    }
    if(action==="archive"||action==="restore"){
      check(admin,"Administrator access required",403);
      await one("update feature_flags set status=$1,history=$2,updated_at=now() where id=$3 returning *",
        action==="archive"?"archived":"active",
        JSON.stringify(hist(row,req,action+"d")),row.id);
      await event(req,"Operations",`Feature flag "${row.key}" ${action}d`);
      return res.json(await state(team,{admin}));
    }
    bad("Invalid action");
  });
}
export function installFlagEvaluate(app,{one,rows}){
  // SDK evaluate: token identifies the workspace (Alertmanager pattern).
  // Installed before session auth in api.mjs; own JSON parser + rate cap.
  let windowStart=0,count=0;
  app.post("/api/flags/evaluate",express.json({limit:"64kb"}),async(req,res)=>{
    const now=Date.now();
    if(now-windowStart>60000){windowStart=now;count=0;}
    if(++count>600)return res.status(429).json({error:"Rate limit — cache evaluations in your app"});
    const token=TOKEN.exec(req.headers.authorization||"")?.[1];
    if(!token)return res.status(401).json({error:"Bearer virgo_ff_ token required"});
    const row=await one(
      "select team,token_hash from feature_flag_tokens where token_hash=$1",hash(token))
      .catch(()=>null);
    if(!row||!timingSafeEqual(Buffer.from(hash(token)),Buffer.from(row.token_hash)))
      return res.status(401).json({error:"Invalid flag token"});
    const listFlags=await rows(
      "select * from feature_flags where team=$1 and status='active' order by key limit 200",
      row.team).catch(()=>[]);
    const keys=list(req.body?.keys);
    const flags={};
    for(const r of listFlags)if(!keys.length||keys.includes(r.key))
      flags[r.key]=evaluateFlag(pub(r),req.body||{});
    res.set("Cache-Control","private, max-age=15");
    res.json({environment:ENVIRONMENTS.includes(req.body?.environment)
      ?req.body.environment:"production",flags});
  });
}
