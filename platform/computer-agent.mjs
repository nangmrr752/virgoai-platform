// NOCA-style computer-use foundation (Connect → Computer agents):
// Virgo-native, own implementation inspired by NVIDIA NOCA's five
// controls — separation of authority, observation-bound actions,
// reconciliation instead of replay, exact-call approvals and
// evidence-gated completion. Guarded actions dispatch ONLY to an
// external isolated executor (COMPUTER_EXECUTOR_URL/TOKEN; bundled
// computer-executor/ runs a real Chromium for browser tools, an isolated
// Xvnc desktop and fixed terminal profiles; explicit stub mode
// simulates); the platform host never drives
// desktop/browser/terminal itself. No NVIDIA code is embedded. See
// docs/computer-agent.md.
import { many } from "./text.mjs";
import { createHash, createHmac, randomBytes } from "node:crypto";
import {verifyDispatchProvenance} from "./executor-provenance.mjs";
import {executorEndpoint,executorIdentity} from "./executor-transport.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=300)=>String(v??"").trim().slice(0,max);
const canonicalJob=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
export const signComputerJob=(job,key)=>createHmac("sha256",key).update(JSON.stringify(canonicalJob(job))).digest("hex");
export const SURFACES=["desktop","browser","terminal"];
export const TOOLS=["desktop.observe","browser.observe","terminal.observe",
  "browser.navigate","browser.click","browser.type",
  "desktop.click","desktop.type","desktop.key","terminal.run_profile"];
export const TERMINAL_PROFILES=["system_info","disk_usage","memory",
  "network_interfaces","listening_ports","process_list","service_status"];
export const DESKTOP_KEYS=["Enter","Tab","Escape","Space","Backspace",
  "ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Home","End",
  "PageUp","PageDown","F1","F2","F3","F4","F5","F6","F7","F8","F9",
  "F10","F11","F12"];
const ARG_KEYS={
 "desktop.observe":["surface","intent"],"browser.observe":["surface","intent"],
 "terminal.observe":["surface","intent"],
 "browser.navigate":["url"],"browser.click":["selector","element_id"],
 "browser.type":["selector","element_id","text","submit"],
 "desktop.click":["x","y","button"],"desktop.type":["text"],
 "desktop.key":["key"],"terminal.run_profile":["profile","service"]};
