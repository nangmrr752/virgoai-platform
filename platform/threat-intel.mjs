// Threat intel CVE watch (Operations → Governance → Intel): ingest a
// CISA Known Exploited Vulnerabilities (KEV) catalog, a FIRST EPSS
// score export, an NVD-style feed, or a generic JSON/CSV list; score
// patch priority from known exploitation, ransomware use, EPSS, CVSS
// and KEV due dates; and match every CVE against the components in
// the workspace's latest SBOM snapshots (exact CVE-id match on a
// component's reported vulnerabilities, plus a clearly-labelled
// product-name possible match). Virgo fetches no feed itself and
// never patches anything — it watches what you paste/upload; see
// docs/threat-intel.md.
import { many } from "./text.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=300)=>String(v??"").trim().slice(0,max);
const MAX_CONTENT=1000000,MAX_ENTRIES=5000;
const CVE_RE=/^CVE-\d{4}-\d{4,}$/i;
const num=v=>{const n=Number(v);return Number.isFinite(n)?n:null;};
const clamp01=v=>v==null?null:Math.min(1,Math.max(0,v));
function normSeverity(s,cvss){
  const t=str(s,30).toLowerCase();
  if(["critical","high","medium","low","info"].includes(t))return t;
  if(cvss==null)return "unknown";
  return cvss>=9?"critical":cvss>=7?"high":cvss>=4?"medium":
    cvss>0?"low":"info";
}
function baseEntry(e){
  const cve=str(e.cve,40).toUpperCase();
  const cvss=num(e.cvss);
  return {cve,vendor:str(e.vendor,120),product:str(e.product,160),
    title:str(e.title,240),description:str(e.description,400),
    severity:normSeverity(e.severity,cvss),
    cvss:cvss!=null?Math.min(10,Math.max(0,cvss)):null,
    epss:clamp01(num(e.epss)),percentile:clamp01(num(e.percentile)),
    kev:e.kev===true,ransomware:e.ransomware===true,
    date_added:str(e.date_added,30),due_date:str(e.due_date,30),
    required_action:str(e.required_action,300),
    fixed:str(e.fixed,120),source:str(e.source,40)};
}
function finish(format,entries){
  const byCve=new Map();
  for(const raw of entries.slice(0,MAX_ENTRIES)){
    const e=baseEntry(raw);
    if(!CVE_RE.test(e.cve))continue;
    const prev=byCve.get(e.cve);
    if(!prev){byCve.set(e.cve,e);continue;}
    // Merge duplicate CVE rows (e.g. KEV row + EPSS row pasted together):
    // keep the richest fields, exploitation flags always win.
    for(const k of ["vendor","product","title","description","date_added",
      "due_date","required_action","fixed","source"])
      if(!prev[k]&&e[k])prev[k]=e[k];
    if(prev.cvss==null)prev.cvss=e.cvss;
    if(prev.epss==null)prev.epss=e.epss;
    if(prev.percentile==null)prev.percentile=e.percentile;
    if(prev.severity==="unknown")prev.severity=e.severity;
    prev.kev=prev.kev||e.kev;prev.ransomware=prev.ransomware||e.ransomware;
  }
  const list=[...byCve.values()];
  if(!list.length)bad("No CVE entries found in that feed");
  return {format,entries:list};
}
const kevEntry=v=>({cve:v.cveID||v.cve,vendor:v.vendorProject,
  product:v.product,title:v.vulnerabilityName,
  description:v.shortDescription,kev:true,
  ransomware:/^known$/i.test(str(v.knownRansomwareCampaignUse,10)),
  date_added:v.dateAdded,due_date:v.dueDate,
  required_action:v.requiredAction,source:"CISA KEV"});
const epssEntry=v=>({cve:v.cve,epss:v.epss,percentile:v.percentile,
  date_added:v.date,source:"FIRST EPSS"});
