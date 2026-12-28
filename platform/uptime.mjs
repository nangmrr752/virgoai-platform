// Synthetic uptime checks (Operations → Observe → Uptime): HTTP, TCP
// and DNS monitors with SSRF-safe probes (public addresses only,
// connection pinned to a validated IP, Host/SNI set to the hostname,
// redirects not followed), region labels for grouping, latency and
// uptime history, consecutive-failure thresholds, and deduped
// incidents that auto-resolve on recovery. Checks run from this Virgo
// server on each monitor's interval; the region is an operator label
// until external runners exist. Virgo observes only.
import { many } from "./text.mjs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { lookup } from "node:dns/promises";
import { isIP, isIPv4 } from "node:net";
import { isPrivateIp } from "./pentest.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const num=(v,lo,hi,dflt)=>{const n=Number(v);return Number.isFinite(n)?Math.min(hi,Math.max(lo,n)):dflt;};
export const REGIONS=["local","us-east","us-west","eu-west","eu-central",
  "ap-southeast","ap-northeast","ap-south","sa-east","af-south"];
const HOST=/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
function publicHost(host){
  host=str(host,253).toLowerCase().replace(/\.$/,"");
  if(isIP(host)){
    if(isPrivateIp(host))bad("Private/reserved addresses cannot be monitored (SSRF guard)");
    return host;
  }
  if(!HOST.test(host)||host==="localhost"||host.endsWith(".local")||
     host.endsWith(".internal"))
    bad("Enter a public hostname, e.g. app.example.com");
  return host;
}
export function validateMonitor(input={}){
  const name=str(input.name,160);
  if(!name)bad("Monitor name is required");
  const kind=["http","tcp","dns"].includes(input.kind)?input.kind:"http";
  let target=str(input.target,500),host="",port=null,url=null;
  if(kind==="http"){
    if(!/^https?:\/\//i.test(target))target="https://"+target;
    let u;try{u=new URL(target);}catch{bad("Enter a valid URL, e.g. https://app.example.com/health");}
    if(u.username||u.password)bad("URLs with embedded credentials are not allowed");
    host=publicHost(u.hostname);
    port=u.port?Number(u.port):(u.protocol==="https:"?443:80);
    url=u.toString();
  }else if(kind==="tcp"){
    const m=target.replace(/^tcp:\/\//i,"").match(/^(.+):(\d{1,5})$/);
    if(!m)bad("TCP target must be host:port, e.g. db.example.com:5432");
    host=publicHost(m[1]);port=Number(m[2]);
    if(port<1||port>65535)bad("Port must be 1-65535");
    target=`${host}:${port}`;
  }else{
    host=publicHost(target.replace(/^dns:\/\//i,"").split("/")[0]);
    target=host;
  }
  const region=str(input.region,40).toLowerCase()||"local";
  if(!/^[a-z0-9][a-z0-9-]{0,39}$/.test(region))
    bad("Region label: lowercase letters, digits and dashes");
  return {name,kind,target,host,port,url,region,
    interval_minutes:Math.round(num(input.interval_minutes,1,1440,5)),
    timeout_ms:Math.round(num(input.timeout_ms,1000,30000,8000)),
    failure_threshold:Math.round(num(input.failure_threshold,1,10,2)),
    expected_status:input.expected_status?
      Math.round(num(input.expected_status,100,599,200)):null,
    keyword:str(input.keyword,120),
    expected_value:str(input.expected_value,120),
    criticality:["low","medium","high","critical"].includes(input.criticality)?
      input.criticality:"high",
    owner:str(input.owner,120),description:str(input.description,500)};
}
export function uptimeStats(checks,now=Date.now()){
  const win=ms=>{const list=checks.filter(c=>now-Date.parse(c.checked_at)<=ms);
    if(!list.length)return {checks:0,uptime_pct:null};
    const up=list.filter(c=>c.status==="up").length;
    return {checks:list.length,uptime_pct:Math.round(up/list.length*10000)/100};};
  const lat=checks.filter(c=>c.status==="up"&&c.latency_ms!=null)
    .map(c=>c.latency_ms).sort((a,b)=>a-b);
  const pct=p=>lat.length?lat[Math.min(lat.length-1,Math.floor(p*lat.length))]:null;
  let consecutive=0;
  for(const c of [...checks].sort((a,b)=>Date.parse(b.checked_at)-Date.parse(a.checked_at))){
    if(c.status==="down")consecutive++;else break;
  }
  return {h24:win(86400000),d7:win(7*86400000),d30:win(30*86400000),
    avg_latency_ms:lat.length?Math.round(lat.reduce((a,b)=>a+b,0)/lat.length):null,
    p95_latency_ms:pct(0.95),consecutive_failures:consecutive,
    total:checks.length};
}
async function resolvePublic(host,resolve=lookup){
  if(isIP(host))return [host];
  const records=await resolve(host,{all:true,verbatim:true})
    .catch(e=>bad(`DNS lookup failed for ${host}: ${e.code||e.message}`));
  const addresses=[...new Set(records.map(r=>r.address))];
  if(!addresses.length)bad(`DNS lookup returned no addresses for ${host}`);
  for(const ip of addresses)
    if(isPrivateIp(ip))
      bad(`${host} resolves to private/reserved address ${ip} — check blocked (SSRF guard)`);
  return addresses;
}
const pick=addrs=>addrs.find(a=>isIPv4(a))||addrs[0];
// One probe. Never throws for a down target: returns {status,latency_ms,
// detail}; throws only for invalid monitor definitions.
export async function probeMonitor(detail,{resolve=lookup,now=()=>Date.now(),tcpConnect=net.connect}={}){
  const started=now();
  const done=(status,extra={})=>({status,latency_ms:Math.max(0,now()-started),
    checked_at:new Date().toISOString(),region:detail.region,...extra});
  try{
    const addresses=await resolvePublic(detail.host,resolve);
    const ip=pick(addresses);
    if(detail.kind==="dns"){
      if(detail.expected_value&&!addresses.includes(detail.expected_value))
        return done("down",{ip,error:`expected ${detail.expected_value}, got ${addresses.join(", ")}`});
      return done("up",{ip,addresses:addresses.slice(0,8)});
    }
    if(detail.kind==="tcp"){
      return await new Promise(res=>{
        const sock=tcpConnect({host:ip,port:detail.port});
        sock.setTimeout(detail.timeout_ms);
        sock.once("connect",()=>{sock.end();res(done("up",{ip}));});
        sock.once("timeout",()=>{sock.destroy();
          res(done("down",{ip,error:`TCP connect timed out after ${detail.timeout_ms}ms`}));});
        sock.once("error",e=>res(done("down",{ip,error:`TCP ${e.code||e.message}`})));
      });
    }
    const u=new URL(detail.url),secure=u.protocol==="https:";
    return await new Promise(res=>{
      const req=(secure?https:http).request({
        host:ip,port:detail.port,path:u.pathname+u.search,method:"GET",
        servername:secure&&!isIP(detail.host)?detail.host:undefined,
        rejectUnauthorized:true,timeout:detail.timeout_ms,
        headers:{host:u.host,"user-agent":"Virgo-Uptime/1.0",accept:"*/*"}},
        resp=>{
          let body="",size=0;
          resp.on("data",chunk=>{size+=chunk.length;
            if(size<=65536)body+=chunk;});
          resp.on("end",()=>{
            const code=resp.statusCode;
            const okStatus=detail.expected_status?code===detail.expected_status:
              code>=200&&code<400;
            if(!okStatus)return res(done("down",{ip,status_code:code,
              error:`HTTP ${code}`+(detail.expected_status?
                ` (expected ${detail.expected_status})`:"")}));
            if(detail.keyword&&!body.includes(detail.keyword))
              return res(done("down",{ip,status_code:code,
                error:`keyword "${detail.keyword}" not found in first 64KB`}));
            res(done("up",{ip,status_code:code}));
          });
        });
      req.once("timeout",()=>{req.destroy();
        res(done("down",{ip,error:`HTTP timed out after ${detail.timeout_ms}ms`}));});
      req.once("error",e=>res(done("down",{ip,error:`HTTP ${e.code||e.message}`})));
      req.end();
    });
  }catch(e){
    return done("down",{error:e.public?e.message:String(e.code||e.message||e)});
  }
}
export function installUptime(app,{one,rows,allow,check,event}){
  const base="/api/operations/uptime";
  async function state(team){
    const monitors=await rows(
      "select * from uptime_monitors where team=$1 order by id desc limit 200",team)
      .catch(()=>[]);
    const checks=monitors.length?await rows(
      `select * from uptime_checks where team=$1 and monitor_id=any($2)
       order by checked_at desc limit 3000`,team,monitors.map(m=>m.id))
      .catch(()=>[]):[];
    const byId=new Map();
    for(const c of checks){
      const list=byId.get(Number(c.monitor_id))||[];
      list.push({status:c.status,latency_ms:c.latency_ms,source:c.source,
        detail:c.detail,checked_at:c.checked_at});
      byId.set(Number(c.monitor_id),list);
    }
    const list=monitors.map(m=>{
      const history=byId.get(Number(m.id))||[];
      const last=history[0]||null;
      return {id:Number(m.id),name:m.name,status:m.status,detail:m.detail,
        last,stats:uptimeStats(history),
        spark:history.slice(0,30).reverse().map(c=>c.status),
        history:history.slice(0,12),
        created_at:m.created_at,updated_at:m.updated_at};
    });
    const active=list.filter(m=>m.status==="active");
    const pcts=active.map(m=>m.stats.d7.uptime_pct).filter(v=>v!=null);
    return {monitors:list,regions:REGIONS,admin:false,
      summary:{total:active.length,
        up:active.filter(m=>m.last?.status==="up").length,
        down:active.filter(m=>m.last?.status==="down").length,
        unknown:active.filter(m=>!m.last).length,
        paused:list.filter(m=>m.status==="paused").length,
        avg_uptime_7d:pcts.length?
          Math.round(pcts.reduce((a,b)=>a+b,0)/pcts.length*100)/100:null,
        regions:[...new Set(active.map(m=>m.detail.region))].length}};
  }
  async function record(team,monitor,result,source="live"){
    await one(`insert into uptime_checks(team,monitor_id,status,latency_ms,source,detail)
      values($1,$2,$3,$4,$5,$6) returning id`,team,monitor.id,result.status,
      result.latency_ms,source,JSON.stringify({
        region:result.region||monitor.detail.region,ip:result.ip||null,
        status_code:result.status_code||null,error:result.error||null,note:result.note||null,
        addresses:result.addresses||null}));
    const history=await rows(
      `select status,latency_ms,checked_at from uptime_checks
       where monitor_id=$1 order by checked_at desc limit 50`,monitor.id);
    const stats=uptimeStats(history.map(c=>({...c,
      checked_at:new Date(c.checked_at).toISOString()})));
    const key="uptime:"+monitor.id;
    let incident=0,resolved=0;
    if(result.status==="down"&&
       stats.consecutive_failures>=monitor.detail.failure_threshold){
      const existing=await one(
        `select id from security_incidents where team=$1 and group_key=$2
         and status not in ('resolved','closed')`,team,key).catch(()=>null);
      if(!existing){
        const ins=await one(`insert into security_incidents(team,group_key,source,title,severity,summary,first_seen,last_seen,occurrence_count)
          values($1,$2,'uptime',$3,$4,$5,now(),now(),1) returning id`,team,key,
          `Uptime check failing: ${monitor.name}`,
          monitor.detail.criticality==="critical"?"critical":
            monitor.detail.criticality==="low"?"medium":"high",
          `${monitor.detail.kind.toUpperCase()} ${monitor.detail.target} `+
          `(region ${monitor.detail.region}) failed `+
          `${many(stats.consecutive_failures, "consecutive check(s)")}: `+
          `${result.error||"down"}. Owner: ${monitor.detail.owner||"unassigned"}. `+
          `See Operations → Uptime.`).catch(()=>null);
        incident=ins?1:0;
      }
    }
    if(result.status==="up"){
      const open=await rows(
        `select id,status,assigned_to from security_incidents where team=$1
         and group_key=$2 and status not in ('resolved','closed')`,team,key)
        .catch(()=>[]);
      for(const inc of open){
        if(inc.status!=="open"||inc.assigned_to)continue; // staff-owned
        const upd=await one(`update security_incidents set status='resolved',
          resolved_at=now(),last_seen=now(),next_escalation_at=null,
          resolution='Auto-resolved by uptime check (recovered)',updated_at=now()
          where id=$1 returning id`,inc.id).catch(()=>null);
        if(upd)resolved++;
      }
    }
    return {incident,resolved,stats};
  }
  async function runCheck(team,monitor){
    const result=await probeMonitor(monitor.detail);
    const outcome=await record(team,monitor,result,"live");
    await one("update uptime_monitors set updated_at=now() where id=$1 returning id",
      monitor.id).catch(()=>null);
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
      const detail=validateMonitor(req.body.monitor||req.body);
      const dup=await one(`select id from uptime_monitors where team=$1
        and status!='archived' and detail->>'kind'=$2 and detail->>'target'=$3
        and detail->>'region'=$4`,team,detail.kind,detail.target,detail.region)
        .catch(()=>null);
      check(!dup,"That target is already monitored from this region",400);
      await one(`insert into uptime_monitors(team,name,status,detail,created_by)
        values($1,$2,'active',$3,$4) returning *`,team,detail.name,
        JSON.stringify(detail),req.user.id);
      await event(req,"Operations",
        `Uptime monitor "${detail.name}" created: ${detail.kind} ${detail.target} `+
        `(${detail.region}, every ${detail.interval_minutes}m, `+
        `incident after ${many(detail.failure_threshold, "failure(s)")})`);
      return res.status(201).json({...await state(team),
        admin:req.user.role==="admin"});
    }
    if(action==="sample"){
      const samples=[
        {name:"Example site",kind:"http",target:"https://example.com/",
         region:"ap-southeast",owner:"ops",criticality:"high"},
        {name:"Example DNS",kind:"dns",target:"example.com",
         region:"eu-west",owner:"ops",criticality:"medium"},
        {name:"Example HTTPS port",kind:"tcp",target:"example.com:443",
         region:"us-east",owner:"ops",criticality:"medium"}];
      let created=0;
      for(const s of samples){
        const detail=validateMonitor(s);
        const dup=await one(`select id from uptime_monitors where team=$1
          and status!='archived' and detail->>'target'=$2 and detail->>'region'=$3`,
          team,detail.target,detail.region).catch(()=>null);
        if(dup)continue;
        await one(`insert into uptime_monitors(team,name,status,detail,created_by)
          values($1,$2,'active',$3,$4) returning *`,team,detail.name,
          JSON.stringify(detail),req.user.id);
        created++;
      }
      await event(req,"Operations",`Sample uptime monitors loaded (${created} created)`);
      return reply({created});
    }
    if(action==="check_all"){
      const list=await rows(`select * from uptime_monitors where team=$1
        and status='active' order by id limit 50`,team);
      let up=0,down=0,incidents=0,resolved=0;
      for(let i=0;i<list.length;i+=5){
        const batch=await Promise.all(list.slice(i,i+5).map(m=>runCheck(team,m)));
        for(const r of batch){
          if(r.result.status==="up")up++;else down++;
          incidents+=r.incident;resolved+=r.resolved;
        }
      }
      await event(req,"Operations",
        `Uptime sweep: ${up} up, ${down} down, ${many(incidents, "incident(s)")} raised, `+
        `${resolved} auto-resolved`);
      return reply({ok:true,up,down,incidents_created:incidents,resolved});
    }
    const row=await one("select * from uptime_monitors where team=$1 and id=$2",
      team,Number(req.body?.id)||0);
    check(row,"Monitor not found",404);
    if(action==="check"){
      check(row.status==="active","Paused/archived monitors are not checked",400);
      const {result,incident,resolved}=await runCheck(team,row);
      await event(req,"Operations",
        `Uptime check ${row.name}: ${result.status} in ${result.latency_ms}ms`+
        (result.error?` (${result.error})`:"")+
        (incident?", incident raised":"")+(resolved?", incident auto-resolved":""));
      return reply({ok:true,check:result,incidents_created:incident,resolved});
    }
    if(action==="record"){
      // Operator-recorded result for endpoints Virgo cannot reach
      // (private networks, mTLS): labelled manual, never presented as live.
      const status=req.body.status==="down"?"down":"up";
      const result={status,region:row.detail.region,
        latency_ms:Math.round(num(req.body.latency_ms,0,600000,0))||null,
        error:status==="down"?(str(req.body.note,300)||"operator-recorded down"):null,
        note:str(req.body.note,300)||null};
      const {incident,resolved}=await record(team,row,result,"manual");
      await event(req,"Operations",
        `Manual uptime result recorded for ${row.name}: ${status}`);
      return reply({ok:true,incidents_created:incident,resolved});
    }
    if(action==="pause"||action==="resume"){
      check(row.status!=="archived","Archived monitors cannot be paused/resumed",400);
      await one("update uptime_monitors set status=$1,updated_at=now() where id=$2 returning *",
        action==="pause"?"paused":"active",row.id);
      await event(req,"Operations",
        `Uptime monitor "${row.name}" ${action==="pause"?"paused":"resumed"}`);
      return reply();
    }
    if(action==="archive"||action==="restore"){
      check(req.user.role==="admin","Administrator access required",403);
      await one("update uptime_monitors set status=$1,updated_at=now() where id=$2 returning *",
        action==="archive"?"archived":"active",row.id);
      await event(req,"Operations",
        `Uptime monitor "${row.name}" ${action==="archive"?"archived":"restored"}`);
      return reply();
    }
    bad("Invalid action");
  });
  // Background scheduler: every minute, run monitors whose interval has
  // elapsed since their last check (cap 50/run, 5 concurrent). Paused
  // and archived monitors are skipped. Multi-replica deployments may
  // double-check; history records each run either way.
  let running=false;
  const timer=setInterval(async()=>{
    if(running)return;running=true;
    try{
      const due=await rows(`select m.* from uptime_monitors m
        left join lateral (select max(checked_at) as last_at from uptime_checks
          where monitor_id=m.id) c on true
        where m.status='active' and (c.last_at is null or
          c.last_at < now() - (m.detail->>'interval_minutes')::int * interval '1 minute')
        order by m.id limit 50`).catch(()=>[]);
      for(let i=0;i<due.length;i+=5)
        await Promise.all(due.slice(i,i+5).map(m=>runCheck(m.team,m).catch(()=>null)));
    }finally{running=false;}
  },60000);
  timer.unref?.();
  return {stop:()=>clearInterval(timer)};
}
