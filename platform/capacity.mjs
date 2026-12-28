// Capacity forecasting (Operations → Capacity): ingest metric history
// as CSV or a Prometheus snapshot (query_range / instant JSON or
// exposition text), forecast exhaustion with a linear trend plus
// day-of-week seasonality, and derive HPA/VPA autoscaling advice.
// Virgo only advises — it never scales, resizes or touches a cluster.
import { many } from "./text.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const DAY=864e5, r2=n=>Math.round(n*100)/100;
function ts(v){ // epoch s/ms or ISO -> ms
  const n=Number(v); if(Number.isFinite(n)&&n>0)return n<1e12?n*1000:n;
  const d=Date.parse(v); return Number.isFinite(d)?d:null;
}
export function parseSeries(input){
  if(typeof input!=="string"||!input.trim())bad("Paste metrics CSV or a Prometheus snapshot");
  if(input.length>500000)bad("Metrics too large (500 KB max) — narrow the range or step");
  const s=input.trim(), groups=new Map();
  const add=(resource,metric,t,value,capacity)=>{
    if(t==null||!Number.isFinite(value))return;
    const key=resource+"\n"+metric;
    if(!groups.has(key))groups.set(key,{resource,metric,capacity:capacity||null,points:[]});
    const g=groups.get(key); if(capacity)g.capacity=capacity;
    g.points.push({t,value});
  };
  if(s.startsWith("{")||s.startsWith("[")){ // Prometheus JSON
    let j; try{j=JSON.parse(s);}catch{bad("Invalid JSON snapshot");}
    const result=j?.data?.result||j?.result||(Array.isArray(j)?j:null);
    if(!Array.isArray(result))bad("Prometheus JSON needs data.result[] (query_range or instant query)");
    for(const r of result.slice(0,200)){
      const m=r.metric||{}, name=m.__name__||r.metric_name||"value";
      const resource=m.instance||m.pod||m.deployment||m.node||m.job||"default";
      const cap=Number(m.capacity)||null;
      for(const [t,v] of (r.values||(r.value?[r.value]:[])))add(resource,name,ts(t),Number(v),cap);
    }
  } else if(/^[a-zA-Z_:][\w:]*(\{[^}]*\})?\s+[\d.eE+-]+/m.test(s)&&!/,/.test(s.split("\n")[0])){ // exposition text
    for(const line of s.split(/\r?\n/)){
      const m=line.match(/^([\w:]+)(\{([^}]*)\})?\s+([\d.eE+-]+)(?:\s+(\d+))?/); if(!m)continue;
      const labels=Object.fromEntries([...(m[3]||"").matchAll(/(\w+)="([^"]*)"/g)].map(x=>[x[1],x[2]]));
      add(labels.instance||labels.pod||labels.node||labels.job||"default",m[1],
        m[5]?ts(m[5]):Date.now(),Number(m[4]),Number(labels.capacity)||null);
    }
  } else { // CSV: timestamp,resource,metric,value[,capacity]
    const lines=s.split(/\r?\n/).filter(l=>l.trim()); if(lines.length<2)bad("CSV needs a header and at least one row");
    const head=lines[0].toLowerCase().split(",").map(h=>h.trim());
    const col=n=>head.findIndex(h=>n.includes(h));
    const ci={t:col(["timestamp","time","date","ts"]),r:col(["resource","instance","pod","node","service","deployment"]),
      m:col(["metric","name"]),v:col(["value","utilization","usage","percent"]),c:col(["capacity","limit","max","total"])};
    if(ci.t<0||ci.v<0)bad("CSV header needs timestamp and value columns (resource, metric, capacity optional)");
    for(const line of lines.slice(1,10001)){
      const p=line.split(",").map(x=>x.trim());
      add(ci.r>=0?p[ci.r]||"default":"default",ci.m>=0?p[ci.m]||"value":"value",
        ts(p[ci.t]),Number(p[ci.v]),ci.c>=0?Number(p[ci.c])||null:null);
    }
  }
  const series=[...groups.values()].map(g=>({...g,
    points:g.points.sort((a,b)=>a.t-b.t).filter((p,i,a)=>!i||p.t!==a[i-1].t).slice(-2000)}))
    .filter(g=>g.points.length);
  if(!series.length)bad("No metric points found — check the format");
  return series;
}
export function forecast(points,capacity){
  const pts=[...points].sort((a,b)=>a.t-b.t), n=pts.length;
  const t0=pts[0].t, xs=pts.map(p=>(p.t-t0)/DAY), ys=pts.map(p=>p.value);
  const mx=xs.reduce((a,b)=>a+b,0)/n, my=ys.reduce((a,b)=>a+b,0)/n;
  const den=xs.reduce((a,x)=>a+(x-mx)**2,0);
  const slope=den?xs.reduce((a,x,i)=>a+(x-mx)*(ys[i]-my),0)/den:0; // per day
  const intercept=my-slope*mx;
  const ssTot=ys.reduce((a,y)=>a+(y-my)**2,0);
  const ssRes=ys.reduce((a,y,i)=>a+(y-(intercept+slope*xs[i]))**2,0);
  const r2v=ssTot?Math.max(0,1-ssRes/ssTot):0;
  const current=ys[n-1], cap=capacity||(Math.max(...ys)<=100?100:null);
  // Day-of-week seasonality on detrended residuals (>=14d span).
  let seasonal=null;
  if(xs[n-1]>=14&&n>=14){
    const byDow=Array.from({length:7},()=>[]);
    pts.forEach((p,i)=>byDow[new Date(p.t).getUTCDay()].push(ys[i]-(intercept+slope*xs[i])));
    const means=byDow.map(a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0);
    const peak=Math.max(...means), trough=Math.min(...means);
    if(peak-trough>0)seasonal={peak_dow:means.indexOf(peak),trough_dow:means.indexOf(trough),
      amplitude:r2(peak-trough),index:means.map(r2)};
  }
  let days=null,exhaustion=null;
  if(cap&&slope>0){
    const xHit=(cap-intercept)/slope, xNow=xs[n-1];
    days=Math.max(0,Math.round(xHit-xNow));
    exhaustion=new Date(t0+xHit*DAY).toISOString();
  }
  const headroom=cap?r2((cap-current)/cap*100):null;
  const status=!cap?"unknown":current>=cap||days!=null&&days<=7||headroom<10?"critical":
    days!=null&&days<=30||headroom<20?"warning":days!=null&&days<=90||headroom<35?"watch":"ok";
  const horizon=[7,30,90].map(d=>({days:d,
    value:r2(intercept+slope*(xs[n-1]+d)+(seasonal?seasonal.index[new Date(pts[n-1].t+d*DAY).getUTCDay()]:0))}));
  const sorted=[...ys].sort((a,b)=>a-b);
  const p95=sorted[Math.min(n-1,Math.floor(n*0.95))];
  return {points:n,span_days:r2(xs[n-1]),current:r2(current),capacity:cap,
    slope_per_day:r2(slope),r2:r2(r2v),confidence:n>=14&&r2v>=0.6?"high":n>=7&&r2v>=0.3?"medium":"low",
    headroom_percent:headroom,days_to_exhaustion:days,exhaustion_date:exhaustion,
    status,seasonal,horizon,p95:r2(p95),max:r2(Math.max(...ys)),mean:r2(my)};
}
export function autoscalingAdvice(series,f,opts={}){
  const metric=series.metric.toLowerCase(), out=[];
  const isCpu=/cpu/.test(metric), isMem=/mem|memory|ram/.test(metric);
  const name=(series.resource||"app").replace(/[^a-z0-9-]/gi,"-").toLowerCase().slice(0,40)||"app";
  if(isCpu||isMem){
    const target=opts.target_percent||70, replicas=Math.max(1,opts.replicas||1);
    const util=f.capacity?f.current/f.capacity*100:f.current;
    const rec=Math.max(1,Math.ceil(replicas*util/target));
    out.push({kind:"HPA",title:`HorizontalPodAutoscaler for ${name}`,
      detail:`Current ${r2(util)}% of capacity at ${replicas} replica${replicas===1?"":"s"}; target ${target}% → ${rec} replica${rec===1?"":"s"} now, scale to ${Math.max(rec*2,rec+2)} max for headroom.`,
      yaml:["apiVersion: autoscaling/v2","kind: HorizontalPodAutoscaler","metadata:",
        `  name: ${name}`,"spec:","  scaleTargetRef:","    apiVersion: apps/v1",
        "    kind: Deployment",`    name: ${name}`,`  minReplicas: ${Math.max(1,Math.floor(rec/2))}`,
        `  maxReplicas: ${Math.max(rec*2,rec+2)}`,"  metrics:","  - type: Resource","    resource:",
        `      name: ${isCpu?"cpu":"memory"}`,"      target:","        type: Utilization",
        `        averageUtilization: ${target}`].join("\n")});
    const req=r2(f.p95*1.15), lim=r2(f.max*1.25);
    out.push({kind:"VPA",title:`VerticalPodAutoscaler sizing for ${name}`,
      detail:`p95 ${f.p95} → request ${req} (p95 +15%); max ${f.max} → limit ${lim} (max +25%). Review before applying; VPA restarts pods in Auto mode.`,
      yaml:["apiVersion: autoscaling.k8s.io/v1","kind: VerticalPodAutoscaler","metadata:",
        `  name: ${name}`,"spec:","  targetRef:","    apiVersion: apps/v1","    kind: Deployment",
        `    name: ${name}`,"  updatePolicy:","    updateMode: \"Off\"  # recommendation only",
        "  resourcePolicy:","    containerPolicies:","    - containerName: \"*\"",
        `      minAllowed: { ${isCpu?"cpu":"memory"}: \"${req}\" }`,
        `      maxAllowed: { ${isCpu?"cpu":"memory"}: \"${lim}\" }`].join("\n")});
  }
  if(f.status==="critical"||f.status==="warning")
    out.push({kind:"headroom",title:`Headroom alert: ${series.resource} ${series.metric}`,
      detail:`${f.headroom_percent}% headroom${f.days_to_exhaustion!=null?`, exhaustion in ~${f.days_to_exhaustion} day${f.days_to_exhaustion===1?"":"s"} (${String(f.exhaustion_date).slice(0,10)})`:""} at current trend ${f.slope_per_day}/day. Plan capacity before the ${f.status} window closes.`,
      yaml:null});
  if(!out.length)out.push({kind:"info",title:`${series.resource} ${series.metric} has healthy headroom`,
    detail:`${f.headroom_percent??"—"}% headroom, trend ${f.slope_per_day}/day (${f.confidence} confidence). Re-ingest weekly to keep the forecast honest.`,yaml:null});
  return out;
}
export function analyze(input,opts={}){
  const series=parseSeries(input).map(g=>{
    const f=forecast(g.points,opts.capacity||g.capacity);
    return {resource:g.resource,metric:g.metric,points:g.points,forecast:f,
      advice:autoscalingAdvice(g,f,opts)};
  });
  const rank={critical:0,warning:1,watch:2,ok:3,unknown:4};
  series.sort((a,b)=>rank[a.forecast.status]-rank[b.forecast.status]);
  const summary={series:series.length,
    critical:series.filter(s=>s.forecast.status==="critical").length,
    warning:series.filter(s=>s.forecast.status==="warning").length,
    watch:series.filter(s=>s.forecast.status==="watch").length,
    soonest_days:series.reduce((m,s)=>s.forecast.days_to_exhaustion!=null&&(m==null||s.forecast.days_to_exhaustion<m)?s.forecast.days_to_exhaustion:m,null)};
  return {series,summary};
}
const pub=r=>({id:Number(r.id),name:r.name,source:r.source,summary:r.summary,
  series:r.series,created_at:r.created_at});