function nvdEntry(item){
  const c=item.cve||item;
  const metric=c.metrics?.cvssMetricV31?.[0]||c.metrics?.cvssMetricV30?.[0]||
    c.metrics?.cvssMetricV2?.[0];
  const desc=(c.descriptions||[]).find(d=>d.lang==="en")?.value;
  const product=(c.configurations||[]).flatMap(x=>x.nodes||[])
    .flatMap(n=>n.cpeMatch||[]).map(m=>String(m.criteria||"").split(":")[4])
    .filter(Boolean)[0];
  return {cve:c.id,product:product?product.replace(/_/g," "):"",
    description:desc,cvss:metric?.cvssData?.baseScore,
    severity:metric?.cvssData?.baseSeverity||metric?.baseSeverity,
    date_added:str(c.published,30),source:"NVD"};
}
function genericEntry(c){
  return {cve:c.cve||c.cveID||c.cve_id||c.id,
    vendor:c.vendor||c.vendorProject,product:c.product||c.component,
    title:c.title||c.vulnerabilityName||c.name,
    description:c.description||c.shortDescription||c.summary,
    severity:c.severity,cvss:c.cvss??c.cvss_score??c.score,
    epss:c.epss,percentile:c.percentile,
    kev:c.kev===true||/^(true|yes|known)$/i.test(str(c.kev,10)),
    ransomware:c.ransomware===true||
      /^(true|yes|known)$/i.test(str(c.ransomware??
        c.knownRansomwareCampaignUse,10)),
    date_added:c.date_added||c.dateAdded||c.date,
    due_date:c.due_date||c.dueDate||c.due,
    required_action:c.required_action||c.requiredAction,
    fixed:c.fixed||c.fixed_version,source:c.source||"generic"};
}
export function parseThreatIntel(text){
  const raw=String(text??"");
  if(!raw.trim())bad("Paste or upload a KEV / EPSS / CVE feed first");
  if(raw.length>MAX_CONTENT)
    bad(`Feed is too large (max ${MAX_CONTENT/1000} KB pasted; trim or split it)`);
  let data=null;
  try{data=JSON.parse(raw);}catch{/* CSV below */}
  if(data&&typeof data==="object"){
    const vulns=Array.isArray(data.vulnerabilities)?data.vulnerabilities:null;
    if(vulns?.some(v=>v.cveID||v.vendorProject))
      return finish("CISA KEV",vulns.map(kevEntry));
    if(vulns?.some(v=>v.cve?.id))
      return finish("NVD",vulns.map(nvdEntry));
    if(Array.isArray(data.data)&&data.data.some(v=>v.epss!==undefined))
      return finish("FIRST EPSS",data.data.map(epssEntry));
    const items=Array.isArray(data)?data:
      Array.isArray(data.entries)?data.entries:
      Array.isArray(data.cves)?data.cves:
      Array.isArray(data.data)?data.data:vulns;
    if(items){
      // Mixed paste: route each row by its shape so a KEV list and an
      // EPSS list combined in one array merge per CVE.
      return finish("JSON",items.map(v=>
        v.cveID||v.vendorProject?kevEntry(v):
        v.cve?.id?nvdEntry(v):
        v.epss!==undefined&&!v.product&&!v.title?epssEntry(v):
        genericEntry(v)));
    }
    bad("Unrecognized JSON — expected a CISA KEV catalog "+
      "({vulnerabilities:[{cveID,…}]}), a FIRST EPSS export "+
      "({data:[{cve,epss,percentile}]}), NVD-style vulnerabilities, "+
      "or {entries:[{cve,product,epss,kev}]}");
  }
  // CSV: EPSS daily file (leading #-comment lines) or generic header CSV.
  const lines=raw.split(/\r?\n/).filter(l=>l.trim()&&!l.trim().startsWith("#"));
  if(lines.length<2)bad("Could not parse that feed (JSON or CSV expected)");
  const splitCsv=line=>line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .map(x=>x.trim().replace(/^"|"$/g,""));
  const head=splitCsv(lines[0]).map(h=>h.toLowerCase());
  const idx=k=>head.findIndex(h=>h.includes(k));
  const col={cve:idx("cve"),epss:idx("epss"),percentile:idx("percentile"),
    vendor:idx("vendor"),product:idx("product"),title:idx("title"),
    severity:idx("severity"),cvss:idx("cvss"),kev:idx("kev"),
    ransomware:idx("ransomware"),due:idx("due"),fixed:idx("fixed"),
    date:idx("date")};
  if(col.cve<0)bad("CSV needs a header row with a cve column");
  const entries=lines.slice(1).map(line=>{
    const cells=splitCsv(line),get=k=>col[k]>=0?cells[col[k]]:"";
    return genericEntry({cve:get("cve"),epss:get("epss")||undefined,
      percentile:get("percentile")||undefined,vendor:get("vendor"),
      product:get("product"),title:get("title"),severity:get("severity"),
      cvss:get("cvss")||undefined,kev:get("kev"),
      ransomware:get("ransomware"),due_date:get("due"),
      fixed:get("fixed"),date_added:get("date"),
      source:col.epss>=0&&col.product<0?"FIRST EPSS":"CSV"});
  });
  return finish(col.epss>=0&&col.product<0?"FIRST EPSS CSV":"CSV",entries);
}
const normName=s=>str(s,200).toLowerCase().replace(/[^a-z0-9]+/g,"");
export function matchSbom(entries,sbomApps){
  // sbomApps: [{app, components:[{name,version,ecosystem,purl,vulns:[{id}]}]}]
  const byCve=new Map(),byName=[];
  for(const {app,components} of sbomApps||[])
    for(const c of components||[]){
      for(const v of c.vulns||[]){
        const id=str(v.id,40).toUpperCase();
        if(!CVE_RE.test(id))continue;
        if(!byCve.has(id))byCve.set(id,[]);
        byCve.get(id).push({app,component:c.name,version:c.version||"",
          ecosystem:c.ecosystem||"",match:"cve"});
      }
      const key=normName(c.name);
      if(key.length>=3)byName.push({key,app,component:c.name,
        version:c.version||"",ecosystem:c.ecosystem||""});
    }
  for(const e of entries){
    const exact=byCve.get(e.cve)||[];
    const seen=new Set(exact.map(m=>`${m.app}|${m.component}|${m.version}`));
    const productKey=normName(e.product);
    const possible=[];
    if(productKey.length>=3)
      for(const n of byName){
        if(seen.has(`${n.app}|${n.component}|${n.version}`))continue;
        if(n.key===productKey||n.key.startsWith(productKey)||
           productKey.startsWith(n.key)){
          possible.push({...n,match:"product"});
          seen.add(`${n.app}|${n.component}|${n.version}`);
        }
      }
    e.matches=[...exact,...possible].slice(0,20);
    e.match_level=exact.length?"confirmed":possible.length?"possible":"none";
  }
  return entries;
}
export function scoreEntry(e,now=new Date()){
  let score=0;const reasons=[];
  const add=(pts,why)=>{score+=pts;reasons.push(`${why} (+${pts})`);};
  if(e.kev)add(45,"CISA KEV — known exploited in the wild");
  if(e.ransomware)add(15,"known ransomware campaign use");
  if(e.epss!=null&&e.epss>0)
    add(Math.round(e.epss*30),
      `EPSS ${(e.epss*100).toFixed(1)}% exploit probability`+
      (e.percentile!=null?` (${(e.percentile*100).toFixed(1)}th percentile)`:""));
  if(e.cvss!=null&&e.cvss>0)
    add(Math.round(e.cvss*1.5),`CVSS ${e.cvss} (${e.severity})`);
  else if(e.severity==="critical")add(14,"critical severity");
  else if(e.severity==="high")add(10,"high severity");
  if(e.due_date){
    const due=Date.parse(e.due_date);
    if(Number.isFinite(due)){
      const days=Math.floor((due-now.getTime())/86400000);
      if(days<0)add(10,`KEV due date passed ${-days}d ago (${e.due_date})`);
      else if(days<=7)add(6,`KEV due in ${days}d (${e.due_date})`);
    }
  }
  if(e.match_level==="confirmed")
    add(10,"confirmed in your SBOM components");
  else if(e.match_level==="possible")
    add(4,"product name matches an SBOM component — verify version");
  score=Math.min(100,score);
  return {score,level:score>=70?"critical":score>=45?"high":
    score>=20?"medium":score>0?"low":"ok",reasons};
}
export function analyzeThreatIntel(parsed,sbomApps=[],now=new Date()){
  const entries=matchSbom(parsed.entries.map(e=>({...e})),sbomApps)
    .map(e=>{const s=scoreEntry(e,now);
      return {...e,priority:s.score,level:s.level,reasons:s.reasons};})
    .sort((x,y)=>y.priority-x.priority||x.cve.localeCompare(y.cve));
  entries.forEach((e,i)=>e.ref=`T${i+1}`);
  const count=f=>entries.filter(f).length;
  const matched=entries.filter(e=>e.match_level!=="none");
  const summary={total:entries.length,kev:count(e=>e.kev),
    ransomware:count(e=>e.ransomware),
    high_epss:count(e=>e.epss!=null&&e.epss>=0.5),
    critical:count(e=>e.severity==="critical"),
    overdue:count(e=>e.due_date&&Date.parse(e.due_date)<now.getTime()),
    matched:matched.length,
    confirmed:count(e=>e.match_level==="confirmed"),
    possible:count(e=>e.match_level==="possible"),
    matched_kev:count(e=>e.kev&&e.match_level!=="none"),
    matched_ransomware:count(e=>e.ransomware&&e.match_level!=="none"),
    apps:(sbomApps||[]).length,
    components:(sbomApps||[]).reduce((n,a)=>n+(a.components||[]).length,0),
    risk:entries.length?Math.max(...entries.map(e=>e.priority)):0};
  // Gate is about *your* exposure: an unmatched KEV entry is watch-only.
  summary.gate=summary.matched_kev||summary.matched_ransomware||
      matched.some(e=>e.priority>=70)?"block":
    matched.length?"caution":"proceed";
  summary.reasons=[];
  if(summary.matched_kev)
    summary.reasons.push(`${many(summary.matched_kev, "known-exploited CVE(s)")} match your SBOM`);
  if(summary.matched_ransomware)
    summary.reasons.push(`${many(summary.matched_ransomware, "matched CVE(s)")} used in ransomware campaigns`);
  if(summary.confirmed)
    summary.reasons.push(`${many(summary.confirmed, "CVE(s)")} confirmed on SBOM components`);
  if(summary.possible)
    summary.reasons.push(`${many(summary.possible, "possible product-name match(es)")} to verify`);
  if(summary.overdue)
    summary.reasons.push(`${many(summary.overdue, "KEV due date(s)")} passed`);
  if(!summary.reasons.length)
    summary.reasons.push(summary.apps?
      "no feed CVE matches your SBOM components":
      "no SBOM ingested yet — ingest one under Governance → SBOM to match");
  return {format:parsed.format,entries,summary};
}
export function diffThreatIntel(prev,curr){
  if(!prev)return null;
  const before=new Map(prev.entries.map(e=>[e.cve,e]));
  const after=new Map(curr.entries.map(e=>[e.cve,e]));
  const added=[...after.values()].filter(e=>!before.has(e.cve))
    .map(e=>e.cve);
  const removed=[...before.values()].filter(e=>!after.has(e.cve))
    .map(e=>e.cve);
  const newly_kev=[],newly_matched=[],match_resolved=[],epss_jump=[],
    newly_ransomware=[];
  for(const e of after.values()){
    const b=before.get(e.cve);if(!b)continue;
    if(!b.kev&&e.kev)newly_kev.push(e.cve);
    if(!b.ransomware&&e.ransomware)newly_ransomware.push(e.cve);
    if(b.match_level==="none"&&e.match_level!=="none")
      newly_matched.push(`${e.cve} (${e.match_level})`);
    if(b.match_level!=="none"&&e.match_level==="none")
      match_resolved.push(e.cve);
    if(b.epss!=null&&e.epss!=null&&e.epss-b.epss>=0.2)
      epss_jump.push(`${e.cve} EPSS ${(b.epss*100).toFixed(0)}% → `+
        `${(e.epss*100).toFixed(0)}%`);
  }
  const cap=a=>a.slice(0,50);
  return {added:cap(added),removed:cap(removed),newly_kev:cap(newly_kev),
    newly_ransomware:cap(newly_ransomware),
    newly_matched:cap(newly_matched),match_resolved:cap(match_resolved),
    epss_jump:cap(epss_jump),
    counts:{added:added.length,removed:removed.length,
      newly_kev:newly_kev.length,newly_ransomware:newly_ransomware.length,
      newly_matched:newly_matched.length,
      match_resolved:match_resolved.length,epss_jump:epss_jump.length},
    risk_before:prev.summary.risk,risk_after:curr.summary.risk};
}
export const SAMPLE_THREAT_INTEL=JSON.stringify({entries:[
  {cve:"CVE-2021-44228",vendor:"Apache",product:"log4j-core",
   title:"Apache Log4j2 Remote Code Execution Vulnerability",
   description:"JNDI features in Log4j2 allow remote code execution (Log4Shell).",
   severity:"critical",cvss:10,epss:0.975,percentile:0.999,kev:true,
   ransomware:true,date_added:"2021-12-10",due_date:"2021-12-24",
   required_action:"Upgrade Log4j2 to a fixed release or remove JndiLookup.",
   fixed:"2.17.1",source:"sample"},
  {cve:"CVE-2021-23337",vendor:"lodash",product:"lodash",
   title:"lodash command injection via template",
   severity:"high",cvss:7.2,epss:0.42,percentile:0.97,kev:false,
   fixed:"4.17.21",source:"sample"},
  {cve:"CVE-2024-29041",vendor:"Express",product:"express",
   title:"Express open redirect in malformed URLs",
   severity:"medium",cvss:6.1,epss:0.08,percentile:0.9,kev:false,
   fixed:"4.19.2",source:"sample"},
  {cve:"CVE-2023-44487",vendor:"IETF",product:"http2",
   title:"HTTP/2 rapid reset denial of service",
   severity:"high",cvss:7.5,epss:0.61,percentile:0.99,kev:true,
   date_added:"2023-10-10",due_date:"2023-10-31",source:"sample"},
  {cve:"CVE-2025-0001",vendor:"Example",product:"unrelated-widget",
   title:"Example low-risk issue in a product you do not run",
   severity:"low",cvss:3.1,epss:0.001,percentile:0.2,kev:false,
   source:"sample"}]},null,1);
