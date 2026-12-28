// SBOM & dependency risk (Operations → Governance → SBOM):
// ingest a CycloneDX / SPDX / package-lock.json / generic JSON / CSV
// software bill of materials, score every component for known
// vulnerabilities (as reported in the SBOM itself) and license risk,
// keep snapshots per application and diff each new snapshot against
// the previous one. Virgo never fetches a vulnerability feed and
// never modifies dependencies — it scores what you paste/upload;
// see docs/sbom-risk.md.
import { many } from "./text.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=300)=>String(v??"").trim().slice(0,max);
const MAX_CONTENT=200000,MAX_COMPONENTS=2000;
const SEVERITIES=["critical","high","medium","low","info"];
export function severityFromCvss(cvss){
  const n=Number(cvss);
  if(!Number.isFinite(n))return null;
  return n>=9?"critical":n>=7?"high":n>=4?"medium":n>0?"low":"info";
}
function normSeverity(v,cvss){
  const s=str(v,20).toLowerCase();
  if(SEVERITIES.includes(s))return s;
  if(s==="moderate")return "medium";
  if(s==="none"||s==="unknown")return severityFromCvss(cvss)||"info";
  return severityFromCvss(cvss)||"medium";
}
// License classification: strong copyleft needs legal review before
// distribution, weak copyleft is usually file/library-scoped,
// permissive is low friction, unknown/no-license is its own risk
// (no rights granted by default). Pattern-based, not legal advice.
export function licenseRisk(license){
  const raw=str(license,200);
  if(!raw||/^(noassertion|none|unknown|unlicensed)$/i.test(raw))
    return {license:raw||"—",class:"unknown",points:18,
      reason:"no license declared — no usage rights granted by default"};
  const s=raw.toUpperCase();
  if(/LGPL|MPL|EPL|EUPL|CDDL|CPL/.test(s)&&!/AGPL|(?<![A-Z])GPL/.test(s))
    return {license:raw,class:"weak-copyleft",points:12,
      reason:"weak copyleft — check file/library scope and linking terms"};
  if(/AGPL|GPL|SSPL|BUSL|ELASTIC|COMMONS CLAUSE/.test(s))
    return {license:raw,class:"strong-copyleft",points:22,
      reason:"strong copyleft / source-available — legal review before distribution"};
  if(/LGPL|MPL|EPL|EUPL|CDDL|CPL/.test(s))
    return {license:raw,class:"weak-copyleft",points:12,
      reason:"weak copyleft — check file/library scope and linking terms"};
  if(/PROPRIETARY|COMMERCIAL|ALL RIGHTS RESERVED/.test(s))
    return {license:raw,class:"proprietary",points:14,
      reason:"proprietary terms — confirm your agreement covers this use"};
  if(/MIT|APACHE|BSD|ISC|ZLIB|UNLICENSE|CC0|BOOST|BSL-1|PYTHON|PSF|ARTISTIC|WTFPL|0BSD/.test(s))
    return {license:raw,class:"permissive",points:0,reason:"permissive"};
  return {license:raw,class:"unknown",points:10,
    reason:"unrecognized license expression — review manually"};
}
const VULN_POINTS={critical:62,high:32,medium:15,low:6,info:2};
export function scoreComponent(c){
  const lic=licenseRisk(c.license);
  let score=lic.points;const reasons=[];
  if(lic.points)reasons.push(`${lic.class} license ${lic.license} (+${lic.points})`);
  for(const v of c.vulns||[]){
    const pts=VULN_POINTS[v.severity]??10;
    score+=pts;
    reasons.push(`${v.id} ${v.severity}${v.cvss!=null?` CVSS ${v.cvss}`:""}`+
      `${v.fixed?` (fixed in ${v.fixed})`:" (no fix recorded)"} (+${pts})`);
    if(!v.fixed&&(v.severity==="critical"||v.severity==="high")){
      score+=8;reasons.push("no fixed version recorded (+8)");
    }
  }
  if(!c.version){score+=6;reasons.push("no version pinned (+6)");}
  score=Math.min(100,score);
  return {score,level:score>=70?"critical":score>=45?"high":
    score>=20?"medium":score>0?"low":"ok",license_class:lic.class,reasons};
}
function purlParts(purl){
  const m=str(purl,400).match(/^pkg:([^/]+)\/(.+?)(?:@([^?#]+))?(?:[?#].*)?$/);
  if(!m)return {};
  return {ecosystem:m[1].toLowerCase(),
    name:decodeURIComponent(m[2]),version:m[3]?decodeURIComponent(m[3]):""};
}
function normVuln(v){
  const cvss=v.cvss!=null&&Number.isFinite(Number(v.cvss))?Number(v.cvss):
    (v.ratings?.[0]?.score!=null?Number(v.ratings[0].score):null);
  return {id:str(v.id||v["bom-ref"]||"vuln",80),
    severity:normSeverity(v.severity||v.ratings?.[0]?.severity,cvss),
    cvss:cvss!=null&&Number.isFinite(cvss)?cvss:null,
    fixed:str(v.fixed||v.fixed_version||v.recommendation||"",80),
    summary:str(v.summary||v.description||v.detail||"",240)};
}
function normComponent(c){
  const p=purlParts(c.purl||c.package_url||"");
  const licenses=[].concat(c.licenses||c.license||[])
    .map(l=>typeof l==="string"?l:str(l?.license?.id||l?.license?.name||
      l?.expression||l?.name||l?.id,120)).filter(Boolean);
  return {name:str(c.name||p.name,200),
    version:str(c.version||p.version,80),
    ecosystem:str(c.ecosystem,40)||p.ecosystem||"",
    license:licenses.join(" OR ")||str(c.license_concluded||c.licenseConcluded,120),
    purl:str(c.purl||c.package_url,400),
    scope:str(c.scope,40),direct:c.direct===true,
    supplier:str(typeof c.supplier==="object"?c.supplier?.name:c.supplier,120),
    vulns:[].concat(c.vulns||c.vulnerabilities||[]).slice(0,20).map(normVuln)};
}
function finish(format,components,extra={}){
  const list=components.map(normComponent).filter(c=>c.name)
    .slice(0,MAX_COMPONENTS);
  if(!list.length)bad("No components found in that SBOM");
  // De-duplicate identical name@version, merging vulnerabilities.
  const byKey=new Map();
  for(const c of list){
    const key=`${c.ecosystem}|${c.name.toLowerCase()}|${c.version}`;
    const prev=byKey.get(key);
    if(prev){for(const v of c.vulns)
      if(!prev.vulns.some(x=>x.id===v.id))prev.vulns.push(v);
      if(!prev.license&&c.license)prev.license=c.license;}
    else byKey.set(key,c);
  }
  return {format,components:[...byKey.values()],...extra};
}
export function parseSbom(text){
  const raw=String(text??"");
  if(!raw.trim())bad("Paste or upload an SBOM first");
  if(raw.length>MAX_CONTENT)
    bad(`SBOM is too large (max ${MAX_CONTENT/1000} KB pasted; trim or split it)`);
  let data=null;
  try{data=JSON.parse(raw);}catch{/* CSV below */}
  if(data&&typeof data==="object"){
    if(data.bomFormat==="CycloneDX"||Array.isArray(data.components)){
      const comps=[...(data.components||[])];
      const byRef=new Map(comps.map(c=>[c["bom-ref"],c]));
      for(const v of data.vulnerabilities||[]){
        const vuln=normVuln(v);
        for(const a of v.affects||[]){
          const target=byRef.get(a.ref)||
            comps.find(c=>c.purl===a.ref||c.name===a.ref);
          if(target){target.vulns=target.vulns||[];target.vulns.push(vuln);}
        }
      }
      return finish("CycloneDX",comps,
        {root:str(data.metadata?.component?.name,160)});
    }
    if(data.spdxVersion||Array.isArray(data.packages)){
      return finish("SPDX",(data.packages||[]).map(p=>({
        name:p.name,version:p.versionInfo,
        license:p.licenseConcluded&&p.licenseConcluded!=="NOASSERTION"?
          p.licenseConcluded:p.licenseDeclared,
        purl:(p.externalRefs||[]).find(r=>r.referenceType==="purl")
          ?.referenceLocator||"",
        supplier:p.supplier})),{root:str(data.name,160)});
    }
    if(data.packages&&typeof data.packages==="object"){
      // npm package-lock.json v2/v3: keys are node_modules paths.
      const comps=Object.entries(data.packages)
        .filter(([path])=>path)
        .map(([path,p])=>({name:path.split("node_modules/").pop(),
          version:p.version,license:p.license,ecosystem:"npm",
          direct:!path.slice(0,path.lastIndexOf("node_modules/"))
            .includes("node_modules")}));
      return finish("package-lock",comps,{root:str(data.name,160)});
    }
    const list=data.components||data.packages||data.dependencies||
      data.results||(Array.isArray(data)?data:null);
    if(Array.isArray(list))return finish("JSON",list.map(c=>({
      ...c,license:c.license||c.licenses,
      vulns:c.vulns||c.vulnerabilities})));
    bad("Unrecognized JSON — expected CycloneDX, SPDX, package-lock.json, "+
      "or {components:[{name,version,license}]}");
  }
  // CSV: header row with name,version,license,ecosystem,vuln columns.
  const lines=raw.split(/\r?\n/).filter(l=>l.trim());
  if(lines.length<2)bad("Could not parse that SBOM (JSON or CSV expected)");
  const splitCsv=line=>line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .map(x=>x.trim().replace(/^"|"$/g,""));
  const head=splitCsv(lines[0]).map(h=>h.toLowerCase());
  const idx=k=>head.findIndex(h=>h.includes(k));
  const iName=idx("name"),iVer=idx("version"),iLic=idx("license"),
    iEco=idx("ecosystem")>=0?idx("ecosystem"):idx("type"),
    iVuln=idx("vuln"),iSev=idx("severity"),iFixed=idx("fixed");
  if(iName<0)bad("CSV needs a header row with at least a name column");
  const comps=lines.slice(1).map(line=>{
    const cells=splitCsv(line);
    const vulns=iVuln>=0&&cells[iVuln]?[{id:cells[iVuln],
      severity:iSev>=0?cells[iSev]:"",fixed:iFixed>=0?cells[iFixed]:""}]:[];
    return {name:cells[iName],version:iVer>=0?cells[iVer]:"",
      license:iLic>=0?cells[iLic]:"",ecosystem:iEco>=0?cells[iEco]:"",
      vulns};
  });
  return finish("CSV",comps);
}
export function analyzeSbom(parsed){
  const components=parsed.components.map((c,i)=>{
    const s=scoreComponent(c);
    return {...c,ref:`S${i+1}`,risk:s.score,level:s.level,
      license_class:s.license_class,reasons:s.reasons};
  }).sort((a,b)=>b.risk-a.risk||a.name.localeCompare(b.name));
  components.forEach((c,i)=>c.ref=`S${i+1}`);
  const vulns=components.flatMap(c=>c.vulns.map(v=>
    ({...v,component:c.name,version:c.version,ref:c.ref})));
  const bySeverity=Object.fromEntries(SEVERITIES.map(s=>
    [s,vulns.filter(v=>v.severity===s).length]));
  const byLicense={};
  for(const c of components)byLicense[c.license_class]=
    (byLicense[c.license_class]||0)+1;
  const ecosystems={};
  for(const c of components)if(c.ecosystem)
    ecosystems[c.ecosystem]=(ecosystems[c.ecosystem]||0)+1;
  const worst=components[0]?.risk||0;
  const vulnScore=Math.min(70,bySeverity.critical*25+bySeverity.high*12+
    bySeverity.medium*4+bySeverity.low*1);
  const licenseScore=Math.min(20,(byLicense["strong-copyleft"]||0)*8+
    (byLicense.unknown||0)*3+(byLicense["weak-copyleft"]||0)*2);
  const risk=Math.min(100,Math.round(Math.max(worst*0.6,
    vulnScore+licenseScore,bySeverity.critical?70:0,
    bySeverity.high>=3?55:bySeverity.high?40:0)));
  const gate=risk>=70?"block":risk>=40?"caution":"proceed";
  const reasons=[];
  if(bySeverity.critical)reasons.push(`${many(bySeverity.critical, "critical vulnerability(ies)")}`);
  if(bySeverity.high)reasons.push(`${many(bySeverity.high, "high vulnerability(ies)")}`);
  if(byLicense["strong-copyleft"])
    reasons.push(`${many(byLicense["strong-copyleft"], "strong-copyleft component(s)")}`);
  if(byLicense.unknown)
    reasons.push(`${many(byLicense.unknown, "component(s)")} with unknown/no license`);
  if(!reasons.length)reasons.push("no critical/high vulnerabilities or license flags in this SBOM");
  return {format:parsed.format,root:parsed.root||"",components,vulns,
    summary:{total:components.length,vuln_total:vulns.length,by_severity:bySeverity,
      by_license:byLicense,ecosystems,risk,gate,reasons,
      vulnerable_components:components.filter(c=>c.vulns.length).length,
      fixable:vulns.filter(v=>v.fixed).length,
      direct:components.filter(c=>c.direct).length}};
}
export function diffSbom(prev,curr){
  if(!prev)return null;
  const key=c=>`${c.ecosystem}|${c.name.toLowerCase()}`;
  const before=new Map(prev.components.map(c=>[key(c),c]));
  const after=new Map(curr.components.map(c=>[key(c),c]));
  const added=[...after.values()].filter(c=>!before.has(key(c)))
    .map(c=>`${c.name}@${c.version||"?"}`);
  const removed=[...before.values()].filter(c=>!after.has(key(c)))
    .map(c=>`${c.name}@${c.version||"?"}`);
  const changed=[...after.values()]
    .filter(c=>before.has(key(c))&&before.get(key(c)).version!==c.version)
    .map(c=>`${c.name} ${before.get(key(c)).version||"?"} → ${c.version||"?"}`);
  const vulnKey=v=>`${v.component.toLowerCase()}|${v.id}`;
  const prevVulns=new Set(prev.vulns.map(vulnKey));
  const currVulns=new Set(curr.vulns.map(vulnKey));
  const newVulns=curr.vulns.filter(v=>!prevVulns.has(vulnKey(v)))
    .map(v=>`${v.id} (${v.severity}) in ${v.component}`);
  const fixedVulns=prev.vulns.filter(v=>!currVulns.has(vulnKey(v)))
    .map(v=>`${v.id} in ${v.component}`);
  return {added:added.slice(0,50),removed:removed.slice(0,50),
    changed:changed.slice(0,50),new_vulns:newVulns.slice(0,50),
    fixed_vulns:fixedVulns.slice(0,50),
    counts:{added:added.length,removed:removed.length,changed:changed.length,
      new_vulns:newVulns.length,fixed_vulns:fixedVulns.length},
    risk_before:prev.summary.risk,risk_after:curr.summary.risk};
}
export const SAMPLE_SBOM=JSON.stringify({bomFormat:"CycloneDX",
  specVersion:"1.5",metadata:{component:{name:"example-storefront"}},
  components:[
    {type:"library",name:"express",version:"4.19.2",purl:"pkg:npm/express@4.19.2",
     licenses:[{license:{id:"MIT"}}],"bom-ref":"pkg:npm/express@4.19.2"},
    {type:"library",name:"lodash",version:"4.17.20",purl:"pkg:npm/lodash@4.17.20",
     licenses:[{license:{id:"MIT"}}],"bom-ref":"pkg:npm/lodash@4.17.20"},
    {type:"library",name:"log4j-core",version:"2.14.1",
     purl:"pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1",
     licenses:[{license:{id:"Apache-2.0"}}],
     "bom-ref":"pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1"},
    {type:"library",name:"some-gpl-tool",version:"1.0.0",purl:"pkg:npm/some-gpl-tool@1.0.0",
     licenses:[{license:{id:"GPL-3.0-only"}}],"bom-ref":"pkg:npm/some-gpl-tool@1.0.0"},
    {type:"library",name:"mystery-lib",version:"0.3.1",purl:"pkg:npm/mystery-lib@0.3.1",
     "bom-ref":"pkg:npm/mystery-lib@0.3.1"},
    {type:"library",name:"react",version:"18.3.1",purl:"pkg:npm/react@18.3.1",
     licenses:[{license:{id:"MIT"}}],"bom-ref":"pkg:npm/react@18.3.1"}],
  vulnerabilities:[
    {id:"CVE-2021-44228",ratings:[{score:10,severity:"critical"}],
     description:"Remote code execution in Log4j (Log4Shell)",
     affects:[{ref:"pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1"}]},
    {id:"CVE-2021-23337",ratings:[{score:7.2,severity:"high"}],
     description:"Command injection via template",
     affects:[{ref:"pkg:npm/lodash@4.17.20"}]}]},null,1);
export function installSbom(app,{one,rows,allow,check,event}){
  const base="/api/operations/sbom";
  async function state(team){
    const snaps=await rows(
      "select * from sbom_snapshots where team=$1 order by id desc limit 50",team)
      .catch(()=>[]);
    const list=snaps.map(s=>({id:Number(s.id),name:s.name,status:s.status,
      owner:s.detail.owner||"",environment:s.detail.environment||"",
      format:s.detail.format,summary:s.detail.summary,diff:s.detail.diff||null,
      components:(s.detail.components||[]).slice(0,60),
      vulns:(s.detail.vulns||[]).slice(0,60),
      created_at:s.created_at}));
    const latestByName=new Map();
    for(const s of list)if(s.status==="active"&&!latestByName.has(s.name))
      latestByName.set(s.name,s);
    const latest=[...latestByName.values()];
    return {snapshots:list,admin:false,summary:{
      apps:latest.length,
      components:latest.reduce((n,s)=>n+(s.summary?.total||0),0),
      critical:latest.reduce((n,s)=>n+(s.summary?.by_severity?.critical||0),0),
      high:latest.reduce((n,s)=>n+(s.summary?.by_severity?.high||0),0),
      blocked:latest.filter(s=>s.summary?.gate==="block").length,
      worst_risk:latest.length?Math.max(...latest.map(s=>s.summary?.risk||0)):null}};
  }
  async function ingest(req,{name,content,owner,environment}){
    const team=req.user.team;
    const appName=str(name,160);
    if(!appName)bad("Application name is required");
    const analysis=analyzeSbom(parseSbom(content));
    const prev=await one(`select * from sbom_snapshots where team=$1
      and name=$2 and status='active' order by id desc limit 1`,team,appName)
      .catch(()=>null);
    const diff=diffSbom(prev?.detail,analysis);
    const detail={...analysis,diff,owner:str(owner,120),
      environment:str(environment,60)};
    const row=await one(`insert into sbom_snapshots(team,name,status,detail,created_by)
      values($1,$2,'active',$3,$4) returning *`,team,appName,
      JSON.stringify(detail),req.user.id);
    const s=analysis.summary,key="sbom:"+appName.toLowerCase().replace(/[^a-z0-9]+/g,"-");
    let incident=0,resolved=0;
    if(s.by_severity.critical>0||s.by_severity.high>0){
      const existing=await one(`select id from security_incidents where team=$1
        and group_key=$2 and status not in ('resolved','closed')`,team,key)
        .catch(()=>null);
      if(!existing){
        const worst=analysis.vulns.slice(0,5)
          .map(v=>`${v.id} (${v.severity}) in ${v.component}@${v.version}`).join("; ");
        const ins=await one(`insert into security_incidents(team,group_key,source,title,severity,summary,first_seen,last_seen,occurrence_count)
          values($1,$2,'sbom',$3,$4,$5,now(),now(),1) returning id`,team,key,
          `Vulnerable dependencies: ${appName}`,
          s.by_severity.critical?"critical":"high",
          `SBOM for ${appName} (${analysis.format}, ${s.total} components) reports `+
          `${s.by_severity.critical} critical and ${s.by_severity.high} high `+
          `vulnerabilities: ${worst}. Risk ${s.risk}/100 (${s.gate}). `+
          `Owner: ${detail.owner||"unassigned"}. See Operations → SBOM.`)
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
          resolution='Auto-resolved by SBOM ingest (no critical/high vulnerabilities)',
          updated_at=now() where id=$1 returning id`,inc.id).catch(()=>null);
        if(upd)resolved++;
      }
    }
    await event(req,"Operations",
      `SBOM ingested for "${appName}": ${analysis.format}, ${s.total} components, `+
      `${s.by_severity.critical} critical / ${s.by_severity.high} high vulns, `+
      `risk ${s.risk}/100 (${s.gate})`+
      (diff?`, diff +${diff.counts.added}/-${diff.counts.removed}/`+
        `${diff.counts.changed} changed, ${many(diff.counts.new_vulns, "new vuln(s)")}`:"")+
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
        {name:"example-storefront",content:SAMPLE_SBOM,owner:"platform-team",
         environment:"production"});
      return reply({created:1,incidents_created:incident,resolved});
    }
    const row=await one("select * from sbom_snapshots where team=$1 and id=$2",
      team,Number(req.body?.id)||0);
    check(row,"SBOM snapshot not found",404);
    if(action==="archive"||action==="restore"){
      check(req.user.role==="admin","Administrator access required",403);
      await one("update sbom_snapshots set status=$1 where id=$2 returning *",
        action==="archive"?"archived":"active",row.id);
      await event(req,"Operations",
        `SBOM snapshot "${row.name}" ${action==="archive"?"archived":"restored"}`);
      return reply();
    }
    bad("Invalid action");
  });
}
