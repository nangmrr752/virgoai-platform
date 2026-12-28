// Backup registry + disaster-recovery drills (Operations → DR).
// Virgo tracks targets, RPO/RTO, scheduled restore-test drills,
// checklists and evidence, computes readiness and raises overdue
// incidents. Virgo NEVER restores, deletes or touches production:
// restores happen outside, evidence is pasted back.
import { many } from "./text.mjs";
const KINDS=["database","kubernetes","object-storage","vm","files","saas","other"];
export const CHECKLIST=["Confirm isolated restore environment","Select backup snapshot within RPO","Restore to isolated environment","Verify data integrity checks","Run application smoke tests","Measure restore duration vs RTO","Record evidence and lessons","Clean up isolated environment"];
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const text=(v,l,max,req=true)=>{if(v==null||v===""){if(req)bad(l+" is required");return"";} if(typeof v!=="string"||v.trim().length>max)bad(l+" too long"); const o=v.trim(); if(req&&!o)bad(l+" is required"); return o;};
const int=(v,l,min,max)=>{const n=Number(v); if(!Number.isInteger(n)||n<min||n>max)bad(l+` must be ${min}-${max}`); return n;};
export function parseEvidence(input){
  if(typeof input!=="string"||!input.trim())bad("Paste restore-test evidence");
  if(input.length>50000)bad("Evidence too large (50 KB max)");
  const s=input;
  const duration=(s.match(/duration[:\s]+(\d+(?:\.\d+)?)\s*(m|min|minutes|h|hours|s|sec)/i)||[]);
  let minutes=null; if(duration[1]){minutes=Number(duration[1]); if(/^h/i.test(duration[2]))minutes*=60; if(/^s/i.test(duration[2]))minutes/=60; minutes=Math.round(minutes*10)/10;}
  const checks={
    restore_ok:/restore (complete|successful|ok|succeeded)|restored successfully/i.test(s),
    integrity_ok:/integrity (ok|passed|verified)|checksum (ok|match|verified)/i.test(s),
    smoke_ok:/smoke (ok|passed)|health ?check (ok|passed|200)/i.test(s),
    failed:/\b(failed|failure|error|corrupt)\b/i.test(s)&&!/no errors|0 errors|without error/i.test(s),
  };
  // Redact secret-like lines, keep bounded excerpt.
  const excerpt=s.split(/\r?\n/).filter(l=>!/(password|secret|token|private_key|credential)/i.test(l)).join("\n").slice(0,4000);
  return {duration_minutes:minutes,checks,excerpt,
    verdict:checks.failed?"failed":(checks.restore_ok&&(checks.integrity_ok||checks.smoke_ok)?"passed":"inconclusive")};
}
export function readiness(targets=[],now=new Date()){
  if(!targets.length)return{score:0,level:"unknown",overdue:0,due_soon:0,passed:0,failed:0,never:0,total:0};
  let points=0,overdue=0,due=0,passed=0,failed=0,never=0;
  for(const t of targets){
    const next=t.next_drill_at?new Date(t.next_drill_at):null;
    const isOver=next&&next<now, isDue=next&&!isOver&&(next-now)<7*864e5;
    if(isOver)overdue++; else if(isDue)due++;
    if(!t.last_drill_at)never++; else if(t.last_result==="passed")passed++; else if(t.last_result==="failed")failed++;
    let p=0;
    if(t.last_result==="passed")p+=50; else if(t.last_result==="failed")p+=15; else if(t.last_drill_at)p+=25;
    if(!isOver&&t.last_drill_at)p+=30; else if(isDue)p+=15;
    if(t.rpo_minutes&&t.rto_minutes)p+=20;
    points+=p;
  }
  const score=Math.round(points/targets.length);
  return{score,level:score>=80?"ready":score>=55?"at-risk":score>=30?"weak":"critical",
    overdue,due_soon:due,passed,failed,never,total:targets.length};
}
export function drillOutcome({evidence,rto_minutes,checklist=[]}){
  const done=checklist.filter(c=>c.done).length;
  const within=evidence.duration_minutes==null?null:evidence.duration_minutes<=rto_minutes;
  const result=evidence.verdict==="failed"||within===false?"failed":
    evidence.verdict==="passed"&&done>=Math.ceil(CHECKLIST.length*0.75)?"passed":"inconclusive";
  return{result,within_rto:within,checklist_done:done,checklist_total:CHECKLIST.length};
}
const pubT=r=>({id:Number(r.id),name:r.name,kind:r.kind,service:r.service,environment:r.environment,
  owner:r.owner,backup_location:r.backup_location,rpo_minutes:r.rpo_minutes,rto_minutes:r.rto_minutes,
  schedule_days:r.schedule_days,last_backup_at:r.last_backup_at,last_drill_at:r.last_drill_at,
  last_result:r.last_result,next_drill_at:r.next_drill_at,notes:r.notes,created_at:r.created_at,
  overdue:r.next_drill_at?new Date(r.next_drill_at)<new Date():false});
