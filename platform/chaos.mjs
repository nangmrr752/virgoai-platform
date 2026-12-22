// Chaos game days (Operations → Chaos): plan experiments with a
// hypothesis, bounded blast radius, guardrails and abort criteria;
// admin approval before scheduling; observation evidence scored after
// the run. Virgo plans and scores only — it never injects faults,
// kills pods, adds latency or touches production. Faults are run by
// humans with their own tooling (Chaos Mesh, Litmus, FIS, tabletop).
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const num=(v,lo,hi,dflt)=>{const n=Number(v);return Number.isFinite(n)?Math.min(hi,Math.max(lo,n)):dflt;};
export const TEMPLATES=[
 {kind:"pod-kill",title:"Pod kill",severity:2,blast:25,
  hypothesis:"Killing one replica causes no user-visible errors; traffic shifts and the replacement is ready within 2 minutes.",
  fault:"Delete one pod of the target deployment (external tooling)."},
 {kind:"latency",title:"Dependency latency",severity:2,blast:10,
  hypothesis:"Adding 500ms latency to one dependency keeps p95 within SLO via timeouts, retries and circuit breakers.",
  fault:"Inject 500ms delay on one dependency path (external tooling)."},
 {kind:"dependency-down",title:"Dependency outage",severity:3,blast:10,
  hypothesis:"Losing one downstream dependency degrades gracefully: cached/fallback responses, no cascading failures.",
  fault:"Block traffic to one dependency for the experiment window."},
 {kind:"cpu-pressure",title:"CPU pressure",severity:2,blast:25,
  hypothesis:"CPU saturation on one node triggers HPA scale-out before error rate moves.",
  fault:"Apply CPU stress to one node/pod (external tooling)."},
 {kind:"disk-pressure",title:"Disk pressure",severity:3,blast:10,
  hypothesis:"Disk filling toward 90% alerts early and log rotation/retention keeps the service up.",
  fault:"Fill disk on one node toward the alert threshold."},
 {kind:"packet-loss",title:"Packet loss",severity:2,blast:10,
  hypothesis:"10% packet loss on one AZ path is absorbed by retries without breaching the error budget.",
  fault:"Inject 10% packet loss on one network path."},
 {kind:"az-failure",title:"AZ failure (tabletop)",severity:4,blast:100,
  hypothesis:"Losing one availability zone keeps the service within SLO on remaining capacity.",
  fault:"Tabletop walkthrough first; live only with executive approval."},
 {kind:"cert-expiry",title:"Certificate expiry (tabletop)",severity:3,blast:100,
  hypothesis:"An expiring certificate is detected 14+ days ahead and rotation is a documented, rehearsed step.",
  fault:"Tabletop: simulate discovery of a certificate expiring in 48h."},
];
export const GUARDRAILS=[
 "Blast radius capped and scoped to named targets only",
 "Abort criteria wired to a live dashboard/alert before starting",
 "On-call and incident commander present for the whole window",
 "Rollback/stop step rehearsed and owned by a named person",
 "No concurrent deploys or freeze-window conflicts",
 "Customer comms draft ready if impact becomes visible",
 "Steady-state metrics captured before fault injection",
 "Automatic stop at the scheduled end time, success or not",
];
export function riskScore(plan){
  const t=TEMPLATES.find(x=>x.kind===plan.kind);
  let score=(t?t.severity:2)*10;
  const reasons=[`Fault severity ${t?t.severity:2}/4 (+${(t?t.severity:2)*10})`];
  const blast=num(plan.blast_percent,1,100,10);
  score+=Math.round(blast*0.3); reasons.push(`Blast radius ${blast}% (+${Math.round(blast*0.3)})`);
  if(plan.environment==="production"){score+=20;reasons.push("Production environment (+20)");}
  else reasons.push("Non-production environment (+0)");
  if(num(plan.duration_minutes,1,480,30)>60){score+=8;reasons.push("Duration over 60 minutes (+8)");}
  if(!str(plan.rollback)){score+=12;reasons.push("No rollback/stop step written (+12)");}
  if(!str(plan.abort_criteria)){score+=12;reasons.push("No abort criteria written (+12)");}
  if(!str(plan.owner)){score+=6;reasons.push("No named owner (+6)");}
  score=Math.min(100,score);
  return {score,gate:score>=70?"block":score>=40?"caution":"proceed",reasons};
}
export function validatePlan(input={}){
  const t=TEMPLATES.find(x=>x.kind===input.kind);
  const plan={
    kind:t?t.kind:"custom",
    title:str(input.title||t?.title||"Chaos experiment",120),
    service:str(input.service,120),
    environment:["production","staging","development"].includes(input.environment)?input.environment:"staging",
    hypothesis:str(input.hypothesis||t?.hypothesis,1000),
    fault:str(input.fault||t?.fault,1000),
    blast_percent:num(input.blast_percent,1,100,t?t.blast:10),
    duration_minutes:num(input.duration_minutes,5,480,30),
    abort_criteria:str(input.abort_criteria,1000),
    rollback:str(input.rollback,1000),
    owner:str(input.owner,120),
    scheduled_at:input.scheduled_at&&Number.isFinite(Date.parse(input.scheduled_at))
      ?new Date(input.scheduled_at).toISOString():null,
    guardrails:GUARDRAILS.map((label,i)=>({label,done:!!input.guardrails?.[i]?.done})),
  };
  if(!plan.service)bad("Name the target service");
  if(plan.hypothesis.length<20)bad("Write a testable hypothesis (20+ characters) — what should stay true?");
  if(!plan.fault)bad("Describe the fault to inject (run externally; Virgo never injects)");
  if(!plan.abort_criteria)bad("Abort criteria are required — what signal stops the experiment immediately?");
  if(!plan.rollback)bad("Rollback/stop step is required — how is the fault removed?");
  if(plan.environment==="production"&&plan.blast_percent>50)
    bad("Production blast radius is capped at 50% — split the experiment or use staging");
  plan.risk=riskScore(plan);
  plan.yaml=experimentYaml(plan);
  return plan;
}
export function experimentYaml(plan){
  const name=(plan.service||"app").replace(/[^a-z0-9-]/gi,"-").toLowerCase().slice(0,40)||"app";
  return ["# Draft for YOUR chaos tooling — Virgo never applies this.",
    "# Review blast radius, guardrails and abort criteria first.",
    "apiVersion: chaos-mesh.org/v1alpha1",
    `kind: ${plan.kind==="latency"||plan.kind==="packet-loss"?"NetworkChaos":
      plan.kind==="cpu-pressure"||plan.kind==="disk-pressure"?"StressChaos":"PodChaos"}`,
    "metadata:",`  name: virgo-${plan.kind}-${name}`,"spec:",
    "  selector:","    namespaces: [default]",
    "    labelSelectors:",`      app: ${name}`,
    `  mode: fixed-percent`,`  value: "${plan.blast_percent}"`,
    `  duration: "${plan.duration_minutes}m"`,
    `  # hypothesis: ${plan.hypothesis.slice(0,120)}`,
    `  # abort if: ${plan.abort_criteria.slice(0,120)}`].join("\n");
}
export function scoreResult(plan,obs={}){
  const errorRate=num(obs.error_rate_percent,0,100,null);
  const abortAt=num(obs.abort_error_rate_percent,0,100,null);
  const detection=num(obs.detection_minutes,0,10080,null);
  const recovery=num(obs.recovery_minutes,0,10080,null);
  const alerts=obs.alerts_fired===true;
  const aborted=obs.aborted===true;
  const guardrails=(plan.guardrails||[]).filter(g=>g.done).length;
  const guardTotal=(plan.guardrails||[]).length||GUARDRAILS.length;
  let score=0;const notes=[];
  if(obs.hypothesis_held===true){score+=40;notes.push("Hypothesis held (+40)");}
  else if(obs.hypothesis_held===false)notes.push("Hypothesis did NOT hold (+0) — that is a finding, file it");
  else notes.push("Hypothesis verdict missing (+0)");
  if(alerts){score+=15;notes.push("Alerts fired as expected (+15)");}
  else notes.push("No alert fired — detection gap (+0)");
  if(detection!=null){const p=detection<=5?15:detection<=15?10:detection<=30?5:0;
    score+=p;notes.push(`Detected in ${detection}m (+${p})`);}
  if(recovery!=null){const p=recovery<=plan.duration_minutes?15:recovery<=plan.duration_minutes*2?8:0;
    score+=p;notes.push(`Recovered in ${recovery}m (+${p})`);}
  const gp=Math.round(15*guardrails/guardTotal);score+=gp;
  notes.push(`Guardrails ${guardrails}/${guardTotal} confirmed (+${gp})`);
  if(aborted)notes.push("Experiment was aborted — guardrails worked if abort was clean");
  if(errorRate!=null&&abortAt!=null&&errorRate>abortAt&&!aborted)
    notes.push(`⚠ Error rate ${errorRate}% exceeded abort threshold ${abortAt}% without aborting`);
  return {score:Math.min(100,score),
    verdict:score>=80?"resilient":score>=55?"mostly-resilient":score>=30?"fragile":"critical-gap",
    notes,error_rate_percent:errorRate,detection_minutes:detection,
    recovery_minutes:recovery,alerts_fired:alerts,aborted,
    hypothesis_held:obs.hypothesis_held??null,
    observations:str(obs.observations,4000),
    follow_ups:str(obs.follow_ups,2000),completed_at:new Date().toISOString()};
}
export function parseEvidence(text){
  const s=str(text,20000);if(!s)bad("Paste observation evidence (metrics, alert timeline, notes)");
  const pick=(re)=>{const m=s.match(re);return m?Number(m[1]):null;};
  const secret=/password|secret|token|api[_-]?key/i;
  const clean=s.split(/\r?\n/).filter(l=>!secret.test(l)).join("\n").slice(0,4000);
  return {
    error_rate_percent:pick(/error(?:\s*rate)?[^0-9]{0,20}([\d.]+)\s*%/i),
    detection_minutes:pick(/detect(?:ed|ion)?[^0-9]{0,20}([\d.]+)\s*(?:m|min)/i),
    recovery_minutes:pick(/recover(?:ed|y)?[^0-9]{0,20}([\d.]+)\s*(?:m|min)/i),
    alerts_fired:/alert/i.test(s)&&/fired|firing|paged/i.test(s),
    aborted:/abort/i.test(s),
    observations:clean,
  };
}
const pub=r=>({id:Number(r.id),name:r.name,status:r.status,plan:r.plan,
  result:r.result,created_at:r.created_at,updated_at:r.updated_at});