// Fixed catalog only: bounded args, no shell/argv/script fields, no
// secrets, navigate host inside the target egress allowlist, terminal
// read/diagnostic profiles only (never arbitrary shell).
export function validateCallArgs(tool,args={},target={}){
  if(!TOOLS.includes(tool))bad("Tool must be a fixed catalog profile");
  if(!args||typeof args!=="object"||Array.isArray(args))
    bad("Args must be an object");
  for(const k of Object.keys(args)){
    if(/shell|command|argv|script|exec|password|secret|token|api_?key/i.test(k))
      bad(`Arg "${k}" is refused — no shell or credentials in calls`);
    if(!ARG_KEYS[tool].includes(k))bad(`Arg "${k}" is not allowed for ${tool}`);
  }
  if(SECRET_RE.test(JSON.stringify(args)))
    bad("Args look secret-bearing; credentials are host-mediated only");
  const out={};
  const text=(v,max,label)=>{const t=str(v,max);
    if(String(v??"").length>max)bad(`${label} exceeds ${max} chars`);return t;};
  if(tool.endsWith(".observe")){
    out.surface=tool.split(".")[0];
    if(args.intent)out.intent=text(args.intent,200,"Intent");
  }else if(tool==="browser.navigate"){
    let url;try{url=new URL(str(args.url,1000));}
    catch{bad("Navigate URL is invalid");}
    if(url.protocol!=="https:"||url.username||url.password)
      bad("Navigate requires a credential-free https URL");
    const egress=(target.egress_allowlist||[]).map(h=>String(h).toLowerCase());
    if(egress.length&&!egress.includes(url.hostname.toLowerCase()))
      bad("Navigate host is outside the target egress allowlist");
    if(!egress.length)bad("Declare an egress allowlist before navigating");
    out.url=url.toString();
  }else if(tool==="browser.click"||tool==="browser.type"){
    if(args.selector)out.selector=text(args.selector,200,"Selector");
    if(args.element_id)out.element_id=text(args.element_id,120,"Element id");
    if(!out.selector&&!out.element_id)
      bad("Browser action needs a selector or element_id from the observation");
    if(tool==="browser.type"){
      out.text=text(args.text,500,"Typed text");
      if(/[\u0000-\u001f\u007f]/.test(String(args.text??"")))bad("Typed text control characters (including Enter) are refused; use desktop.key");
      if(!out.text)bad("Typed text is required");
      out.submit=Boolean(args.submit);
    }
  }else if(tool==="desktop.click"){
    const x=Number(args.x),y=Number(args.y);
    if(!Number.isInteger(x)||!Number.isInteger(y)||
      x<0||y<0||x>10000||y>10000)
      bad("Desktop click coordinates must be integers 0–10000");
    out.x=x;out.y=y;
    out.button=["left","right","middle"].includes(args.button)?
      args.button:"left";
  }else if(tool==="desktop.type"){
    if(/[\u0000-\u001f\u007f]/.test(String(args.text??"")))bad("Typed text control characters (including Enter) are refused; use desktop.key");
    out.text=text(args.text,500,"Typed text");
    if(!out.text)bad("Typed text is required");
  }else if(tool==="desktop.key"){
    if(!DESKTOP_KEYS.includes(args.key))
      bad("Desktop key must be a bounded catalog key");
    out.key=args.key;
  }else if(tool==="terminal.run_profile"){
    if(!TERMINAL_PROFILES.includes(args.profile))
      bad("Terminal profile must be a fixed read/diagnostic profile; no arbitrary shell");
    out.profile=args.profile;
    if(args.profile==="service_status"){
      out.service=text(args.service,80,"Service");
      if(!/^[a-z0-9@_.-]+$/i.test(out.service))
        bad("Service name is invalid");
    }else if(args.service)bad("Service arg only applies to service_status");
  }
  return out;
}
export function dispatchPolicy(target){
  const egress=(target.egress_allowlist||[]).map(h=>String(h).toLowerCase());
  const endpoint=String(target.endpoint_host||"").toLowerCase();
  if(target.status!=="active")return `Target is ${target.status}`;
  if(endpoint&&egress.length&&!egress.includes(endpoint))
    return "Single-target rule: endpoint outside egress allowlist";
  if(!["stub","bundled_browser","bundled_desktop"].includes(target.executor_kind)&&target.signature_status!=="verified")
    return "External executor provenance is not signature-verified";
  if(!["stub","bundled_browser","bundled_desktop"].includes(target.executor_kind)&&!target.image_digest)
    return "External executor needs a pinned image digest";
  return null;
}
export const capOutput=(v,max=16384)=>{
  const cap=Math.max(1024,Math.min(65536,Number(max)||16384));
  return redactText(String(v??"").slice(0,cap),cap);};
