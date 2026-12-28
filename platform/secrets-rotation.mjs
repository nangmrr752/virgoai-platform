// Secrets rotation tracker (Operations → Secrets): a metadata-only
// registry of the credentials an organisation depends on, with age
// policy, overdue incidents and an approval-gated rotation checklist.
// Virgo NEVER stores, receives or displays a secret value: inputs that
// look like secret material are rejected, and only names, owners,
// locations (vault references), dates and policy are kept.
import { many } from "./text.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const num=(v,lo,hi,dflt)=>{const n=Number(v);return Number.isFinite(n)?Math.min(hi,Math.max(lo,Math.round(n))):dflt;};
export const KINDS=["api-key","password","token","database","ssh-key","signing-key","webhook","certificate-key","other"];
export const ENVIRONMENTS=["production","staging","development","shared"];
export const CRITICALITY=["low","medium","high","critical"];
// Default maximum age per kind (days) when no policy is given.
export const DEFAULT_POLICY={"api-key":90,password:90,token:60,database:90,
  "ssh-key":365,"signing-key":365,webhook:180,"certificate-key":365,other:180};
export const ROTATION_STEPS=[
  "Generate the new credential in the issuing system (do not paste it into Virgo)",
  "Store it in the vault / secret manager at the recorded location",
  "Deploy to every consumer listed, keeping the old credential valid (dual-accept window)",
  "Verify consumers authenticate with the new credential (health checks, logs)",
  "Revoke / disable the old credential in the issuing system",
  "Confirm the old credential is rejected and no consumer still uses it",
  "Record evidence reference (ticket / change id) and close the rotation"];
// Heuristics for "this looks like secret material, not metadata".
const SECRET_LIKE=[
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{20,}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
  /\bBearer\s+[A-Za-z0-9._-]{16,}/i,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/, // JWT
  /[A-Za-z0-9+/]{40,}={0,2}(?![A-Za-z0-9+/=])/, // long base64-ish blob
  /\b[0-9a-f]{40,}\b/i]; // long hex blob
export function looksLikeSecret(value){
  const v=String(value??"");
  return SECRET_LIKE.some(re=>re.test(v));
}
function metadata(field,value,max){
  const v=str(value,max);
  if(v&&looksLikeSecret(v))
    bad(`"${field}" looks like secret material — Virgo stores metadata only. `+
      "Record a name or vault reference, never the secret value.");
  return v;
}
const list=v=>[...new Set((Array.isArray(v)?v:String(v??"").split(/[,\n]/))
  .map(x=>metadata("consumers",x,160)).filter(Boolean))].slice(0,50);
function dateOnly(v,field){
  const s=str(v,40); if(!s)return "";
  const d=new Date(s.length===10?s+"T00:00:00Z":s);
  if(Number.isNaN(d.getTime()))bad(`${field} must be a valid date (YYYY-MM-DD)`);
  if(d.getTime()>Date.now()+86400000)bad(`${field} cannot be in the future`);
  return d.toISOString().slice(0,10);
}
export function validateSecret(input={}){
  for(const f of ["value","secret","secret_value","password","token","credential","private_key"])
    if(input[f]!=null&&String(input[f]).trim()!=="")
      bad(`Field "${f}" is not accepted — Virgo never receives or stores secret values, only metadata.`);
  const name=metadata("name",input.name,160);
  if(!name)bad("Name the secret (metadata only, e.g. \"Payments API key\")");
  const kind=KINDS.includes(input.kind)?input.kind:"other";
  return {name,kind,
    system:metadata("system",input.system,160),
    environment:ENVIRONMENTS.includes(input.environment)?input.environment:"production",
    owner:metadata("owner",input.owner,120),
    location:metadata("location",input.location,300),
    consumers:list(input.consumers),
    criticality:CRITICALITY.includes(input.criticality)?input.criticality:"medium",
    last_rotated:dateOnly(input.last_rotated,"last_rotated"),
    policy_days:num(input.policy_days,1,3650,DEFAULT_POLICY[kind]),
    warn_days:num(input.warn_days,0,365,14),
    auto_rotate:!!input.auto_rotate,
    notes:metadata("notes",input.notes,1000)};
}
const DAY=86400000;
export function assessSecret(detail,now=Date.now()){
  const policy=detail.policy_days||DEFAULT_POLICY[detail.kind]||180;
  const warn=detail.warn_days??14;
  if(!detail.last_rotated)
    return {level:"unknown",age_days:null,due_date:"",days_left:null,
      overdue_days:null,policy_days:policy,alert:false,
      label:"last rotation unknown — record it or rotate now"};
  const rotated=Date.parse(detail.last_rotated+"T00:00:00Z");
  const age=Math.max(0,Math.floor((now-rotated)/DAY));
  const due=new Date(rotated+policy*DAY);
  const daysLeft=Math.ceil((due.getTime()-now)/DAY);
  const overdue=Math.max(0,-daysLeft);
  let level,label;
  if(daysLeft<0&&overdue>Math.max(30,policy/2)){level="critical";
    label=`${overdue}d overdue (policy ${policy}d)`;}
  else if(daysLeft<0){level="overdue";label=`${overdue}d overdue (policy ${policy}d)`;}
  else if(daysLeft<=warn){level="due-soon";label=`due in ${daysLeft}d`;}
  else{level="ok";label=`due in ${daysLeft}d`;}
  return {level,age_days:age,due_date:due.toISOString().slice(0,10),
    days_left:daysLeft,overdue_days:overdue,policy_days:policy,
    alert:level==="overdue"||level==="critical",label};
}
// Completing a rotation of a critical production secret needs a second
// administrator; everything else completes on checklist + attestation.
export function needsApproval(detail){
  return detail.criticality==="critical"&&detail.environment==="production";
}
const pub=r=>({id:Number(r.id),name:r.name,status:r.status,detail:r.detail,
  rotation:r.rotation||null,history:r.history||[],
  assessment:assessSecret(r.detail),
  created_at:r.created_at,updated_at:r.updated_at});