export function installThreatIntel(app,{one,rows,allow,check,event}){
  const base="/api/operations/threat-intel";
  async function sbomApps(team){
    const snaps=await rows(
      "select * from sbom_snapshots where team=$1 and status='active' order by id desc limit 50",team)
      .catch(()=>[]);
    const latest=new Map();
    for(const s of snaps)if(!latest.has(s.name))latest.set(s.name,s);
    return [...latest.values()].map(s=>({app:s.name,
      components:s.detail.components||[]}));
  }
  async function state(team){
    const snaps=await rows(
      "select * from threat_intel_snapshots where team=$1 order by id desc limit 50",team)
      .catch(()=>[]);
    const list=snaps.map(s=>({id:Number(s.id),name:s.name,status:s.status,
      owner:s.detail.owner||"",format:s.detail.format,
      summary:s.detail.summary,diff:s.detail.diff||null,
      entries:(s.detail.entries||[]).slice(0,80),created_at:s.created_at}));
    const latestByName=new Map();
    for(const s of list)if(s.status==="active"&&!latestByName.has(s.name))
      latestByName.set(s.name,s);
    const latest=[...latestByName.values()];
    const sum=k=>latest.reduce((n,s)=>n+(s.summary?.[k]||0),0);
    const apps=await sbomApps(team);
    return {snapshots:list,admin:false,
      sbom_apps:apps.map(a=>({app:a.app,
        components:a.components.length})),
      summary:{watches:latest.length,entries:sum("total"),kev:sum("kev"),
        ransomware:sum("ransomware"),high_epss:sum("high_epss"),
        matched:sum("matched"),confirmed:sum("confirmed"),
        possible:sum("possible"),matched_kev:sum("matched_kev"),
        blocked:latest.filter(s=>s.summary?.gate==="block").length,
        worst_risk:latest.length?
          Math.max(...latest.map(s=>s.summary?.risk||0)):null}};
  }
  async function ingest(req,{name,content,owner}){
    const team=req.user.team;
    const watch=str(name,160);
    if(!watch)bad("Watch name is required");
    const apps=await sbomApps(team);
    const analysis=analyzeThreatIntel(parseThreatIntel(content),apps);
    const prev=await one(`select * from threat_intel_snapshots where team=$1
      and name=$2 and status='active' order by id desc limit 1`,team,watch)
      .catch(()=>null);
    const diff=diffThreatIntel(prev?.detail,analysis);
    const detail={...analysis,diff,owner:str(owner,120)};
    const row=await one(`insert into threat_intel_snapshots(team,name,status,detail,created_by)
      values($1,$2,'active',$3,$4) returning *`,team,watch,
      JSON.stringify(detail),req.user.id);
    const s=analysis.summary,
      key="threat-intel:"+watch.toLowerCase().replace(/[^a-z0-9]+/g,"-");
    let incident=0,resolved=0;
    const urgent=analysis.entries.filter(e=>e.match_level!=="none"&&
      (e.kev||e.ransomware||(e.epss!=null&&e.epss>=0.5)||e.priority>=70));
    if(urgent.length){
      const existing=await one(`select id from security_incidents where team=$1
        and group_key=$2 and status not in ('resolved','closed')`,team,key)
        .catch(()=>null);
      if(!existing){
        const worst=urgent.slice(0,5).map(e=>
          `${e.cve} ${e.product||""} (${e.match_level} match`+
          `${e.kev?", KEV":""}${e.ransomware?", ransomware":""}`+
          `${e.epss!=null?`, EPSS ${(e.epss*100).toFixed(0)}%`:""})`)
          .join("; ");
        const ins=await one(`insert into security_incidents(team,group_key,source,title,severity,summary,first_seen,last_seen,occurrence_count)
          values($1,$2,'threat-intel',$3,$4,$5,now(),now(),1) returning id`,team,key,
          `Threat intel match: ${watch}`,
          s.matched_kev||s.matched_ransomware?"critical":"high",
          `${analysis.format} feed for ${watch} (${s.total} CVEs) matches `+
          `${many(s.matched, "SBOM component(s)")} across ${many(s.apps, "app(s)")}: ${worst}. `+
          `Patch priority ${s.risk}/100 (${s.gate}). Watch owner: `+
          `${detail.owner||"unassigned"}. See Operations → Intel.`)
          .catch(()=>null);
        incident=ins?1:0;
      }
    }else{
      const open=await rows(`select id,status,assigned_to from security_incidents
        where team=$1 and group_key=$2 and status not in ('resolved','closed')`,
        team,key).catch(()=>[]);
      for(const inc of open){
        if(inc.status!=="open"||inc.assigned_to)continue;
        const upd=await one(`update security_incidents set status='resolved',
          resolved_at=now(),last_seen=now(),next_escalation_at=null,
          resolution='Auto-resolved by threat intel ingest (no urgent SBOM match)',
          updated_at=now() where id=$1 returning id`,inc.id).catch(()=>null);
        if(upd)resolved++;
      }
    }
    await event(req,"Operations",
      `Threat intel snapshot ingested for "${watch}": ${analysis.format}, `+
      `${s.total} CVEs, ${s.kev} KEV / ${s.ransomware} ransomware / `+
      `${s.high_epss} EPSS≥50%, ${many(s.matched, "SBOM match(es)")} `+
      `(${s.confirmed} confirmed, ${s.possible} possible), `+
      `priority ${s.risk}/100 (${s.gate})`+
      (diff?`, diff +${diff.counts.added}/-${diff.counts.removed}, `+
        `${diff.counts.newly_kev} newly KEV, `+
        `${diff.counts.newly_matched} newly matched, `+
        `${diff.counts.match_resolved} match resolved, `+
        `${many(diff.counts.epss_jump, "EPSS jump(s)")}`:"")+
      (incident?", incident raised":"")+(resolved?", incident auto-resolved":""));
    return {row,incident,resolved};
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
    if(action==="ingest"){
      const {incident,resolved}=await ingest(req,req.body||{});
      return res.status(201).json({...await state(team),
        admin:req.user.role==="admin",incidents_created:incident,resolved});
    }
    if(action==="sample"){
      const {incident,resolved}=await ingest(req,
        {name:"kev-epss-watch",content:SAMPLE_THREAT_INTEL,
         owner:"security-team"});
      return reply({created:1,incidents_created:incident,resolved});
    }
    const row=await one("select * from threat_intel_snapshots where team=$1 and id=$2",
      team,Number(req.body?.id)||0);
    check(row,"Threat intel snapshot not found",404);
    if(action==="archive"||action==="restore"){
      check(req.user.role==="admin","Administrator access required",403);
      await one("update threat_intel_snapshots set status=$1 where id=$2 returning *",
        action==="archive"?"archived":"active",row.id);
      await event(req,"Operations",
        `Threat intel snapshot "${row.name}" ${action==="archive"?"archived":"restored"}`);
      return reply();
    }
    bad("Invalid action");
  });
}