const SECRET_RE=/(sk-[a-z0-9]{16,}|ghp_[a-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN|eyJ[a-z0-9_-]{20,}\.[a-z0-9_-]{10,}|password\s*[:=]\s*\S+|api[_-]?key\s*[:=]\s*\S+)/i;
export function redactText(v,max=1000){
  return str(v,max).replace(SECRET_RE,"[redacted]")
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
  if(!["stub","bundled_browser","bundled_desktop","external_noca","custom"].includes(executor_kind))
    bad("Executor must be stub, bundled_browser, bundled_desktop, external_noca or custom");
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
  if(!["stub","bundled_browser","bundled_desktop"].includes(executor_kind)&&signature_status!=="verified")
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
    ["proposed","approved","approved_not_executed","dispatching","unknown"].includes(c.status));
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
        approved:calls.filter(c=>["approved","approved_not_executed"]
          .includes(c.status)).length,
        unknown:calls.filter(c=>c.status==="unknown").length,
        executed:calls.filter(c=>c.status==="executed").length,
        live_browser:calls.filter(c=>c.result?.proof==="live-browser").length,
        live_desktop:calls.filter(c=>c.result?.proof==="live-desktop").length,
        live_terminal:calls.filter(c=>c.result?.proof==="live-terminal").length,
        simulated:calls.filter(c=>c.result?.proof==="simulated"||c.result?.stub).length},
      executor_configured:Boolean(process.env.COMPUTER_EXECUTOR_URL&&
        process.env.COMPUTER_EXECUTOR_TOKEN),
      catalog:{tools:TOOLS,terminal_profiles:TERMINAL_PROFILES,
        desktop_keys:DESKTOP_KEYS},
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
      `${v.account_privilege} account, egress ${many(v.egress_allowlist.length, "host(s)")}, `+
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
      `(${many(requirements.length, "requirement(s)")}, read-only foundation)`);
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
        account_privilege:"least",executor_kind:"bundled_browser",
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
      const args=validateCallArgs("browser.navigate",
        {url:"https://lab-vm-01.internal.example/"},target);
      const call=await one(`insert into computer_calls(team,task_id,
        observation_id,tool,args,args_hash,exact_hash,reason,requested_by,
        expires_at) values($1,$2,$3,'browser.navigate',$4,$5,$6,$7,null,
        now()+interval '30 minutes') returning *`,team,task.id,obs[1].id,
        JSON.stringify(args),hashOf(args),
        exactCallHash({target_id:target.id,tool:"browser.navigate",args,
          observation_hash:obs[1].hash}),
        "Sample guarded navigate — approve, then dispatch to isolated executor");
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
      args=validateCallArgs(tool,args,target);
      check(!["killed","takeover","paused","completed"].includes(task.status),
        `Task is ${task.status}; proposals blocked`,409);
      const reason=str(req.body?.reason,500);
      if(reason.length<8)bad("A written reason (8+ chars) is required");
      const mins=Math.max(5,Math.min(240,Number(req.body?.expiry_minutes)||30));
      const exact=exactCallHash({target_id:target.id,tool,args,
        observation_hash:obs.hash});
      const timeout=Math.max(5,Math.min(120,
        Number(req.body?.timeout_seconds)||30));
      const cap=Math.max(1024,Math.min(65536,
        Number(req.body?.max_output_bytes)||16384));
      const row=await one(`insert into computer_calls(team,task_id,
        observation_id,tool,args,args_hash,exact_hash,reason,requested_by,
        expires_at,timeout_seconds,max_output_bytes)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,
        now()+($10||' minutes')::interval,$11,$12) returning *`,team,task.id,obs.id,
        tool,JSON.stringify(canonical(args)),hashOf(args),exact,reason,
        req.user.id,String(mins),timeout,cap).catch(e=>{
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
        check(!["killed","takeover","paused","completed"].includes(task.status),
          `Task is ${task.status}; approval blocked`,409);
        await one(`update computer_calls set
          status='approved',approved_by=$2,updated_at=now()
          where id=$1`,call.id,req.user.id);
        await event(req,"Operations",
          `Computer exact-call approved for guarded dispatch: `+
          `${call.tool} task ${task.id} (executor only, never platform host)`);
        return reply({approved:1,executed:0});}
      if(action==="reject_call"){
        check(call.status==="proposed","Call is not proposed",409);
        await one(`update computer_calls set status='rejected',
          outcome=$2,updated_at=now() where id=$1`,call.id,
          redactText(req.body?.reason||"rejected"));
        return reply({rejected:1});}
      if(action==="mark_unknown"){
        check(["proposed","approved","approved_not_executed","dispatching"].includes(call.status),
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

    if(action==="dispatch_call"){
      const call=await one(`select * from computer_calls
        where team=$1 and id=$2`,team,Number(req.body?.call_id))
        .catch(()=>null);
      check(call,"Call not found",404);
      const task=await getTask(team,call.task_id);
      const target=await getTarget(team,task.target_id);
      check(["approved","approved_not_executed"].includes(call.status),
        "Call must be approved before dispatch",409);
      check(new Date(call.expires_at)>new Date(),"Approval expired",409);
      check(!["killed","takeover","paused","completed"].includes(task.status),
        `Task is ${task.status}; dispatch blocked`,409);
      const policy=dispatchPolicy(target);
      check(!policy,policy||"Dispatch blocked",409);
      const obs=await one("select * from computer_observations where id=$1",
        call.observation_id);
      const latest=await one(`select max(version) v from
        computer_observations where task_id=$1 and surface=$2`,
        task.id,obs.surface);
      if(Number(latest.v)!==obs.version){
        await one("update computer_calls set status='stale',updated_at=now() where id=$1",call.id);
        bad("Observation changed since approval; dispatch refused (stale)");
      }
      const args=validateCallArgs(call.tool,call.args,target);
      check(exactCallHash({target_id:target.id,tool:call.tool,args,
        observation_hash:obs.hash})===call.exact_hash,
        "Exact-call hash mismatch; dispatch refused",409);
      const prov=await verifyDispatchProvenance({one,rows},team,"computer",{via:"computer-dispatch"});
      check(prov.allowed,"Executor provenance blocked dispatch: "+prov.reason,409);
      const url=process.env.COMPUTER_EXECUTOR_URL;
      const token=process.env.COMPUTER_EXECUTOR_TOKEN;
      const signingKey=process.env.COMPUTER_EXECUTOR_SIGNING_KEY||"";
      if(!url||!token||signingKey.length<32)
        return reply({queued:1,executed:0,
          summary:"Approved and queued — computer executor URL/token/signing key (32+ chars) not fully configured; nothing ran on the platform host"});
      // Refuse cleartext token transport BEFORE claiming the call,
      // so it stays approved/queued for a fixed configuration.
      let runEndpoint;
      try{runEndpoint=executorEndpoint(url,"/v1/run",{
        name:"COMPUTER_EXECUTOR_URL",
        insecureVar:"COMPUTER_EXECUTOR_ALLOW_INSECURE_HTTP"});}
      catch(e){return reply({queued:1,executed:0,
        summary:"Approved and queued — "+e.message+
          "; nothing ran on the platform host"});}
      const claimed=await one(`update computer_calls set
        status='dispatching',dispatch=$2,updated_at=now()
        where id=$1 and status in ('approved','approved_not_executed')
        returning *`,call.id,JSON.stringify({executor:target.executor_kind,
          endpoint_host:target.endpoint_host,exact_hash:call.exact_hash,
          observation_id:Number(obs.id),dispatched_by:req.user.id,
          dispatched_at:new Date().toISOString()}));
      check(claimed,"Call already claimed for dispatch",409);
      const signedJob=job=>{const approval={call_id:Number(call.id),
        approved_by:Number(call.approved_by),
        expires_at:new Date(Math.min(Date.now()+5*60*1000,
          new Date(call.expires_at).getTime())).toISOString(),
        nonce:randomBytes(16).toString("hex")};
        approval.signature=signComputerJob({...job,approval},signingKey);
        return {...job,approval};};
      await one("update computer_tasks set status='executing',updated_at=now() where id=$1",task.id);
      let payload;
      try{
        const response=await fetch(runEndpoint,{
          method:"POST",redirect:"error",
          headers:{"content-type":"application/json",
            authorization:"Bearer "+token},
          body:JSON.stringify(signedJob({call_id:Number(call.id),tool:call.tool,args,
            exact_hash:call.exact_hash,observation_hash:obs.hash,
            timeout_seconds:call.timeout_seconds||30,
            max_output_bytes:call.max_output_bytes||16384,
            team,
            target:{id:target.id,team,name:target.name,kind:target.kind,
              endpoint_host:target.endpoint_host,
              egress_allowlist:target.egress_allowlist||[],
              executor_kind:target.executor_kind,
              image_digest:target.image_digest,
              signature_status:target.signature_status}})),
          signal:AbortSignal.timeout(((call.timeout_seconds||30)+5)*1000)});
        payload=await response.json().catch(()=>({}));
        if(!response.ok){
          await one(`update computer_calls set status='failed',outcome=$2,
            result=$3,updated_at=now() where id=$1`,call.id,
            capOutput(payload.error||("executor refused "+response.status),500),
            JSON.stringify({executor_refused:true,status:response.status}));
          await one("update computer_tasks set status='observing',updated_at=now() where id=$1",task.id);
          bad("Computer executor refused call: "+
            capOutput(payload.error||response.status,300));
        }
      }catch(e){
        if(e.status===400)throw e;
        // Network/timeout: outcome unknown — reconcile, never replay.
        await one(`update computer_calls set status='unknown',
          outcome='dispatch outcome unknown — reconcile, never replay',
          result=$2,updated_at=now() where id=$1`,call.id,
          JSON.stringify({error:capOutput(e.message,500),replayed:false}));
        await one("update computer_tasks set status='observing',updated_at=now() where id=$1",task.id);
        return reply({unknown:1,executed:0});
      }
      check(payload.exact_hash===call.exact_hash,
        "Executor response exact-hash mismatch; outcome unknown",502);
      const surface=call.tool.split(".")[0];
      const prev=await one(`select coalesce(max(version),0) v from
        computer_observations where task_id=$1 and surface=$2`,
        task.id,surface);
      const version=Number(prev.v)+1;
      const proof=payload.stub?"simulated":
        (["live-browser","live-desktop","live-terminal","live-read","external-executor"].includes(payload.proof)?
          payload.proof:"external-executor");
      const summary=capOutput(payload.observation?.summary||
        `${surface} after ${call.tool} (external executor)`,500);
      const newObs=await one(`insert into computer_observations(team,task_id,
        target_id,surface,version,hash,summary,source,detail,created_by)
        values($1,$2,$3,$4,$5,$6,$7,'external',$8,$9) returning *`,team,
        task.id,target.id,surface,version,
        hashOf({call:call.exact_hash,version,summary}),summary,
        JSON.stringify({executed:true,stub:Boolean(payload.stub),proof,
          screenshot_sha256:/^[0-9a-f]{64}$/.test(payload.observation?.screenshot_sha256||"")?
            payload.observation.screenshot_sha256:null,
          screenshot_bytes:Number(payload.observation?.screenshot_bytes)||0,
          blocked_egress:Number(payload.observation?.blocked_egress)||0,
          executor:target.executor_kind,call_id:Number(call.id),
          executor_version:executorIdentity(payload).version,
          executor_image_digest:executorIdentity(payload).image_digest}),
        req.user.id);
      const result={executed:true,stub:Boolean(payload.stub),proof,
        screenshot_sha256:/^[0-9a-f]{64}$/.test(payload.observation?.screenshot_sha256||"")?
          payload.observation.screenshot_sha256:null,
        output:capOutput(payload.output,call.max_output_bytes||16384),
        duration_ms:payload.duration_ms??null,
        observation_id:Number(newObs.id),citation:`[O${newObs.id}]`};
      await one(`update computer_calls set status='executed',outcome=$2,
        result=$3,executed_at=now(),updated_at=now() where id=$1`,call.id,
        summary,JSON.stringify(result));
      await one("update computer_tasks set status='observing',updated_at=now() where id=$1",task.id);
      await event(req,"Operations",
        `Computer guarded action executed via isolated executor: `+
        `${call.tool} task ${task.id} → [O${newObs.id}]`+
        (payload.stub?" (stub executor, simulated)":` (proof: ${proof})`));
      return reply({executed:1,stub:Boolean(payload.stub),proof,
        observation:pubObs(newObs)});}
    if(action==="bridge_incident"||action==="bridge_finding"){
      const call=await one(`select * from computer_calls
        where team=$1 and id=$2`,team,Number(req.body?.call_id))
        .catch(()=>null);
      check(call,"Call not found",404);
      check(["executed","reconciled"].includes(call.status),
        "Only executed/reconciled call evidence can be bridged",409);
      const reason=str(req.body?.reason,500);
      if(reason.length<8)bad("Explicit bridge reason (8+ chars) is required");
      const task=await getTask(team,call.task_id);
      const evidenceText=capOutput(
        `${call.tool} task ${task.id}: ${call.outcome||""} `+
        `${call.result?.output||""}`,1000);
      if(action==="bridge_incident"){
        const severity=["critical","high","medium","low"].includes(
          req.body?.severity)?req.body.severity:"medium";
        const ins=await one(`insert into security_incidents(team,group_key,
          source,title,severity,summary,first_seen,last_seen,occurrence_count)
          values($1,$2,'computer-agent',$3,$4,$5,now(),now(),1)
          on conflict(team,group_key) where status in
          ('open','triaged','awaiting_approval')
          do update set last_seen=now(),
          occurrence_count=security_incidents.occurrence_count+1
          returning *`,team,`computer:${task.id}:${call.id}`,
          `Computer task evidence: ${call.tool}`.slice(0,240),severity,
          `${reason} — ${evidenceText}`.slice(0,1000));
        await one("update computer_calls set bridge=$2,updated_at=now() where id=$1",
          call.id,JSON.stringify({...(call.bridge||{}),
            incident_id:Number(ins.id),reason,by:req.user.id}));
        await event(req,"Operations",
          `Computer evidence bridged to incident ${ins.id} (explicit): ${call.tool}`);
        return reply({incident_id:Number(ins.id)});}
      const engagement=await one(`select * from pentest_engagements
        where team=$1 and id=$2`,team,Number(req.body?.engagement_id))
        .catch(()=>null);
      check(engagement,"Engagement not found",404);
      const asset=await one(`select * from pentest_assets
        where team=$1 and engagement_id=$2 and id=$3`,team,engagement.id,
        Number(req.body?.asset_id)).catch(()=>null);
      check(asset,"Asset not found in that engagement (scope unchanged)",404);
      const severity=["critical","high","medium","low","info"].includes(
        req.body?.severity)?req.body.severity:"medium";
      const finding=await one(`insert into pentest_findings(engagement_id,
        team,asset_id,title,severity,evidence,dedupe_key,evidence_quote)
        values($1,$2,$3,$4,$5,$6,$7,$8)
        on conflict(engagement_id,dedupe_key) do update set
        evidence=excluded.evidence,last_seen=now(),updated_at=now()
        returning *`,engagement.id,team,asset.id,
        `Computer-agent evidence: ${call.tool}`.slice(0,240),severity,
        JSON.stringify({source:"computer-agent",task_id:Number(task.id),
          call_id:Number(call.id),exact_hash:call.exact_hash,
          reason,output:evidenceText}),
        `computer:${task.id}:${call.id}`,evidenceText.slice(0,500));
      await one("update computer_calls set bridge=$2,updated_at=now() where id=$1",
        call.id,JSON.stringify({...(call.bridge||{}),
          finding_id:Number(finding.id),engagement_id:Number(engagement.id),
          asset_id:Number(asset.id),reason,by:req.user.id}));
      await event(req,"Security",
        `Computer evidence bridged to finding ${finding.id} (explicit, scope unchanged)`);
      return reply({finding_id:Number(finding.id)});}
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
        `requirement(s), unresolved ${many(verdict.unresolved.length, "call(s)")}`,409);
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
