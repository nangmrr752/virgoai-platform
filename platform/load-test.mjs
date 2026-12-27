// Load test harness (Admin -> Load test). Safe, bounded, local only:
// fixed read-only targets on this server's own loopback interface,
// hard caps on requests/concurrency/rate/duration, administrator only,
// one run at a time. Arbitrary URLs are refused — this is a capacity
// check for your own deployment, never a tool to load someone else's.
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
export const LOAD_CAPS={requests:500,concurrency:20,rps:50,
 duration_ms:30000,timeout_ms:5000};
export const LOAD_SCENARIOS=[
 {key:"health",label:"Health endpoint",path:"/health/ready",auth:false,
  detail:"GET /health/ready — process + database readiness."},
 {key:"state",label:"Session state API",path:"/api/state",auth:true,
  detail:"GET /api/state with your session — the shell's main payload."},
 {key:"shell",label:"App shell / docs entry",path:"/",auth:false,
  detail:"GET / — static shell (gzip + cache headers)."},
 {key:"executors",label:"Executor registry API",
  path:"/api/operations/computer-agent",auth:true,
  detail:"GET computer-agent registry — executor targets and proof labels (read only, nothing dispatched)."},
 {key:"vendor",label:"Vendor validation API",
  path:"/api/operations/vendor-validation",auth:true,
  detail:"GET vendor-validation state — targets and proof labels (read only, no vendor probed)."}];
export function normalizeLoadInput(input={}){
 if(input.url||input.target_url||input.host)
  bad("arbitrary targets are refused; load tests run only against this server's fixed local scenarios");
 const scenario=LOAD_SCENARIOS.find(s=>s.key===String(input.scenario||"health"));
 if(!scenario)bad(`scenario must be one of ${LOAD_SCENARIOS.map(s=>s.key).join(", ")}`);
 const num=(v,d,min,max,name)=>{
  const n=Number(v??d);
  if(!Number.isFinite(n)||n<min||n>max)
   bad(`${name} must be between ${min} and ${max}`);
  return Math.floor(n);};
 const requests=num(input.requests,60,1,LOAD_CAPS.requests,"requests");
 const concurrency=num(input.concurrency,5,1,LOAD_CAPS.concurrency,"concurrency");
 const rps=num(input.rps,20,1,LOAD_CAPS.rps,"rps");
 const p95=num(input.p95_ms,1000,10,30000,"p95_ms");
 const err=num(input.error_rate_pct,1,0,100,"error_rate_pct");
 if(requests/rps*1000>LOAD_CAPS.duration_ms)
  bad(`run would exceed ${LOAD_CAPS.duration_ms/1000}s at ${rps} rps; raise rps or lower requests`);
 return {scenario:scenario.key,path:scenario.path,auth:scenario.auth,
  requests,concurrency,rps,
  thresholds:{p95_ms:p95,error_rate_pct:err}};}
export function percentile(sorted,p){
 if(!sorted.length)return 0;
 const i=Math.min(sorted.length-1,
  Math.max(0,Math.ceil(p/100*sorted.length)-1));
 return Math.round(sorted[i]*10)/10;}
export function summarizeLoad(samples,elapsedMs,thresholds){
 const lat=samples.map(s=>s.ms).sort((a,b)=>a-b);
 const errors=samples.filter(s=>s.status>=400||s.status===0).length;
 const statuses={};
 for(const s of samples)statuses[s.status]=(statuses[s.status]||0)+1;
 const bytes=samples.reduce((a,s)=>a+(s.bytes||0),0);
 const metrics={requests:samples.length,errors,
  error_rate_pct:samples.length
   ?Math.round(errors/samples.length*1000)/10:0,
  elapsed_ms:Math.round(elapsedMs),
  rps:elapsedMs>0?Math.round(samples.length/(elapsedMs/1000)*10)/10:0,
  min_ms:percentile(lat,0),p50_ms:percentile(lat,50),
  p95_ms:percentile(lat,95),p99_ms:percentile(lat,99),
  max_ms:percentile(lat,100),
  avg_ms:lat.length?Math.round(lat.reduce((a,b)=>a+b,0)/lat.length*10)/10:0,
  bytes,statuses};
 const checks=[
  {key:"p95",label:`p95 <= ${thresholds.p95_ms} ms`,
   ok:metrics.p95_ms<=thresholds.p95_ms,detail:`${metrics.p95_ms} ms`},
  {key:"errors",label:`error rate <= ${thresholds.error_rate_pct}%`,
   ok:metrics.error_rate_pct<=thresholds.error_rate_pct,
   detail:`${metrics.error_rate_pct}% (${errors}/${samples.length})`},
  {key:"completed",label:"all requests completed",
   ok:samples.length>0&&samples.every(s=>s.status>0),
   detail:`${samples.filter(s=>s.status>0).length}/${samples.length}`}];
 return {metrics,checks,passed:checks.every(c=>c.ok)};}