export function installChaos(app,{one,rows,allow,check,event}){
  const base="/api/operations/chaos";
  async function state(team){
    const list=await rows("select * from chaos_experiments where team=$1 order by id desc limit 30",team).catch(()=>[]);
    const done=list.filter(r=>r.status==="completed"&&r.result?.score!=null);
    return {templates:TEMPLATES,guardrails:GUARDRAILS,experiments:list.map(pub),
      summary:{total:list.length,
        scheduled:list.filter(r=>["approved","scheduled"].includes(r.status)).length,
        completed:done.length,
        avg_score:done.length?Math.round(done.reduce((a,r)=>a+r.result.score,0)/done.length):null}};
  }
  async function get(team,id){
    const row=await one("select * from chaos_experiments where team=$1 and id=$2",team,Number(id)||0);
    check(row,"Experiment not found",404);return row;
  }
  async function save(row,status,plan,result){
    return one(`update chaos_experiments set status=$1,plan=$2,result=$3,updated_at=now()
      where id=$4 returning *`,status,JSON.stringify(plan??row.plan),
      JSON.stringify(result??row.result),row.id);
  }
  app.get(base,allow("Operations"),async(req,res)=>res.json(await state(req.user.team)));
  app.post(base,allow("Operations"),async(req,res)=>{
    const action=req.body?.action,team=req.user.team;
    if(action==="create"){
      const plan=validatePlan(req.body.plan||req.body);
      const row=await one(`insert into chaos_experiments(team,name,status,plan,created_by)
        values($1,$2,'pending_approval',$3,$4) returning *`,team,
        plan.title,JSON.stringify(plan),req.user.id);
      await event(req,"Operations",`Chaos plan "${plan.title}" (${plan.service}, ${plan.environment}, blast ${plan.blast_percent}%, risk ${plan.risk.score}/${plan.risk.gate}) awaiting approval`);
      return res.status(201).json({experiment:pub(row),...(await state(team))});
    }
    const row=await get(team,req.body?.id);
    if(action==="guardrail"){
      check(["pending_approval","approved","scheduled"].includes(row.status),"Guardrails lock once running",400);
      const plan={...row.plan,guardrails:(row.plan.guardrails||[]).map((g,i)=>
        i===Number(req.body.index)?{...g,done:!!req.body.done}:g)};
      await save(row,row.status,plan);
      return res.json(await state(team));
    }
    if(action==="approve"||action==="reject"){
      check(req.user.role==="admin","Administrator access required",403);
      check(row.status==="pending_approval","Only pending plans can be approved or rejected",400);
      const reason=str(req.body.reason,500);
      if(action==="reject")check(reason,"Rejection needs a written reason",400);
      if(action==="approve"&&row.plan.risk?.gate==="block")
        check(reason,"Block-gate approval needs a written reason",400);
      const plan={...row.plan,decision:{by:req.user.id,reason,at:new Date().toISOString()}};
      await save(row,action==="approve"?"approved":"rejected",plan);
      await event(req,"Operations",`Chaos plan "${row.name}" ${action==="approve"?"approved":"rejected"}${reason?`: ${reason}`:""}`);
      return res.json(await state(team));
    }
    if(action==="schedule"){
      check(row.status==="approved","Approve the plan before scheduling",400);
      const when=Date.parse(req.body.scheduled_at||"");
      check(Number.isFinite(when),"Pick a game-day date and time",400);
      const plan={...row.plan,scheduled_at:new Date(when).toISOString()};
      await save(row,"scheduled",plan);
      await event(req,"Operations",`Chaos game day "${row.name}" scheduled ${plan.scheduled_at}`);
      return res.json(await state(team));
    }
    if(action==="start"){
      check(["approved","scheduled"].includes(row.status),"Only approved/scheduled experiments can start",400);
      const missing=(row.plan.guardrails||[]).filter(g=>!g.done).length;
      check(!missing,`Confirm all guardrails first (${missing} remaining)`,400);
      const plan={...row.plan,started_at:new Date().toISOString()};
      await save(row,"running",plan);
      await event(req,"Operations",`Chaos experiment "${row.name}" started (fault run externally; Virgo injects nothing)`);
      return res.json(await state(team));
    }
    if(action==="complete"||action==="abort"){
      check(row.status==="running","Only a running experiment can complete or abort",400);
      const obs=req.body.evidence?{...parseEvidence(req.body.evidence),...req.body.observations}
        :(req.body.observations||{});
      if(action==="abort")obs.aborted=true;
      const result=scoreResult(row.plan,obs);
      await save(row,"completed",row.plan,result);
      await event(req,"Operations",`Chaos experiment "${row.name}" ${action==="abort"?"aborted":"completed"}: resilience ${result.score}/100 (${result.verdict})`);
      return res.json({result,...(await state(team))});
    }
    bad("Invalid action");
  });
}