export function installCapacity(app,{one,rows,allow,check,event}){
  const base="/api/operations/capacity";
  async function state(team){
    const list=await rows("select * from capacity_snapshots where team=$1 order by id desc limit 20",team).catch(()=>[]);
    return {snapshots:list.map(pub)};
  }
  app.get(base,allow("Operations"),async(req,res)=>res.json(await state(req.user.team)));
  app.post(base,allow("Operations"),async(req,res)=>{
    const action=req.body?.action;
    if(action==="ingest"){
      const name=String(req.body.name||"Capacity snapshot").trim().slice(0,120)||"Capacity snapshot";
      const result=analyze(req.body.input,{capacity:Number(req.body.capacity)||null,
        replicas:Number(req.body.replicas)||null,target_percent:Number(req.body.target_percent)||null});
      const slim=result.series.map(s=>({...s,points:s.points.slice(-200)}));
      const row=await one(`insert into capacity_snapshots(team,name,source,summary,series,created_by)
        values($1,$2,$3,$4,$5,$6) returning *`,req.user.team,name,
        String(req.body.source||"paste").slice(0,40),JSON.stringify(result.summary),
        JSON.stringify(slim),req.user.id);
      await event(req,"Operations",`Capacity ingest "${name}": ${result.summary.series} series, ${result.summary.critical} critical, ${result.summary.warning} warning`);
      return res.status(201).json({snapshot:pub(row),...(await state(req.user.team))});
    }
    if(action==="alerts"){
      check(req.user.role==="admin","Administrator access required",403);
      const latest=await one("select * from capacity_snapshots where team=$1 order by id desc limit 1",req.user.team);
      check(latest,"Ingest metrics first",400);
      let created=0,existing=0;
      for(const s of latest.series||[]){
        if(!["critical","warning"].includes(s.forecast?.status))continue;
        const key=`capacity:${s.resource}:${s.metric}`;
        const dup=await one("select id from security_incidents where team=$1 and group_key=$2 and status not in ('resolved','closed')",req.user.team,key).catch(()=>null);
        if(dup){existing++;continue;}
        await one(`insert into security_incidents(team,group_key,source,title,severity,summary,first_seen,last_seen,occurrence_count)
          values($1,$2,'capacity',$3,$4,$5,now(),now(),1) returning id`,req.user.team,key,
          `Capacity ${s.forecast.status}: ${s.resource} ${s.metric}`,
          s.forecast.status==="critical"?"high":"medium",
          `${s.forecast.headroom_percent}% headroom, trend ${s.forecast.slope_per_day}/day${s.forecast.days_to_exhaustion!=null?`, exhaustion in ~${s.forecast.days_to_exhaustion} days`:""}. See Operations → Capacity.`);
        created++;
      }
      await event(req,"Operations",`Capacity headroom alerts: ${many(created, "incident(s)")} created, ${existing} already open`);
      return res.json({created,existing,...(await state(req.user.team))});
    }
    bad("Invalid action");
  });
}