export async function runLoadScenario(plan,{fetchImpl=fetch,cookie="",
 port=process.env.PORT||3080,now=()=>performance.now()}={}){
 const url=`http://127.0.0.1:${port}${plan.path}`;
 const samples=[];let next=0;const started=now();
 const interval=1000/plan.rps;let slot=started;
 async function worker(){
  while(next<plan.requests){
   const mine=next++;
   // Global rate gate: each request claims the next start slot.
   const wait=Math.max(0,slot-now());slot+=interval;
   if(wait)await new Promise(r=>setTimeout(r,wait));
   if(now()-started>LOAD_CAPS.duration_ms){
    samples.push({ms:0,status:0,bytes:0});continue;}
   const t0=now();
   try{
    const res=await fetchImpl(url,{method:"GET",redirect:"manual",
     headers:{accept:"application/json,text/html",
      ...(plan.auth&&cookie?{cookie}:{})},
     signal:AbortSignal.timeout(LOAD_CAPS.timeout_ms)});
    const body=await res.arrayBuffer();
    samples.push({ms:now()-t0,status:res.status,bytes:body.byteLength});
   }catch{samples.push({ms:now()-t0,status:0,bytes:0});}}}
 await Promise.all(Array.from(
  {length:Math.min(plan.concurrency,plan.requests)},worker));
 return summarizeLoad(samples,now()-started,plan.thresholds);}
export function loadReportMarkdown(run){
 const m=run.metrics||{},t=run.thresholds||{};
 return [`# Load test report — ${run.scenario}`,
  ``,`- Target: \`GET ${run.path}\` (this server, loopback only)`,
  `- Requests: ${m.requests} · concurrency ${run.concurrency} · rate cap ${run.rps} rps`,
  `- Elapsed: ${m.elapsed_ms} ms · achieved ${m.rps} rps · ${m.bytes} bytes`,
  `- Latency ms: min ${m.min_ms} · p50 ${m.p50_ms} · p95 ${m.p95_ms} · p99 ${m.p99_ms} · max ${m.max_ms} · avg ${m.avg_ms}`,
  `- Errors: ${m.errors} (${m.error_rate_pct}%) · statuses ${JSON.stringify(m.statuses||{})}`,
  `- Thresholds: p95 <= ${t.p95_ms} ms, error rate <= ${t.error_rate_pct}%`,
  `- Result: **${run.passed?"PASS":"FAIL"}**`,
  ``,`Local bounded harness only: fixed read-only targets on this`,
  `deployment. Not a production load test and not proof of capacity`,
  `under real user traffic, TLS, proxies or a production database.`]
  .join("\n");}
export async function loadState({rows},user){
 const runs=await rows(
  `select * from load_test_runs where team=$1 order by id desc limit 20`,
  user.team).catch(()=>[]);
 return {runs:runs.map(r=>({id:Number(r.id),scenario:r.scenario,
   path:r.path,requests:r.requests,concurrency:r.concurrency,rps:r.rps,
   thresholds:r.thresholds,metrics:r.metrics,checks:r.checks,
   passed:r.passed,report:loadReportMarkdown(r),
   created_at:r.created_at})),
  scenarios:LOAD_SCENARIOS,caps:LOAD_CAPS,
  admin:user.role==="admin",local_only:true};}
let running=false;
export function installLoadTest(app,{one,rows,allow,check,event}){
 const base="/api/operations/load-test";
 app.get(base,allow("Operations"),async(req,res)=>{
  res.json(await loadState({rows},req.user));});
 app.post(base,allow("Operations"),async(req,res)=>{
  check(req.user.role==="admin","Administrator required",403);
  const action=String(req.body?.action||"run");
  if(action==="delete"){
   await one("delete from load_test_runs where id=$1 and team=$2 returning id",
    Number(req.body?.id),req.user.team);
   await event?.(req,"Admin","Load test report deleted");
   return res.json(await loadState({rows},req.user));}
  if(action!=="run")bad("action must be run or delete");
  const plan=normalizeLoadInput(req.body||{});
  check(!running,"A load test is already running",409);
  running=true;
  try{
   const result=await runLoadScenario(plan,
    {cookie:req.headers.cookie||""});
   await one(`insert into load_test_runs
    (team,scenario,path,requests,concurrency,rps,thresholds,metrics,
     checks,passed,created_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
    req.user.team,plan.scenario,plan.path,plan.requests,
    plan.concurrency,plan.rps,JSON.stringify(plan.thresholds),
    JSON.stringify(result.metrics),JSON.stringify(result.checks),
    result.passed,req.user.id);
   await event?.(req,"Admin",
    `Load test ${plan.scenario} ${result.passed?"passed":"failed"} `+
    `(p95 ${result.metrics.p95_ms} ms, errors ${result.metrics.error_rate_pct}%)`);
  }finally{running=false;}
  res.json(await loadState({rows},req.user));});}