export function installSecrets(app,{one,rows,allow,check,event}){
  const base="/api/operations/secrets";
  async function state(team,extra={}){
    const listRows=await rows(
      "select * from secret_registry where team=$1 order by id desc limit 200",team).catch(()=>[]);
    const secrets=listRows.map(pub)
      .sort((a,b)=>(a.assessment.days_left??-9999)-(b.assessment.days_left??-9999));
    const active=secrets.filter(s=>s.status==="active");
    return {secrets,steps:ROTATION_STEPS,admin:extra.admin??false,summary:{
      total:active.length,
      ok:active.filter(s=>s.assessment.level==="ok").length,
      due_soon:active.filter(s=>s.assessment.level==="due-soon").length,
      overdue:active.filter(s=>s.assessment.level==="overdue").length,
      critical:active.filter(s=>s.assessment.level==="critical").length,
      unknown:active.filter(s=>s.assessment.level==="unknown").length,
      rotating:active.filter(s=>s.rotation?.status==="in-progress").length,
      pending:active.filter(s=>s.rotation?.status==="pending-approval").length,
      no_owner:active.filter(s=>!s.detail.owner).length},...extra};
  }
  const hist=(row,req,action,note="")=>[...(row.history||[]),
    {at:new Date().toISOString(),actor:req.user.email,action,note:str(note,300)}].slice(-50);
  async function raiseIncident(team,s){
    const a=s.assessment,key="secret-overdue:"+s.id;
    if(!a.alert)return 0;
    const existing=await one(
      "select id from security_incidents where team=$1 and group_key=$2 and status not in ('resolved','closed')",
      team,key).catch(()=>null);
    if(existing)return 0;
    const ins=await one(`insert into security_incidents(team,group_key,source,title,severity,summary,first_seen,last_seen,occurrence_count)
      values($1,$2,'secrets-rotation',$3,$4,$5,now(),now(),1) returning id`,team,key,
      `Secret rotation overdue: ${s.name}`,
      a.level==="critical"?"critical":"high",
      `${s.name} (${s.detail.kind}, ${s.detail.environment}`+
      `${s.detail.system?", "+s.detail.system:""}) is ${a.label}; `+
      `last rotated ${s.detail.last_rotated||"unknown"}, due ${a.due_date||"unknown"}. `+
      `Owner: ${s.detail.owner||"unassigned"}. `+
      `Rotate it in the issuing system and work the checklist in Operations → Secrets. `+
      `Never paste the secret value into Virgo.`).catch(()=>null);
    return ins?1:0;
  }
  app.get(base,allow("Operations"),async(req,res)=>
    res.json(await state(req.user.team,{admin:req.user.role==="admin"})));
  app.post(base,allow("Operations"),async(req,res)=>{
    const action=req.body?.action,team=req.user.team;
    const admin=req.user.role==="admin";
    if(action==="create"){
      const detail=validateSecret(req.body.secret||req.body);
      const dupe=await one(
        "select id from secret_registry where team=$1 and lower(name)=lower($2) and status='active'",
        team,detail.name).catch(()=>null);
      check(!dupe,`A secret named "${detail.name}" is already registered`,409);
      const row=await one(`insert into secret_registry(team,name,status,detail,history,created_by)
        values($1,$2,'active',$3,$4,$5) returning *`,team,detail.name,
        JSON.stringify(detail),JSON.stringify(hist({},req,"registered",
          detail.last_rotated?`last rotated ${detail.last_rotated}`:"last rotation unknown")),
        req.user.id);
      const incidents=await raiseIncident(team,pub(row));
      await event(req,"Operations",
        `Secret "${detail.name}" registered for rotation tracking `+
        `(${detail.kind}, ${detail.environment}, policy ${detail.policy_days}d, metadata only)`+
        (incidents?" — already overdue, incident raised":""));
      return res.status(201).json(await state(team,{admin,incidents}));
    }
    if(action==="sweep"){
      check(admin,"Administrator access required to run the overdue sweep",403);
      const listRows=await rows(
        "select * from secret_registry where team=$1 and status='active' order by id limit 200",team);
      let incidents=0,overdue=0;
      for(const r of listRows){const s=pub(r);
        if(s.assessment.alert){overdue++;incidents+=await raiseIncident(team,s);}}
      await event(req,"Operations",
        `Secrets overdue sweep by ${req.user.email}: ${overdue} overdue, ${many(incidents, "incident(s)")} raised`);
      return res.json(await state(team,{admin,sweep:{checked:listRows.length,overdue,incidents}}));
    }
    const row=await one("select * from secret_registry where team=$1 and id=$2",
      team,Number(req.body?.id)||0);
    check(row,"Secret not found",404);
    if(action==="update"){
      // Metadata/policy edits only; the rotation date moves through the
      // checklist (or an audited admin correction with a reason).
      const detail=validateSecret({...(req.body.secret||req.body),
        last_rotated:row.detail.last_rotated});
      await one("update secret_registry set name=$1,detail=$2,history=$3,updated_at=now() where id=$4 returning *",
        detail.name,JSON.stringify(detail),
        JSON.stringify(hist(row,req,"updated",req.body.note)),row.id);
      await event(req,"Operations",`Secret "${detail.name}" metadata updated (policy ${detail.policy_days}d)`);
      return res.json(await state(team,{admin}));
    }
    if(action==="correct_date"){
      check(admin,"Administrator access required to correct a rotation date",403);
      check(str(req.body.note).length>=10,
        "Correcting a rotation date needs a written reason (10+ characters)",400);
      const detail={...row.detail,last_rotated:dateOnly(req.body.last_rotated,"last_rotated")};
      check(detail.last_rotated,"Give the corrected last-rotated date",400);
      await one("update secret_registry set detail=$1,history=$2,updated_at=now() where id=$3 returning *",
        JSON.stringify(detail),
        JSON.stringify(hist(row,req,"date-corrected",
          `${row.detail.last_rotated||"unknown"} → ${detail.last_rotated}: ${str(req.body.note,200)}`)),row.id);
      await event(req,"Operations",
        `Secret "${row.name}" last-rotated date corrected to ${detail.last_rotated} by ${req.user.email}: ${str(req.body.note,200)}`);
      return res.json(await state(team,{admin}));
    }
    if(action==="start"){
      check(row.status==="active","Archived secrets cannot be rotated",400);
      check(!row.rotation||row.rotation.status==="completed"||row.rotation.status==="rejected",
        "A rotation is already in progress for this secret",400);
      const rotation={status:"in-progress",started_by:req.user.email,
        started_at:new Date().toISOString(),checklist:ROTATION_STEPS.map(()=>false),
        evidence:"",note:str(req.body.note,300)};
      await one("update secret_registry set rotation=$1,history=$2,updated_at=now() where id=$3 returning *",
        JSON.stringify(rotation),JSON.stringify(hist(row,req,"rotation-started",rotation.note)),row.id);
      await event(req,"Operations",
        `Rotation started for secret "${row.name}" by ${req.user.email} (checklist in Operations → Secrets)`);
      return res.json(await state(team,{admin}));
    }
    if(action==="toggle"){
      check(row.rotation?.status==="in-progress","No rotation in progress",400);
      const i=num(req.body.step,-1,ROTATION_STEPS.length-1,-1);
      check(i>=0,"Invalid checklist step",400);
      const rotation={...row.rotation,checklist:row.rotation.checklist.map(
        (v,j)=>j===i?!v:v)};
      await one("update secret_registry set rotation=$1,updated_at=now() where id=$2 returning *",
        JSON.stringify(rotation),row.id);
      return res.json(await state(team,{admin}));
    }
    if(action==="complete"){
      check(row.rotation?.status==="in-progress","No rotation in progress",400);
      check(row.rotation.checklist.every(Boolean),
        "Finish every checklist step before completing the rotation",400);
      const evidence=metadata("evidence",req.body.evidence,300);
      check(evidence.length>=3,
        "Record an evidence reference (ticket / change id) — never the secret value",400);
      const rotation={...row.rotation,evidence,
        completed_by:req.user.email,completed_at:new Date().toISOString()};
      if(needsApproval(row.detail)){
        rotation.status="pending-approval";
        await one("update secret_registry set rotation=$1,history=$2,updated_at=now() where id=$3 returning *",
          JSON.stringify(rotation),
          JSON.stringify(hist(row,req,"rotation-pending-approval",evidence)),row.id);
        await event(req,"Operations",
          `Critical production secret "${row.name}" rotation completed by ${req.user.email} `+
          `— awaiting a different administrator's approval (evidence: ${evidence})`);
        return res.json(await state(team,{admin,pending_approval:true}));
      }
      const detail={...row.detail,last_rotated:new Date().toISOString().slice(0,10)};
      rotation.status="completed";
      await one("update secret_registry set detail=$1,rotation=$2,history=$3,updated_at=now() where id=$4 returning *",
        JSON.stringify(detail),JSON.stringify(rotation),
        JSON.stringify(hist(row,req,"rotated",evidence)),row.id);
      await event(req,"Operations",
        `Secret "${row.name}" rotated by ${req.user.email} (evidence: ${evidence}); `+
        `next due in ${detail.policy_days}d`);
      return res.json(await state(team,{admin}));
    }
    if(action==="approve"||action==="reject"){
      check(admin,"Administrator access required to decide rotation approvals",403);
      check(row.rotation?.status==="pending-approval","No rotation awaiting approval",400);
      check(row.rotation.completed_by!==req.user.email,
        "The person who rotated cannot approve their own critical rotation — another administrator must decide",403);
      if(action==="approve"){
        const detail={...row.detail,
          last_rotated:(row.rotation.completed_at||new Date().toISOString()).slice(0,10)};
        const rotation={...row.rotation,status:"completed",
          approved_by:req.user.email,approved_at:new Date().toISOString()};
        await one("update secret_registry set detail=$1,rotation=$2,history=$3,updated_at=now() where id=$4 returning *",
          JSON.stringify(detail),JSON.stringify(rotation),
          JSON.stringify(hist(row,req,"rotation-approved",req.body.note)),row.id);
        await event(req,"Operations",
          `Critical secret "${row.name}" rotation approved by ${req.user.email} `+
          `(rotated by ${row.rotation.completed_by})`);
      }else{
        check(str(req.body.note),"Rejection needs a written reason",400);
        const rotation={...row.rotation,status:"rejected",
          rejected_by:req.user.email,rejection_reason:str(req.body.note,300)};
        await one("update secret_registry set rotation=$1,history=$2,updated_at=now() where id=$3 returning *",
          JSON.stringify(rotation),
          JSON.stringify(hist(row,req,"rotation-rejected",req.body.note)),row.id);
        await event(req,"Operations",
          `Critical secret "${row.name}" rotation rejected by ${req.user.email}: ${str(req.body.note,300)} — date not updated`);
      }
      return res.json(await state(team,{admin}));
    }
    if(action==="archive"||action==="restore"){
      check(admin,"Administrator access required",403);
      await one("update secret_registry set status=$1,history=$2,updated_at=now() where id=$3 returning *",
        action==="archive"?"archived":"active",
        JSON.stringify(hist(row,req,action+"d",req.body.note)),row.id);
      await event(req,"Operations",`Secret "${row.name}" ${action}d`);
      return res.json(await state(team,{admin}));
    }
    bad("Invalid action");
  });
}
