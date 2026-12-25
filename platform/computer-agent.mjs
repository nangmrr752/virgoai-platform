// NOCA-style computer-use foundation (Connect → Computer agents):
// Virgo-native, own implementation inspired by NVIDIA NOCA's five
// controls — separation of authority, observation-bound actions,
// reconciliation instead of replay, exact-call approvals and
// evidence-gated completion. Optional external executor contract only;
// no NVIDIA code is embedded and NO desktop/browser/terminal action is
// executed in this phase: observations are read-only (stub-proven) and
// approved calls are recorded approved_not_executed. See
// docs/computer-agent.md.
import { createHash } from "node:crypto";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=300)=>String(v??"").trim().slice(0,max);
export const SURFACES=["desktop","browser","terminal"];
export const TOOLS=["desktop.observe","browser.observe","terminal.observe",
  "desktop.click","browser.navigate","terminal.run_profile"];
const SECRET_RE=/(sk-[a-z0-9]{16,}|ghp_[a-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN|eyJ[a-z0-9_-]{20,}\.[a-z0-9_-]{10,}|password\s*[:=]\s*\S+|api[_-]?key\s*[:=]\s*\S+)/i;
export function redactText(v){
  return str(v,1000).replace(SECRET_RE,"[redacted]")
    .replace(/\b(token|secret|cookie|authorization)\s*[:=]\s*\S+/gi,"$1=[redacted]");
}
export function canonical(v){
  if(Array.isArray(v))return v.map(canonical);
  if(v&&typeof v==="object")
    return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
  return v;
}
export const hashOf=v=>createHash("sha256")
  .update(typeof v==="string"?v:JSON.stringify(canonical(v))).digest("hex");
export function exactCallHash({target_id,tool,args,observation_hash}){
  return hashOf({target_id:Number(target_id),tool,args:canonical(args||{}),
    observation_hash});
}
const HOST_RE=/^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;
export function validateTarget(input={}){
  for(const k of Object.keys(input))
    if(/password|secret|token|api_?key|private_?key/i.test(k)&&
      k!=="credential_ref")
      bad(`Field "${k}" looks like a credential — credentials stay host-side; store only a credential_ref label`);
  const name=str(input.name,160);
  if(!name)bad("Target name is required");
  const kind=str(input.kind,30)||"vm";
  if(!["vm","cloud_vm","physical","browser","terminal"].includes(kind))
    bad("Target kind must be vm, cloud_vm, physical, browser or terminal");
  const executor_kind=str(input.executor_kind,30)||"stub";
  if(!["stub","external_noca","custom"].includes(executor_kind))
    bad("Executor must be stub, external_noca or custom");
  const account_privilege=str(input.account_privilege,30)||"least";
  if(!["least","standard","admin"].includes(account_privilege))
    bad("Account privilege must be least, standard or admin");
  let egress=input.egress_allowlist;
  if(typeof egress==="string")
    egress=egress.split(/[\s,]+/).filter(Boolean);
  egress=[...new Set((Array.isArray(egress)?egress:[])
    .map(h=>str(h,253).toLowerCase()).filter(Boolean))].slice(0,50);
  for(const h of egress){
    if(h.includes("*"))bad("Egress allowlist cannot contain wildcards");
    if(!HOST_RE.test(h))bad(`Egress host "${h}" is not a valid hostname`);
  }
  const endpoint_host=str(input.endpoint_host,253).toLowerCase();
  if(endpoint_host&&!HOST_RE.test(endpoint_host))
    bad("Endpoint host is not a valid hostname");
  if(endpoint_host&&egress.length&&!egress.includes(endpoint_host))
    bad("Single-target rule: endpoint host must be in the egress allowlist");
  const image_digest=str(input.image_digest,200).toLowerCase();
  if(image_digest&&!/^sha256:[0-9a-f]{64}$/.test(image_digest))
    bad("Image digest must look like sha256:<64 hex>");
  const signature_status=str(input.signature_status,30)||
    (image_digest?"unverified":"unsigned");
  if(!["verified","unverified","unsigned"].includes(signature_status))
    bad("Signature status must be verified, unverified or unsigned");
  if(signature_status==="verified"&&!image_digest)
    bad("Verified provenance needs an image digest");
  const credential_ref=str(input.credential_ref,160);
  if(SECRET_RE.test(credential_ref)||credential_ref.length>80&&
    /^[a-z0-9+/=_-]{40,}$/i.test(credential_ref))
    bad("credential_ref must be a label, never a secret value");
  const warnings=[];
  if(account_privilege==="admin")
    warnings.push("Admin target account: the agent inherits its full permissions — use an isolated VM and least-privilege account");
  if(executor_kind!=="stub"&&signature_status!=="verified")
    warnings.push("External executor image is not signature-verified");
  if(!egress.length)
    warnings.push("No egress allowlist declared yet");
  return {name,kind,os:str(input.os,120),
    environment:str(input.environment,60)||"lab",
    owner:str(input.owner,120),account_privilege,executor_kind,
    endpoint_host,egress_allowlist:egress,single_target:true,
    credential_mode:"host_mediated",credential_ref,image_digest,
    signature_status,signer:str(input.signer,160),warnings};
}
export function validateRequirements(input){
  const list=(Array.isArray(input)?input:
    String(input??"").split(/\r?\n/)).map(r=>str(r,300)).filter(Boolean);
  if(!list.length)bad("At least one typed requirement is required");
  if(list.length>20)bad("At most 20 requirements per task");
  return [...new Set(list)];
}
export function stubObservation(target,surface,version){
  const views={
    desktop:`Desktop on ${target.name}: login screen idle, no window focused (stub, read-only)`,
    browser:`Browser on ${target.name}: about:blank, 1 tab, no navigation performed (stub, read-only)`,
    terminal:`Terminal on ${target.name}: shell prompt ready, no command run (stub, read-only)`};
  const summary=views[surface]||views.desktop;
  return {surface,version,summary,
    hash:hashOf({target:target.name,surface,version,summary}),
    detail:{read_only:true,executed:false,source:"stub",
      credential_in_sandbox:false}};
}
// Evidence-gated completion: every requirement needs a pass citation to a
// recorded observation, and no unresolved (proposed/approved/unknown) call
// may remain. Unknown outcomes must be reconciled, never replayed.
export function assessCompletion({requirements=[],evidence=[],calls=[]}){
  const unresolved=calls.filter(c=>
    ["proposed","approved_not_executed","unknown"].includes(c.status));
  const byReq=new Map(evidence.map(e=>[e.requirement,e]));
  const missing=requirements.filter(r=>{
    const e=byReq.get(r);
    return !e||e.verdict!=="pass"||!e.citation;});
  return {complete:!missing.length&&!unresolved.length,missing,
    unresolved:unresolved.map(c=>({id:c.id,tool:c.tool,status:c.status}))};
}
export function installComputerAgent(app,{one,rows,allow,check,event}){
  const base="/api/operations/computer-agent";
  const pubTarget=t=>({...t,id:Number(t.id),
    egress_allowlist:t.egress_allowlist||[],
    warnings:t.detail?.warnings||[]});
  const pubTask=t=>({...t,id:Number(t.id),target_id:Number(t.target_id)});
  const pubObs=o=>({...o,id:Number(o.id),task_id:Number(o.task_id),
    target_id:Number(o.target_id),ref:`[O${o.id}]`});
  const pubCall=c=>({...c,id:Number(c.id),task_id:Number(c.task_id),
    observation_id:Number(c.observation_id)});
  async function state(team){
    const [targets,tasks,observations,calls,evidence]=await Promise.all([
      rows("select * from computer_targets where team=$1 order by id desc limit 50",team).catch(()=>[]),
      rows("select * from computer_tasks where team=$1 order by id desc limit 50",team).catch(()=>[]),
      rows("select * from computer_observations where team=$1 order by id desc limit 100",team).catch(()=>[]),
      rows("select * from computer_calls where team=$1 order by id desc limit 100",team).catch(()=>[]),
      rows("select * from computer_evidence where team=$1 order by id desc limit 100",team).catch(()=>[]),
    ]);
    return {targets:targets.map(pubTarget),tasks:tasks.map(pubTask),
      observations:observations.map(pubObs),calls:calls.map(pubCall),
      evidence:evidence.map(e=>({...e,id:Number(e.id),
        task_id:Number(e.task_id),observation_id:Number(e.observation_id)})),
      summary:{targets:targets.length,
        active:targets.filter(t=>t.status==="active").length,
        tasks:tasks.length,
        completed:tasks.filter(t=>t.status==="completed").length,
        observations:observations.length,
        awaiting:calls.filter(c=>c.status==="proposed").length,
        unknown:calls.filter(c=>c.status==="unknown").length,
        executed:0},
      controls:["separation of authority","observation-bound actions",
        "reconciliation instead of replay","exact-call approvals",
        "evidence-gated completion"]};
  }
  const getTarget=async(team,id)=>{
    const t=await one("select * from computer_targets where team=$1 and id=$2",
      team,Number(id)).catch(()=>null);
    check(t,"Target not found",404);return t;};
  const getTask=async(team,id)=>{
    const t=await one("select * from computer_tasks where team=$1 and id=$2",
      team,Number(id)).catch(()=>null);
    check(t,"Task not found",404);return t;};
  async function createTarget(req,input){
    const v=validateTarget(input);
    const row=await one(`insert into computer_targets(team,name,kind,os,
      environment,owner,account_privilege,executor_kind,endpoint_host,
      egress_allowlist,single_target,credential_mode,credential_ref,
      image_digest,signature_status,signer,detail,created_by)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true,'host_mediated',$11,$12,
      $13,$14,$15,$16) returning *`,req.user.team,v.name,v.kind,v.os,
      v.environment,v.owner,v.account_privilege,v.executor_kind,
      v.endpoint_host,JSON.stringify(v.egress_allowlist),v.credential_ref,
      v.image_digest,v.signature_status,v.signer,
      JSON.stringify({warnings:v.warnings}),req.user.id);
    await event(req,"Operations",
      `Computer target "${v.name}" registered (${v.kind}, ${v.executor_kind}, `+
      `${v.account_privilege} account, egress ${v.egress_allowlist.length} host(s), `+
      `credentials host-mediated, provenance ${v.signature_status})`);
    return row;
  }
  async function createTask(req,input){
    const target=await getTarget(req.user.team,input.target_id);
    check(target.status==="active","Target is not active",409);
    const goal=str(input.goal,500);
    if(!goal)bad("Task goal is required");
    const requirements=validateRequirements(input.requirements);
    const plan=(Array.isArray(input.plan)?input.plan:
      String(input.plan??"").split(/\r?\n/)).map(p=>str(p,300))
      .filter(Boolean).slice(0,20);
    const row=await one(`insert into computer_tasks(team,target_id,goal,
      planner_model,executor_model,assessor_model,requirements,plan,created_by)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,req.user.team,
      target.id,goal,str(input.planner_model,120)||"planner",
      str(input.executor_model,120)||"executor",
      str(input.assessor_model,120)||"assessor",
      JSON.stringify(requirements),JSON.stringify(plan),req.user.id);
    await event(req,"Operations",
      `Computer task planned on "${target.name}": ${goal} `+
      `(${requirements.length} requirement(s), read-only foundation)`);
    return row;
  }
  async function observe(req,task,surface){
    const target=await getTarget(req.user.team,task.target_id);
    check(target.status==="active",
      `Target is ${target.status}; observation blocked`,409);
    check(!["killed","takeover","paused","completed"].includes(task.status),
      `Task is ${task.status}; observation blocked`,409);
    if(!SURFACES.includes(surface))bad("Surface must be desktop, browser or terminal");
    const prev=await one(`select coalesce(max(version),0) v from
      computer_observations where task_id=$1 and surface=$2`,
      task.id,surface);
    const version=Number(prev.v)+1;
    const o=stubObservation(target,surface,version);
    const row=await one(`insert into computer_observations(team,task_id,
      target_id,surface,version,hash,summary,source,detail,created_by)
      values($1,$2,$3,$4,$5,$6,$7,'stub',$8,$9) returning *`,req.user.team,
      task.id,target.id,surface,version,o.hash,o.summary,
      JSON.stringify(o.detail),req.user.id);
    await one("update computer_tasks set status='observing',updated_at=now() where id=$1",task.id);
    return row;
  }
  app.get(base,allow("Operations"),async(req,res)=>{
    const s=await state(req.user.team);
    s.admin=req.user.role==="admin";res.json(s);});
  app.post(base,allow("Operations"),async(req,res)=>{
    const action=req.body?.action,team=req.user.team;
    const reply=async(extra={})=>{const s=await state(team);
      s.admin=req.user.role==="admin";return res.json({...extra,...s});};
    if(action==="sample"){
      let target=await one(
        "select * from computer_targets where team=$1 and name=$2",
        team,"lab-vm-01").catch(()=>null);
      if(!target)target=await createTarget(req,{name:"lab-vm-01",kind:"vm",
        os:"Ubuntu 24.04 (isolated)",environment:"lab",owner:"it-team",
        account_privilege:"least",executor_kind:"stub",
        endpoint_host:"lab-vm-01.internal.example",
        egress_allowlist:["lab-vm-01.internal.example","models.internal.example"],
        credential_ref:"vault:computer/lab-vm-01",
        image_digest:"sha256:"+"a".repeat(64),
        signature_status:"unverified",signer:"operator-declared"});
      const task=await createTask(req,{target_id:target.id,
        goal:"Verify the isolated lab VM is ready for a guarded computer task",
        requirements:["Desktop session is idle and observable",
          "Browser starts on a blank page","Terminal prompt is ready"],
        plan:["Observe desktop","Observe browser","Observe terminal",
          "Assessor checks evidence before completion"]});
      const obs=[];
      for(const s of SURFACES)obs.push(await observe(req,task,s));
      const args={surface:"desktop",intent:"confirm idle session"};
      const call=await one(`insert into computer_calls(team,task_id,
        observation_id,tool,args,args_hash,exact_hash,reason,requested_by,
        expires_at) values($1,$2,$3,'desktop.observe',$4,$5,$6,$7,null,
        now()+interval '30 minutes') returning *`,team,task.id,obs[0].id,
        JSON.stringify(args),hashOf(args),
        exactCallHash({target_id:target.id,tool:"desktop.observe",args,
          observation_hash:obs[0].hash}),
        "Sample exact-call approval (foundation: never executed)");
      await one("update computer_tasks set status='awaiting_approval',updated_at=now() where id=$1",task.id);
      return reply({created:1,task_id:Number(task.id),call_id:Number(call.id)});
    }
    if(action==="create_target"){
      const t=await createTarget(req,req.body||{});
      return reply({created:1,target_id:Number(t.id)});}
    if(action==="create_task"){
      const t=await createTask(req,req.body||{});
      return reply({created:1,task_id:Number(t.id)});}
    if(action==="observe"){
      const task=await getTask(team,req.body?.task_id);
      const o=await observe(req,task,str(req.body?.surface,30)||"desktop");
      return reply({observation:pubObs(o)});}
    if(action==="propose_call"){
      const task=await getTask(team,req.body?.task_id);
      const target=await getTarget(team,task.target_id);
      check(target.status==="active","Target is not active",409);
      const tool=str(req.body?.tool,60);
      if(!TOOLS.includes(tool))bad("Tool must be a fixed catalog profile");
      const obs=await one(`select * from computer_observations
        where team=$1 and task_id=$2 and id=$3`,team,task.id,
        Number(req.body?.observation_id)).catch(()=>null);
      check(obs,"Observation not found for this task",404);
      const latest=await one(`select max(version) v from computer_observations
        where task_id=$1 and surface=$2`,task.id,obs.surface);
      check(Number(latest.v)===obs.version,
        "Stale observation: observe again before proposing",409);
      const unknown=await one(`select count(*)::int n from computer_calls
        where task_id=$1 and status='unknown'`,task.id);
      check(!unknown.n,
        "Reconcile the unknown-outcome call first — never replay",409);
      let args=req.body?.args;
      if(typeof args==="string"){try{args=JSON.parse(args||"{}");}
        catch{bad("Args must be JSON");}}
      args=args&&typeof args==="object"&&!Array.isArray(args)?args:{};
      if(SECRET_RE.test(JSON.stringify(args)))
        bad("Args look secret-bearing; credentials are host-mediated only");
      const reason=str(req.body?.reason,500);
      if(reason.length<8)bad("A written reason (8+ chars) is required");
      const mins=Math.max(5,Math.min(240,Number(req.body?.expiry_minutes)||30));
      const exact=exactCallHash({target_id:target.id,tool,args,
        observation_hash:obs.hash});
      const row=await one(`insert into computer_calls(team,task_id,
        observation_id,tool,args,args_hash,exact_hash,reason,requested_by,
        expires_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9,
        now()+($10||' minutes')::interval) returning *`,team,task.id,obs.id,
        tool,JSON.stringify(canonical(args)),hashOf(args),exact,reason,
        req.user.id,String(mins)).catch(e=>{
          if(String(e.message).includes("unique"))
            bad("That exact call already exists for this task");
          throw e;});
      await one("update computer_tasks set status='awaiting_approval',updated_at=now() where id=$1",task.id);
      await event(req,"Operations",
        `Computer exact-call proposed: ${tool} on task ${task.id} `+
        `bound to observation [O${obs.id}] v${obs.version}, expires ${mins}m`);
      return reply({call:pubCall(row)});}
    if(["approve_call","reject_call","mark_unknown","reconcile"]
      .includes(action)){
      const call=await one(`select * from computer_calls
        where team=$1 and id=$2`,team,Number(req.body?.call_id))
        .catch(()=>null);
      check(call,"Call not found",404);
      const task=await getTask(team,call.task_id);
      if(action==="approve_call"){
        check(call.status==="proposed","Call is not proposed",409);
        check(new Date(call.expires_at)>new Date(),"Approval expired",409);
        check(call.requested_by==null||
          Number(call.requested_by)!==Number(req.user.id),
          "A different operator must approve the exact call",403);
        const obs=await one("select * from computer_observations where id=$1",
          call.observation_id);
        const latest=await one(`select max(version) v from
          computer_observations where task_id=$1 and surface=$2`,
          task.id,obs.surface);
        if(Number(latest.v)!==obs.version){
          await one("update computer_calls set status='stale',updated_at=now() where id=$1",call.id);
          bad("Observation changed since proposal; approval invalidated (stale)");
        }
        await one(`update computer_calls set
          status='approved_not_executed',approved_by=$2,updated_at=now()
          where id=$1`,call.id,req.user.id);
        await event(req,"Operations",
          `Computer exact-call approved (not executed, foundation): `+
          `${call.tool} task ${task.id}`);
        return reply({approved:1,executed:0});}
      if(action==="reject_call"){
        check(call.status==="proposed","Call is not proposed",409);
        await one(`update computer_calls set status='rejected',
          outcome=$2,updated_at=now() where id=$1`,call.id,
          redactText(req.body?.reason||"rejected"));
        return reply({rejected:1});}
      if(action==="mark_unknown"){
        check(["proposed","approved_not_executed"].includes(call.status),
          "Only a proposed/approved call can become unknown",409);
        await one(`update computer_calls set status='unknown',
          outcome='outcome unknown — reconcile, never replay',updated_at=now()
          where id=$1`,call.id);
        return reply({unknown:1});}
      // reconcile
      check(call.status==="unknown","Call outcome is not unknown",409);
      const obs=await one(`select * from computer_observations
        where team=$1 and task_id=$2 and id=$3`,team,task.id,
        Number(req.body?.observation_id)).catch(()=>null);
      check(obs,"Fresh observation required to reconcile",400);
      check(Number(obs.id)>Number(call.observation_id),
        "Reconciliation needs an observation newer than the call",400);
      const outcome=str(req.body?.outcome,40);
      if(!["confirmed_done","confirmed_not_done","still_unknown"]
        .includes(outcome))bad("Outcome must be confirmed_done, confirmed_not_done or still_unknown");
      const note=redactText(req.body?.note);
      if(note.length<8)bad("Reconciliation note (8+ chars) is required");
      await one(`update computer_calls set
        status=$2,outcome=$3,reconciliation=$4,updated_at=now() where id=$1`,
        call.id,outcome==="still_unknown"?"unknown":"reconciled",
        outcome,JSON.stringify({observation_id:Number(obs.id),
          citation:`[O${obs.id}]`,note,replayed:false}));
      await event(req,"Operations",
        `Computer call reconciled without replay: ${call.tool} → ${outcome} [O${obs.id}]`);
      return reply({reconciled:outcome==="still_unknown"?0:1});}
    if(action==="evidence"||action==="complete"){
      const task=await getTask(team,req.body?.task_id);
      if(action==="evidence"){
        const requirement=str(req.body?.requirement,300);
        check((task.requirements||[]).includes(requirement),
          "Requirement is not part of this task",400);
        const obs=await one(`select * from computer_observations
          where team=$1 and task_id=$2 and id=$3`,team,task.id,
          Number(req.body?.observation_id)).catch(()=>null);
        check(obs,"Observation not found for this task",404);
        await one(`insert into computer_evidence(team,task_id,requirement,
          observation_id,citation,verdict,note,created_by)
          values($1,$2,$3,$4,$5,$6,$7,$8)
          on conflict(task_id,requirement) do update set
          observation_id=excluded.observation_id,
          citation=excluded.citation,verdict=excluded.verdict,
          note=excluded.note`,team,task.id,requirement,obs.id,
          `[O${obs.id}]`,req.body?.verdict==="fail"?"fail":"pass",
          redactText(req.body?.note),req.user.id);
        return reply({evidence:1});}
      const [evidence,calls]=await Promise.all([
        rows("select * from computer_evidence where task_id=$1",task.id),
        rows("select * from computer_calls where task_id=$1",task.id)]);
      const verdict=assessCompletion({requirements:task.requirements,
        evidence,calls});
      check(verdict.complete,
        `Evidence gate blocked: missing ${verdict.missing.length} `+
        `requirement(s), unresolved ${verdict.unresolved.length} call(s)`,409);
      await one(`update computer_tasks set status='completed',verdict=$2,
        completed_at=now(),updated_at=now() where id=$1`,task.id,
        JSON.stringify({assessor:task.assessor_model,complete:true,
          citations:evidence.map(e=>e.citation)}));
      await event(req,"Operations",
        `Computer task completed with evidence gate: task ${task.id} `+
        evidence.map(e=>e.citation).join(" "));
      return reply({completed:1});}
    if(action==="target_state"||action==="task_state"){
      const next=str(req.body?.state,30);
      if(!["active","paused","takeover","killed"].includes(next)&&
        !(action==="task_state"&&next==="planned"))
        bad("State must be active, paused, takeover or killed");
      if(action==="target_state"){
        const t=await getTarget(team,req.body?.target_id);
        await one("update computer_targets set status=$2,updated_at=now() where id=$1",
          t.id,next);
        if(next==="killed"||next==="takeover")
          await one(`update computer_tasks set status=$2,updated_at=now()
            where target_id=$1 and status not in ('completed','failed')`,
            t.id,next);
        await event(req,"Operations",
          `Computer target "${t.name}" → ${next}`);
        return reply({state:next});}
      const t=await getTask(team,req.body?.task_id);
      check(t.status!=="completed","Completed task cannot change state",409);
      await one("update computer_tasks set status=$2,updated_at=now() where id=$1",
        t.id,next==="active"?"planned":next);
      return reply({state:next});}
    bad("Unknown computer-agent action");
  });
}
