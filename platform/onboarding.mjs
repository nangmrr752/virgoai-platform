// Guided onboarding wizard (Overview -> checklist card + first-run overlay).
// Six steps walk a new administrator through organization, model,
// connectors, security, team and a demo/finish step. Progress, resume
// point, skipped steps and dismissal persist per person + workspace, so
// closing the wizard never loses place. Steps are a checklist with deep
// links into the real feature pages; the wizard itself changes nothing
// else in the workspace, and honest signals (org/model/team/vendor
// counts) are reported as observed, never invented.
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
export const ONBOARDING_STEPS=[
 {id:"organization",hash:"#Admin/people"},
 {id:"model",hash:"#Admin/models"},
 {id:"connectors",hash:"#Connect/connectors"},
 {id:"security",hash:"#Security/ai-defense"},
 {id:"team",hash:"#Admin/people"},
 {id:"demo",hash:"#Connect/vendor-validation"}];
export const ONBOARDING_STEP_IDS=ONBOARDING_STEPS.map(s=>s.id);
const cleanList=(v)=>[...new Set((Array.isArray(v)?v:[])
 .filter(id=>ONBOARDING_STEP_IDS.includes(id)))];
export function onboardingProgress(state={}){
 const completed=cleanList(state.completed_steps);
 const skipped=cleanList(state.skipped_steps)
  .filter(id=>!completed.includes(id));
 const done=completed.length+skipped.length;
 const next=ONBOARDING_STEP_IDS.find(id=>
  !completed.includes(id)&&!skipped.includes(id))||null;
 return {completed_steps:completed,skipped_steps:skipped,
  done,total:ONBOARDING_STEP_IDS.length,
  percent:Math.round(done/ONBOARDING_STEP_IDS.length*100),
  next_step:next,finished:done===ONBOARDING_STEP_IDS.length};}
export function applyOnboardingAction(state={},input={}){
 const action=String(input.action||"");
 const step=String(input.step||"");
 const progress=onboardingProgress(state);
 let {completed_steps:completed,skipped_steps:skipped}=progress;
 let status=state.status||"not_started";
 let current=ONBOARDING_STEP_IDS.includes(state.current_step)
  ?state.current_step:(progress.next_step||ONBOARDING_STEP_IDS[0]);
 const needStep=()=>{if(!ONBOARDING_STEP_IDS.includes(step))
  bad(`step must be one of ${ONBOARDING_STEP_IDS.join(", ")}`);};
 if(action==="start"||action==="resume"){
  if(status==="completed")bad("Onboarding is already completed; reset to run it again");
  status="in_progress";
  if(step){needStep();current=step;}
  else current=progress.next_step||current;
 }else if(action==="complete_step"||action==="skip_step"){
  needStep();status="in_progress";
  if(action==="complete_step"){
   completed=[...new Set([...completed,step])];
   skipped=skipped.filter(id=>id!==step);
  }else if(!completed.includes(step)){
   skipped=[...new Set([...skipped,step])];
  }
  const after=onboardingProgress(
   {completed_steps:completed,skipped_steps:skipped});
  current=after.next_step||step;
  if(after.finished)status="completed";
 }else if(action==="goto"){
  needStep();status="in_progress";current=step;
 }else if(action==="dismiss"){
  if(status!=="completed")status="dismissed";
 }else if(action==="finish"){
  status="completed";
  completed=[...new Set([...completed,
   ...ONBOARDING_STEP_IDS.filter(id=>!skipped.includes(id))])];
  current=ONBOARDING_STEP_IDS.at(-1);
 }else if(action==="reset"){
  status="in_progress";completed=[];skipped=[];
  current=ONBOARDING_STEP_IDS[0];
 }else bad("action must be start, resume, goto, complete_step, skip_step, dismiss, finish or reset");
 return {status,current_step:current,completed_steps:completed,
  skipped_steps:skipped};}
async function onboardingSignals({one},team){
 const safe=async(sql,...args)=>{try{return await one(sql,...args);}
  catch{return null;}};
 const org=await safe("select name,models from org");
 const people=await safe(
  "select count(*)::int n from people where team=$1 and role!='disabled'",team);
 const vendors=await safe(
  "select count(*)::int n from vendor_validation_targets where team=$1",team);
 return {organization:org?.name||null,
  model_configured:Boolean(org?.models?.Chat),
  model:org?.models?.Chat||null,
  people:people?.n??null,
  vendor_targets:vendors?.n??null,
  fresh_workspace:(people?.n??99)<=1&&(vendors?.n??99)===0};}
export async function onboardingState({one},user){
 const row=await one(
  "select * from onboarding_state where team=$1 and person_id=$2",
  user.team,user.id).catch(()=>null);
 const base=row||{status:"not_started",
  current_step:ONBOARDING_STEP_IDS[0],completed_steps:[],
  skipped_steps:[],started_at:null,updated_at:null,completed_at:null};
 const progress=onboardingProgress(base);
 return {status:base.status,current_step:base.current_step,
  ...progress,steps:ONBOARDING_STEPS,
  started_at:base.started_at,updated_at:base.updated_at,
  completed_at:base.completed_at,
  admin:user.role==="admin",
  signals:await onboardingSignals({one},user.team)};}
export function installOnboarding(app,{one,check,event}){
 const base="/api/onboarding";
 app.get(base,async(req,res)=>{
  res.json(await onboardingState({one},req.user));});
 app.post(base,async(req,res)=>{
  const current=await onboardingState({one},req.user);
  const next=applyOnboardingAction(current,req.body||{});
  await one(`insert into onboarding_state
   (team,person_id,status,current_step,completed_steps,skipped_steps,
    started_at,completed_at)
   values($1,$2,$3,$4,$5,$6,now(),
    case when $3='completed' then now() end)
   on conflict(team,person_id) do update set
    status=excluded.status,current_step=excluded.current_step,
    completed_steps=excluded.completed_steps,
    skipped_steps=excluded.skipped_steps,
    started_at=coalesce(onboarding_state.started_at,now()),
    completed_at=case when excluded.status='completed'
     then coalesce(onboarding_state.completed_at,now())
     when excluded.status='in_progress' then null
     else onboarding_state.completed_at end,
    updated_at=now()
   returning id`,req.user.team,req.user.id,next.status,
   next.current_step,JSON.stringify(next.completed_steps),
   JSON.stringify(next.skipped_steps));
  if(next.status==="completed"&&current.status!=="completed")
   await event(req,"Overview",
    "Guided onboarding completed ("+
    next.completed_steps.length+" done, "+
    next.skipped_steps.length+" skipped)");
  res.json(await onboardingState({one},req.user));});}
