// Browser journey synthetics (Operations → Observe → Journeys):
// multi-step HTTP journeys (login → browse → checkout-shaped flows)
// with per-step assertions, variable extraction between steps, cookie
// carry-over, latency budgets, run history and deduped incidents.
// SSRF-safe like uptime: public targets only, DNS answers validated,
// connection pinned to a validated IP with Host/SNI, redirects not
// followed. No JavaScript is executed — this is an HTTP-level journey,
// not a real browser; see docs/browser-journeys.md.
import { many } from "./text.mjs";
import http from "node:http";
import https from "node:https";
import { lookup } from "node:dns/promises";
import { isIP, isIPv4 } from "node:net";
import { isPrivateIp } from "./pentest.mjs";
import { uptimeStats } from "./uptime.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const num=(v,lo,hi,dflt)=>{const n=Number(v);return Number.isFinite(n)?Math.min(hi,Math.max(lo,n)):dflt;};
const HOST=/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const METHODS=["GET","POST","PUT","PATCH","DELETE","HEAD"];
const SENSITIVE=/^(authorization|cookie|x-api-key|api-key)$/i;
function publicUrl(raw,label){
  let target=str(raw,500);
  if(!/^https?:\/\//i.test(target))target="https://"+target;
  let u;try{u=new URL(target);}catch{bad(`Enter a valid ${label} URL`);}
  if(u.username||u.password)bad("URLs with embedded credentials are not allowed");
  const host=u.hostname.toLowerCase().replace(/\.$/,"");
  if(isIP(host)){if(isPrivateIp(host))bad("Private/reserved addresses cannot be monitored (SSRF guard)");}
  else if(!HOST.test(host)||host==="localhost"||host.endsWith(".local")||host.endsWith(".internal"))
    bad("Enter a public hostname, e.g. app.example.com");
  return u;
}
export function validateJourney(input={}){
  const name=str(input.name,160);
  if(!name)bad("Journey name is required");
  const base=publicUrl(input.base_url||input.baseUrl||"","base");
  const rawSteps=Array.isArray(input.steps)?input.steps:[];
  if(!rawSteps.length)bad("Add at least one step");
  if(rawSteps.length>10)bad("A journey has at most 10 steps");
  const steps=rawSteps.map((s,i)=>{
    const method=METHODS.includes(String(s.method||"GET").toUpperCase())?
      String(s.method||"GET").toUpperCase():"GET";
    let path=str(s.path||"/",500);
    if(/^https?:\/\//i.test(path)){const u=publicUrl(path,"step");
      if(u.origin!==base.origin)bad(`Step ${i+1}: absolute URLs must stay on the base origin`);
      path=u.pathname+u.search;}
    if(!path.startsWith("/"))path="/"+path;
    const headers={};
    for(const [k,v] of Object.entries(s.headers||{})){
      const key=str(k,60);
      if(!key||SENSITIVE.test(key))bad(`Step ${i+1}: header "${key}" is not allowed (no stored credentials)`);
      headers[key]=str(v,300);
      if(Object.keys(headers).length>8)bad(`Step ${i+1}: at most 8 headers`);
    }
    const extract={};
    for(const [k,v] of Object.entries(s.extract||{})){
      const varName=str(k,40);
      if(!/^[a-zA-Z_][a-zA-Z0-9_]{0,39}$/.test(varName))bad(`Step ${i+1}: bad variable name "${varName}"`);
      extract[varName]=str(v,120);
    }
    return {name:str(s.name,120)||`Step ${i+1}`,method,path,headers,
      body:str(s.body,4000),
      expect_status:s.expect_status?Math.round(num(s.expect_status,100,599,200)):null,
      keyword:str(s.keyword,120),
      json_path:str(s.json_path,120),
      expect_value:s.expect_value==null?"":str(s.expect_value,200),
      max_latency_ms:s.max_latency_ms?Math.round(num(s.max_latency_ms,50,60000,5000)):null,
      extract};
  });
  return {name,base_url:base.origin,steps,
    interval_minutes:Math.round(num(input.interval_minutes,1,1440,15)),
    timeout_ms:Math.round(num(input.timeout_ms,1000,30000,10000)),
    failure_threshold:Math.round(num(input.failure_threshold,1,10,2)),
    criticality:["low","medium","high","critical"].includes(input.criticality)?
      input.criticality:"high",
    owner:str(input.owner,120),description:str(input.description,500)};
}
export function jsonPathValue(data,path){
  if(!path)return undefined;
  let cur=data;
  for(const part of path.replace(/^\$\.?/,"").split(".").filter(Boolean)){
    const m=part.match(/^([^[\]]+)((?:\[\d+\])*)$/);
    if(!m)return undefined;
    cur=cur?.[m[1]];
    for(const idx of m[2].matchAll(/\[(\d+)\]/g))cur=cur?.[Number(idx[1])];
    if(cur===undefined)return undefined;
  }
  return cur;
}
const substitute=(text,vars)=>String(text||"").replace(/\{\{(\w+)\}\}/g,
  (m,k)=>vars[k]==null?m:String(vars[k]));
async function resolvePublic(host,resolve=lookup){
  if(isIP(host))return [host];
  const records=await resolve(host,{all:true,verbatim:true})
    .catch(e=>bad(`DNS lookup failed for ${host}: ${e.code||e.message}`));
  const addresses=[...new Set(records.map(r=>r.address))];
  if(!addresses.length)bad(`DNS lookup returned no addresses for ${host}`);
  for(const ip of addresses)
    if(isPrivateIp(ip))
      bad(`${host} resolves to private/reserved address ${ip} — journey blocked (SSRF guard)`);
  return addresses;
}
// Default step transport: pinned-IP HTTP(S), no redirects, body capped.
export async function fetchStepPinned(detail,step,vars,cookies,{resolve=lookup}={}){
  const base=new URL(detail.base_url);
  const path=substitute(step.path,vars);
  const addresses=await resolvePublic(base.hostname,resolve);
  const ip=addresses.find(a=>isIPv4(a))||addresses[0];
  const secure=base.protocol==="https:";
  const port=base.port?Number(base.port):(secure?443:80);
  const body=substitute(step.body,vars);
  const headers={host:base.host,"user-agent":"Virgo-Journey/1.0",accept:"*/*"};
  for(const [k,v] of Object.entries(step.headers))headers[k]=substitute(v,vars);
  const cookieHeader=[...cookies.entries()].map(([k,v])=>`${k}=${v}`).join("; ");
  if(cookieHeader)headers.cookie=cookieHeader;
  if(body&&!headers["content-type"]&&!headers["Content-Type"])
    headers["content-type"]="application/json";
  if(body)headers["content-length"]=Buffer.byteLength(body);
  return new Promise((res,rej)=>{
    const req=(secure?https:http).request({host:ip,port,path,method:step.method,
      servername:secure&&!isIP(base.hostname)?base.hostname:undefined,
      rejectUnauthorized:true,timeout:detail.timeout_ms,headers},resp=>{
      let text="",size=0;
      resp.on("data",chunk=>{size+=chunk.length;if(size<=262144)text+=chunk;});
      resp.on("end",()=>res({status:resp.statusCode,headers:resp.headers,
        body:text,ip,truncated:size>262144}));
    });
    req.once("timeout",()=>{req.destroy();
      rej(Object.assign(Error(`timed out after ${detail.timeout_ms}ms`),{public:true}));});
    req.once("error",e=>rej(Object.assign(
      Error(`HTTP ${e.code||e.message}`),{public:true})));
    if(body)req.write(body);
    req.end();
  });
}
// Run one journey. fetchStep(detail, step, vars, cookies) is injectable
// for tests. Never throws for a failing journey.
export async function runJourney(detail,{fetchStep=fetchStepPinned,now=()=>Date.now()}={}){
  const started=now(),vars={},cookies=new Map(),steps=[];
  let failed=null;
  for(let i=0;i<detail.steps.length;i++){
    const step=detail.steps[i];
    if(failed){steps.push({name:step.name,method:step.method,path:step.path,
      status:"skipped",latency_ms:null,assertions:[]});continue;}
    const t0=now(),assertions=[];
    const check=(label,ok,detailText="")=>{assertions.push({label,ok,
      ...(detailText?{detail:detailText}:{})});return ok;};
    try{
      const resp=await fetchStep(detail,step,vars,cookies);
      const latency=Math.max(0,now()-t0);
      const setCookie=resp.headers?.["set-cookie"];
      for(const c of [].concat(setCookie||[])){
        const pair=String(c).split(";")[0],eq=pair.indexOf("=");
        if(eq>0)cookies.set(pair.slice(0,eq).trim(),pair.slice(eq+1).trim());
      }
      const okStatus=step.expect_status?resp.status===step.expect_status:
        resp.status>=200&&resp.status<400;
      check(step.expect_status?`status = ${step.expect_status}`:"status 2xx-3xx",
        okStatus,`got ${resp.status}`);
      if(step.keyword)check(`body contains "${step.keyword}"`,
        String(resp.body||"").includes(step.keyword));
      let json=null;
      if(step.json_path||Object.keys(step.extract||{}).length){
        try{json=JSON.parse(resp.body||"");}catch{json=null;}
      }
      if(step.json_path){
        const value=jsonPathValue(json,step.json_path);
        check(step.expect_value!==""?
          `${step.json_path} = ${step.expect_value}`:`${step.json_path} exists`,
          step.expect_value!==""?String(value)===step.expect_value:value!==undefined,
          value===undefined?"missing":`got ${String(value).slice(0,80)}`);
      }
      if(step.max_latency_ms)check(`latency ≤ ${step.max_latency_ms}ms`,
        latency<=step.max_latency_ms,`took ${latency}ms`);
      for(const [varName,path] of Object.entries(step.extract||{})){
        const value=jsonPathValue(json,path);
        check(`extract {{${varName}}}`,value!==undefined,
          value===undefined?`${path} missing`:"");
        if(value!==undefined)vars[varName]=value;
      }
      const ok=assertions.every(a=>a.ok);
      steps.push({name:step.name,method:step.method,path:substitute(step.path,vars),
        status:ok?"passed":"failed",status_code:resp.status,latency_ms:latency,
        assertions,cookies:[...cookies.keys()]});
      if(!ok)failed={index:i,name:step.name,
        error:assertions.filter(a=>!a.ok).map(a=>a.label+
          (a.detail?` (${a.detail})`:"")).join("; ")};
    }catch(e){
      const latency=Math.max(0,now()-t0);
      steps.push({name:step.name,method:step.method,path:step.path,
        status:"failed",latency_ms:latency,assertions,
        error:e.public?e.message:String(e.code||e.message||e)});
      failed={index:i,name:step.name,error:steps[i].error};
    }
  }
  return {status:failed?"down":"up",latency_ms:Math.max(0,now()-started),
    checked_at:new Date().toISOString(),steps,
    failed_step:failed?failed.name:null,
    error:failed?`Step "${failed.name}": ${failed.error}`:null};
}
export function installJourneys(app,{one,rows,allow,check,event}){
  const base="/api/operations/journeys";
  async function state(team){
    const journeys=await rows(
      "select * from journeys where team=$1 order by id desc limit 200",team)
      .catch(()=>[]);
    const runs=journeys.length?await rows(
      `select * from journey_runs where team=$1 and journey_id=any($2)
       order by checked_at desc limit 3000`,team,journeys.map(j=>j.id))
      .catch(()=>[]):[];
    const byId=new Map();
    for(const r of runs){
      const list=byId.get(Number(r.journey_id))||[];
      list.push({status:r.status,latency_ms:r.latency_ms,source:r.source,
        detail:r.detail,checked_at:r.checked_at});
      byId.set(Number(r.journey_id),list);
    }
    const list=journeys.map(j=>{
      const history=byId.get(Number(j.id))||[],last=history[0]||null;
      return {id:Number(j.id),name:j.name,status:j.status,detail:j.detail,last,
        stats:uptimeStats(history),
        spark:history.slice(0,30).reverse().map(r=>r.status),
        history:history.slice(0,8),
        created_at:j.created_at,updated_at:j.updated_at};
    });
    const active=list.filter(j=>j.status==="active");
    const pcts=active.map(j=>j.stats.d7.uptime_pct).filter(v=>v!=null);
    return {journeys:list,admin:false,summary:{total:active.length,
      up:active.filter(j=>j.last?.status==="up").length,
      down:active.filter(j=>j.last?.status==="down").length,
      unknown:active.filter(j=>!j.last).length,
      paused:list.filter(j=>j.status==="paused").length,
      avg_uptime_7d:pcts.length?
        Math.round(pcts.reduce((a,b)=>a+b,0)/pcts.length*100)/100:null}};
  }
  async function record(team,journey,result,source="live"){
    await one(`insert into journey_runs(team,journey_id,status,latency_ms,source,detail)
      values($1,$2,$3,$4,$5,$6) returning id`,team,journey.id,result.status,
      result.latency_ms,source,JSON.stringify({steps:result.steps||[],
        failed_step:result.failed_step||null,error:result.error||null,
        note:result.note||null}));
    const history=await rows(
      `select status,latency_ms,checked_at from journey_runs
       where journey_id=$1 order by checked_at desc limit 50`,journey.id);
    const stats=uptimeStats(history.map(r=>({...r,
      checked_at:new Date(r.checked_at).toISOString()})));
    const key="journey:"+journey.id;
    let incident=0,resolved=0;
    if(result.status==="down"&&
       stats.consecutive_failures>=journey.detail.failure_threshold){
      const existing=await one(
        `select id from security_incidents where team=$1 and group_key=$2
         and status not in ('resolved','closed')`,team,key).catch(()=>null);
      if(!existing){
        const ins=await one(`insert into security_incidents(team,group_key,source,title,severity,summary,first_seen,last_seen,occurrence_count)
          values($1,$2,'journey',$3,$4,$5,now(),now(),1) returning id`,team,key,
          `Journey failing: ${journey.name}`,
          journey.detail.criticality==="critical"?"critical":
            journey.detail.criticality==="low"?"medium":"high",
          `${journey.detail.steps.length}-step journey on ${journey.detail.base_url} `+
          `failed ${many(stats.consecutive_failures, "consecutive run(s)")}: `+
          `${result.error||"down"}. Owner: ${journey.detail.owner||"unassigned"}. `+
          `See Operations → Journeys.`).catch(()=>null);
        incident=ins?1:0;
      }
    }
    if(result.status==="up"){
      const open=await rows(
        `select id,status,assigned_to from security_incidents where team=$1
         and group_key=$2 and status not in ('resolved','closed')`,team,key)
        .catch(()=>[]);
      for(const inc of open){
        if(inc.status!=="open"||inc.assigned_to)continue;
        const upd=await one(`update security_incidents set status='resolved',
          resolved_at=now(),last_seen=now(),next_escalation_at=null,
          resolution='Auto-resolved by journey run (recovered)',updated_at=now()
          where id=$1 returning id`,inc.id).catch(()=>null);
        if(upd)resolved++;
      }
    }
    return {incident,resolved,stats};
  }
  async function runNow(team,journey){
    const result=await runJourney(journey.detail);
    const outcome=await record(team,journey,result,"live");
    await one("update journeys set updated_at=now() where id=$1 returning id",
      journey.id).catch(()=>null);
    return {result,...outcome};
  }
  app.get(base,allow("Operations"),async(req,res)=>{
    const s=await state(req.user.team);
    s.admin=req.user.role==="admin";
    res.json(s);
  });
  app.post(base,allow("Operations"),async(req,res)=>{
    const action=req.body?.action,team=req.user.team;
    const reply=async(extra={})=>{const s=await state(team);
      s.admin=req.user.role==="admin";return res.json({...extra,...s});};
    if(action==="create"){
      const detail=validateJourney(req.body.journey||req.body);
      await one(`insert into journeys(team,name,status,detail,created_by)
        values($1,$2,'active',$3,$4) returning *`,team,detail.name,
        JSON.stringify(detail),req.user.id);
      await event(req,"Operations",
        `Journey "${detail.name}" created: ${many(detail.steps.length, "step(s)")} on `+
        `${detail.base_url} (every ${detail.interval_minutes}m, incident after `+
        `${many(detail.failure_threshold, "failure(s)")})`);
      return res.status(201).json({...await state(team),
        admin:req.user.role==="admin"});
    }
    if(action==="sample"){
      const detail=validateJourney({name:"Example storefront journey",
        base_url:"https://example.com",interval_minutes:15,failure_threshold:2,
        owner:"ops",criticality:"high",steps:[
          {name:"Homepage",method:"GET",path:"/",keyword:"Example Domain",
           max_latency_ms:5000},
          {name:"Homepage again (cookie carry-over)",method:"GET",path:"/",
           expect_status:200}]});
      const dup=await one(`select id from journeys where team=$1
        and status!='archived' and name=$2`,team,detail.name).catch(()=>null);
      check(!dup,"Sample journey already exists",400);
      await one(`insert into journeys(team,name,status,detail,created_by)
        values($1,$2,'active',$3,$4) returning *`,team,detail.name,
        JSON.stringify(detail),req.user.id);
      await event(req,"Operations","Sample journey loaded");
      return reply({created:1});
    }
    if(action==="run_all"){
      const list=await rows(`select * from journeys where team=$1
        and status='active' order by id limit 25`,team);
      let up=0,down=0,incidents=0,resolved=0;
      for(let i=0;i<list.length;i+=3){
        const batch=await Promise.all(list.slice(i,i+3).map(j=>runNow(team,j)));
        for(const r of batch){
          if(r.result.status==="up")up++;else down++;
          incidents+=r.incident;resolved+=r.resolved;
        }
      }
      await event(req,"Operations",
        `Journey sweep: ${up} up, ${down} down, ${many(incidents, "incident(s)")} raised, `+
        `${resolved} auto-resolved`);
      return reply({ok:true,up,down,incidents_created:incidents,resolved});
    }
    const row=await one("select * from journeys where team=$1 and id=$2",
      team,Number(req.body?.id)||0);
    check(row,"Journey not found",404);
    if(action==="run"){
      check(row.status==="active","Paused/archived journeys are not run",400);
      const {result,incident,resolved}=await runNow(team,row);
      await event(req,"Operations",
        `Journey ${row.name}: ${result.status} in ${result.latency_ms}ms`+
        (result.error?` (${result.error})`:"")+
        (incident?", incident raised":"")+(resolved?", incident auto-resolved":""));
      return reply({ok:true,run:result,incidents_created:incident,resolved});
    }
    if(action==="pause"||action==="resume"){
      check(row.status!=="archived","Archived journeys cannot be paused/resumed",400);
      await one("update journeys set status=$1,updated_at=now() where id=$2 returning *",
        action==="pause"?"paused":"active",row.id);
      await event(req,"Operations",
        `Journey "${row.name}" ${action==="pause"?"paused":"resumed"}`);
      return reply();
    }
    if(action==="archive"||action==="restore"){
      check(req.user.role==="admin","Administrator access required",403);
      await one("update journeys set status=$1,updated_at=now() where id=$2 returning *",
        action==="archive"?"archived":"active",row.id);
      await event(req,"Operations",
        `Journey "${row.name}" ${action==="archive"?"archived":"restored"}`);
      return reply();
    }
    bad("Invalid action");
  });
  let running=false;
  const timer=setInterval(async()=>{
    if(running)return;running=true;
    try{
      const due=await rows(`select j.* from journeys j
        left join lateral (select max(checked_at) as last_at from journey_runs
          where journey_id=j.id) r on true
        where j.status='active' and (r.last_at is null or
          r.last_at < now() - (j.detail->>'interval_minutes')::int * interval '1 minute')
        order by j.id limit 25`).catch(()=>[]);
      for(let i=0;i<due.length;i+=3)
        await Promise.all(due.slice(i,i+3).map(j=>runNow(j.team,j).catch(()=>null)));
    }finally{running=false;}
  },60000);
  timer.unref?.();
  return {stop:()=>clearInterval(timer)};
}
