// Vendor risk & SLA credits (Operations → Vendors): registry of
// vendor contracts with SLA targets and monthly fees, outage log,
// deterministic credit-tier calculation, claim draft, and a risk
// score from criticality, spend concentration, renewal horizon,
// exit-plan/owner gaps and SLA breaches. Virgo tracks and drafts
// only — it never contacts vendors or files claims itself.
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const num=(v,lo,hi,dflt)=>{const n=Number(v);return Number.isFinite(n)?Math.min(hi,Math.max(lo,n)):dflt;};
export const CRITICALITY=["low","medium","high","critical"];
export function validateVendor(input={}){
  const v={
    name:str(input.name,120),
    service:str(input.service,160),
    category:str(input.category||"SaaS",60),
    criticality:CRITICALITY.includes(input.criticality)?input.criticality:"medium",
    monthly_fee:num(input.monthly_fee,0,10000000,0),
    currency:str(input.currency||"USD",8).toUpperCase()||"USD",
    sla_target_percent:num(input.sla_target_percent,50,100,99.9),
    renewal_date:input.renewal_date&&Number.isFinite(Date.parse(input.renewal_date))
      ?new Date(input.renewal_date).toISOString().slice(0,10):null,
    owner:str(input.owner,120),
    contact:str(input.contact,160),
    data_sensitivity:["none","internal","confidential","regulated"].includes(input.data_sensitivity)
      ?input.data_sensitivity:"internal",
    exit_plan:str(input.exit_plan,1000),
    backup_provider:str(input.backup_provider,160),
    notes:str(input.notes,1000),
  };
  if(!v.name)bad("Name the vendor");
  if(!v.service)bad("Name the service you buy from this vendor");
  if(v.sla_target_percent>=100)bad("SLA target must be below 100% — 100% allows zero downtime and no credit math");
  return v;
}
export function validateOutage(input={}){
  const start=Date.parse(input.started_at||""),end=Date.parse(input.ended_at||"");
  if(!Number.isFinite(start))bad("Outage start time is required");
  if(!Number.isFinite(end)||end<=start)bad("Outage end must be after its start");
  const minutes=Math.round((end-start)/60000);
  if(minutes>60*24*62)bad("Outage longer than 62 days — split it per month");
  return {started_at:new Date(start).toISOString(),ended_at:new Date(end).toISOString(),
    minutes,severity:["minor","major","critical"].includes(input.severity)?input.severity:"major",
    summary:str(input.summary,500),reference:str(input.reference,160)};
}
export function periodBounds(period){
  const m=/^(\d{4})-(\d{2})$/.exec(str(period,7));
  const now=new Date();
  const y=m?Number(m[1]):now.getUTCFullYear(),mo=m?Number(m[2])-1:now.getUTCMonth();
  const start=Date.UTC(y,mo,1),end=Date.UTC(y,mo+1,1);
  return {period:`${y}-${String(mo+1).padStart(2,"0")}`,start,end,
    minutes:Math.round((end-start)/60000)};
}
// Credit tiers by how far monthly uptime fell below the SLA target:
// within target 0%, then 10 / 25 / 50% of the monthly fee.
export function creditFor(vendor,outages=[],period){
  const b=periodBounds(period);
  let downtime=0;const included=[];
  for(const o of outages||[]){
    const s=Math.max(Date.parse(o.started_at),b.start),e=Math.min(Date.parse(o.ended_at),b.end);
    if(e>s){downtime+=Math.round((e-s)/60000);included.push(o);}
  }
  const uptime=100*(1-downtime/b.minutes);
  const allowed=Math.floor((1-vendor.sla_target_percent/100)*b.minutes);
  const shortfall=vendor.sla_target_percent-uptime;
  const pct=shortfall<=0?0:shortfall<=0.5?10:shortfall<=1.5?25:50;
  return {period:b.period,downtime_minutes:downtime,allowed_minutes:allowed,
    uptime_percent:Number(uptime.toFixed(4)),breach:shortfall>0,
    credit_percent:pct,
    credit_amount:Number((vendor.monthly_fee*pct/100).toFixed(2)),
    outages:included};
}
export function riskScore(vendor,ctx={}){
  let score={low:5,medium:15,high:30,critical:45}[vendor.criticality]??15;
  const reasons=[`Criticality ${vendor.criticality} (+${score})`];
  const share=ctx.total_fee>0?vendor.monthly_fee/ctx.total_fee:0;
  if(share>=0.5){score+=20;reasons.push(`Spend concentration ${Math.round(share*100)}% of vendor fees (+20)`);}
  else if(share>=0.3){score+=12;reasons.push(`Spend concentration ${Math.round(share*100)}% of vendor fees (+12)`);}
  else if(share>0)reasons.push(`Spend concentration ${Math.round(share*100)}% of vendor fees (+0)`);
  const days=vendor.renewal_date
    ?Math.ceil((Date.parse(vendor.renewal_date)-Date.now())/86400000):null;
  if(days==null){score+=6;reasons.push("No renewal date tracked (+6)");}
  else if(days<0){score+=15;reasons.push(`Contract renewal date passed ${-days}d ago (+15)`);}
  else if(days<=30){score+=12;reasons.push(`Renewal in ${days}d — renegotiate/exit window closing (+12)`);}
  else if(days<=90){score+=6;reasons.push(`Renewal in ${days}d (+6)`);}
  else reasons.push(`Renewal in ${days}d (+0)`);
  if(!vendor.exit_plan){score+=12;reasons.push("No exit plan documented (+12)");}
  if(!vendor.backup_provider&&["high","critical"].includes(vendor.criticality)){
    score+=8;reasons.push("No backup provider for a high-criticality service (+8)");}
  if(!vendor.owner){score+=6;reasons.push("No internal owner (+6)");}
  if(["confidential","regulated"].includes(vendor.data_sensitivity)){
    score+=8;reasons.push(`Holds ${vendor.data_sensitivity} data (+8)`);}
  if(ctx.credit?.breach){score+=10;reasons.push(`SLA breached in ${ctx.credit.period} (+10)`);}
  score=Math.min(100,score);
  return {score,level:score>=70?"high":score>=40?"medium":"low",
    renewal_days:days,spend_share_percent:Number((share*100).toFixed(1)),reasons};
}
export function claimDraft(vendor,credit){
  if(!credit.breach)return "";
  const lines=credit.outages.map(o=>
    `- ${o.started_at} → ${o.ended_at} (${o.minutes} min, ${o.severity})${o.summary?` — ${o.summary}`:""}${o.reference?` [${o.reference}]`:""}`);
  return [`Subject: SLA credit claim — ${vendor.service} (${credit.period})`,"",
    `Hello ${vendor.name} team,`,"",
    `Our records show ${credit.downtime_minutes} minutes of downtime in ${credit.period}, `+
    `for monthly uptime of ${credit.uptime_percent}% against the contracted `+
    `${vendor.sla_target_percent}% SLA (allowed downtime ${credit.allowed_minutes} minutes).`,
    "","Outages:",...lines,"",
    `Per the SLA credit tiers this is a ${credit.credit_percent}% credit on the `+
    `${vendor.currency} ${vendor.monthly_fee.toFixed(2)} monthly fee = `+
    `${vendor.currency} ${credit.credit_amount.toFixed(2)}.`,
    "Please confirm the credit on our next invoice, or share your measurements if they differ.",
    "",vendor.owner?`— ${vendor.owner}`:"— Operations",
    "","(Draft prepared in Virgo; review contract terms before sending.)"].join("\n");
}
const pub=(r,ctx,period)=>{
  const credit=creditFor(r.detail,r.outages||[],period);
  return {id:Number(r.id),name:r.name,status:r.status,detail:r.detail,
    outages:r.outages||[],credit,risk:riskScore(r.detail,{...ctx,credit}),
    claim:claimDraft(r.detail,credit),
    created_at:r.created_at,updated_at:r.updated_at};
};
export function installVendors(app,{one,rows,allow,check,event}){
  const base="/api/operations/vendors";
  async function state(team,period){
    const list=await rows("select * from vendor_contracts where team=$1 order by id desc limit 100",team).catch(()=>[]);
    const active=list.filter(r=>r.status==="active");
    const total_fee=active.reduce((a,r)=>a+(r.detail.monthly_fee||0),0);
    const vendors=list.map(r=>pub(r,{total_fee},period));
    return {vendors,summary:{
      total:active.length,
      monthly_fee:Number(total_fee.toFixed(2)),
      breaches:vendors.filter(v=>v.status==="active"&&v.credit.breach).length,
      credits_due:Number(vendors.filter(v=>v.status==="active")
        .reduce((a,v)=>a+v.credit.credit_amount,0).toFixed(2)),
      high_risk:vendors.filter(v=>v.status==="active"&&v.risk.level==="high").length,
      renewals_90d:vendors.filter(v=>v.status==="active"&&v.risk.renewal_days!=null
        &&v.risk.renewal_days<=90).length,
      period:periodBounds(period).period}};
  }
  app.get(base,allow("Operations"),async(req,res)=>
    res.json(await state(req.user.team,req.query.period)));
  app.post(base,allow("Operations"),async(req,res)=>{
    const action=req.body?.action,team=req.user.team,period=req.body?.period;
    if(action==="create"){
      const detail=validateVendor(req.body.vendor||req.body);
      const row=await one(`insert into vendor_contracts(team,name,status,detail,created_by)
        values($1,$2,'active',$3,$4) returning *`,team,detail.name,
        JSON.stringify(detail),req.user.id);
      await event(req,"Operations",
        `Vendor "${detail.name}" (${detail.service}, ${detail.criticality}, SLA ${detail.sla_target_percent}%, ${detail.currency} ${detail.monthly_fee}/mo) registered`);
      return res.status(201).json(await state(team,period));
    }
    const row=await one("select * from vendor_contracts where team=$1 and id=$2",
      team,Number(req.body?.id)||0);
    check(row,"Vendor not found",404);
    if(action==="outage"){
      check(row.status==="active","Archived vendors take no new outages",400);
      const outage=validateOutage(req.body.outage||req.body);
      const outages=[...(row.outages||[]),outage]
        .sort((a,b)=>a.started_at.localeCompare(b.started_at)).slice(-200);
      await one("update vendor_contracts set outages=$1,updated_at=now() where id=$2 returning *",
        JSON.stringify(outages),row.id);
      const credit=creditFor(row.detail,outages,period);
      await event(req,"Operations",
        `Vendor outage logged for "${row.name}": ${outage.minutes}m ${outage.severity}`+
        (credit.breach?` — SLA breached in ${credit.period}, credit ${credit.credit_percent}% (${row.detail.currency} ${credit.credit_amount})`:""));
      return res.json(await state(team,period));
    }
    if(action==="archive"||action==="restore"){
      check(req.user.role==="admin","Administrator access required",403);
      await one("update vendor_contracts set status=$1,updated_at=now() where id=$2 returning *",
        action==="archive"?"archived":"active",row.id);
      await event(req,"Operations",`Vendor "${row.name}" ${action==="archive"?"archived":"restored"}`);
      return res.json(await state(team,period));
    }
    bad("Invalid action");
  });
}