const pubD=r=>({id:Number(r.id),target_id:Number(r.target_id),target_name:r.target_name,status:r.status,
  checklist:r.checklist,evidence:r.evidence,result:r.result,duration_minutes:r.duration_minutes,
  within_rto:r.within_rto,started_at:r.started_at,finished_at:r.finished_at,created_at:r.created_at});
export function installDrDrills(app,{one,rows,allow,check,event}){
  const base="/api/operations/dr";
  async function state(team){
    const targets=(await rows("select * from dr_targets where team=$1 order by next_drill_at nulls first,id",team)).map(pubT);
    const drills=(await rows(`select d.*,t.name target_name from dr_drills d join dr_targets t on t.id=d.target_id
      where d.team=$1 order by d.id desc limit 50`,team)).map(pubD);
    return{targets,drills,readiness:readiness(targets),checklist_template:CHECKLIST};
  }
  app.get(base,allow("Operations"),async(req,res)=>res.json({admin:req.user.role==="admin",...(await state(req.user.team))}));
  app.post(base,allow("Operations"),async(req,res)=>{
    const team=req.user.team,admin=req.user.role==="admin",action=req.body?.action;
    check(["create_target","delete_target","start_drill","toggle_step","finish_drill","check_overdue","sample"].includes(action),"Invalid action",400);
    const idOf=(k="id")=>{const id=Number(req.body[k]);check(Number.isSafeInteger(id)&&id>0,"Invalid id",400);return id;};
    if(action==="sample"){
      const t=await one(`insert into dr_targets(team,name,kind,service,environment,owner,backup_location,rpo_minutes,rto_minutes,schedule_days,last_backup_at,next_drill_at,created_by)
        values($1,'prod-postgres','database','checkout','production','platform','s3://backups/prod',60,240,30,now()-interval '2 hours',now()+interval '5 days',$2) returning id`,team,req.user.id);
      await event(req,"Operations","Added sample DR target prod-postgres");
      return res.status(201).json({ok:true,id:Number(t.id),...(await state(team))});
    }
    if(action==="create_target"){
      const kind=req.body.kind; check(KINDS.includes(kind),"Invalid kind",400);
      const schedule=int(req.body.schedule_days??30,"Schedule days",1,365);
      const t=await one(`insert into dr_targets(team,name,kind,service,environment,owner,backup_location,rpo_minutes,rto_minutes,schedule_days,last_backup_at,next_drill_at,notes,created_by)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now()+($10::int||' days')::interval,$12,$13) returning id`,
        team,text(req.body.name,"Name",160),kind,text(req.body.service||req.body.name,"Service",120),
        text(req.body.environment||"production","Environment",60),text(req.body.owner,"Owner",120,false)||null,
        text(req.body.backup_location,"Backup location",240,false)||null,
        int(req.body.rpo_minutes,"RPO minutes",1,10080),int(req.body.rto_minutes,"RTO minutes",1,10080),schedule,
        req.body.last_backup_at||null,text(req.body.notes,"Notes",1000,false)||null,req.user.id);
      await event(req,"Operations","Registered DR target "+req.body.name);
      return res.status(201).json({ok:true,id:Number(t.id),...(await state(team))});
    }
    if(action==="delete_target"){
      check(admin,"Administrator access required",403);
      const r=await one("delete from dr_targets where id=$1 and team=$2 returning name",idOf(),team);
      check(r,"Target not found",404); await event(req,"Operations","Deleted DR target "+r.name);
      return res.json({ok:true,...(await state(team))});
    }
    if(action==="start_drill"){
      const t=await one("select * from dr_targets where id=$1 and team=$2",idOf("target_id"),team);
      check(t,"Target not found",404);
      const checklist=CHECKLIST.map(label=>({label,done:false}));
      const d=await one(`insert into dr_drills(team,target_id,status,checklist,started_at,created_by)
        values($1,$2,'running',$3::jsonb,now(),$4) returning id`,team,t.id,JSON.stringify(checklist),req.user.id);
      await event(req,"Operations",`Started DR drill for ${t.name} (isolated restore only, never production)`);
      return res.status(201).json({ok:true,id:Number(d.id),...(await state(team))});
    }
    if(action==="toggle_step"){
      const d=await one("select * from dr_drills where id=$1 and team=$2",idOf(),team);
      check(d&&d.status==="running","Running drill not found",404);
      const idx=int(req.body.index,"Step",0,CHECKLIST.length-1);
      const checklist=d.checklist.map((c,i)=>i===idx?{...c,done:!c.done,at:new Date().toISOString()}:c);
      await rows("update dr_drills set checklist=$2::jsonb where id=$1",d.id,JSON.stringify(checklist));
      return res.json({ok:true,...(await state(team))});
    }
    if(action==="finish_drill"){
      const d=await one(`select d.*,t.name target_name,t.rto_minutes,t.schedule_days from dr_drills d
        join dr_targets t on t.id=d.target_id where d.id=$1 and d.team=$2`,idOf(),team);
      check(d&&d.status==="running","Running drill not found",404);
      const evidence=parseEvidence(req.body.evidence);
      const outcome=drillOutcome({evidence,rto_minutes:d.rto_minutes,checklist:d.checklist});
      await rows(`update dr_drills set status='finished',evidence=$2::jsonb,result=$3,duration_minutes=$4,
        within_rto=$5,finished_at=now() where id=$1`,d.id,JSON.stringify({...evidence,...outcome}),
        outcome.result,evidence.duration_minutes,outcome.within_rto);
      await rows(`update dr_targets set last_drill_at=now(),last_result=$2,
        next_drill_at=now()+($3::int||' days')::interval where id=$1`,d.target_id,outcome.result,d.schedule_days);
      await event(req,"Operations",`DR drill ${outcome.result} for ${d.target_name}`+
        (evidence.duration_minutes?` in ${evidence.duration_minutes} min (RTO ${d.rto_minutes})`:""));
      return res.json({ok:true,result:outcome.result,...(await state(team))});
    }
    // check_overdue: raise deduped incidents
    const overdue=await rows("select * from dr_targets where team=$1 and next_drill_at<now()",team);
    let created=0;
    for(const t of overdue){
      const key="dr-overdue:"+t.id;
      const existing=await one("select id from security_incidents where team=$1 and group_key=$2 and status not in ('resolved','closed')",team,key).catch(()=>null);
      if(existing)continue;
      const ins=await one(`insert into security_incidents(team,group_key,source,title,severity,summary,first_seen,last_seen,occurrence_count)
        values($1,$2,'dr-drill',$3,'high',$4,now(),now(),1) returning id`,team,key,
        `DR drill overdue: ${t.name}`,
        `Restore test for ${t.service} (${t.environment}) was due ${t.next_drill_at}. RPO ${t.rpo_minutes}m, RTO ${t.rto_minutes}m. Run an isolated restore drill and record evidence in Operations → DR.`).catch(()=>null);
      if(ins)created++;
    }
    await event(req,"Operations",`DR overdue check: ${overdue.length} overdue, ${many(created, "incident(s)")} raised`);
    return res.json({ok:true,overdue:overdue.length,incidents_created:created,...(await state(team))});
  });
}
