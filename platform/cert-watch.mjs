// Certificate & domain expiry watchdog (Operations → Certs): registry
// of domains with registrar/domain-expiry tracking, SSRF-safe live TLS
// checks (public IPs only, connection pinned to a validated address,
// SNI set to the hostname), expiry status vs warning thresholds,
// renewal checklist, and deduped incidents for expiring/expired certs
// and domains. Virgo observes only — it never renews, purchases or
// modifies certificates, DNS or registrar records.
import { many } from "./text.mjs";
import tls from "node:tls";
import { lookup } from "node:dns/promises";
import { isIP, isIPv4 } from "node:net";
import { isPrivateIp } from "./pentest.mjs";
function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const num=(v,lo,hi,dflt)=>{const n=Number(v);return Number.isFinite(n)?Math.min(hi,Math.max(lo,n)):dflt;};
export const RENEWAL_STEPS=[
  "Confirm registrar / CA account access and billing method",
  "Renew domain registration (or confirm auto-renew succeeded)",
  "Issue / renew the TLS certificate (ACME or CA order)",
  "Deploy the new certificate to every endpoint (LB, CDN, origin)",
  "Verify live TLS from outside: chain, hostname, new expiry date",
  "Update this registry and close the expiry incident"];
const HOST=/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
export function validateDomain(input={}){
  const domain=str(input.domain,253).toLowerCase()
    .replace(/^https?:\/\//,"").split("/")[0].split(":")[0].replace(/\.$/,"");
  if(!HOST.test(domain))bad("Enter a valid domain name, e.g. app.example.com");
  if(domain==="localhost"||domain.endsWith(".local")||domain.endsWith(".internal"))
    bad("Internal names cannot be checked — register a public domain");
  const v={domain,
    port:Math.round(num(input.port,1,65535,443)),
    owner:str(input.owner,120),registrar:str(input.registrar,120),
    domain_expiry:input.domain_expiry&&Number.isFinite(Date.parse(input.domain_expiry))
      ?new Date(input.domain_expiry).toISOString().slice(0,10):null,
    auto_renew:!!input.auto_renew,
    warn_days:Math.round(num(input.warn_days,1,180,30)),
    notes:str(input.notes,1000)};
  return v;
}
export function daysUntil(date,now=Date.now()){
  if(!date||!Number.isFinite(Date.parse(date)))return null;
  return Math.ceil((Date.parse(date)-now)/86400000);
}
export function expiryStatus(days,warnDays=30){
  if(days==null)return {level:"unknown",severity:null,label:"not checked yet"};
  if(days<0)return {level:"expired",severity:"critical",label:`expired ${-days}d ago`};
  if(days<=7)return {level:"critical",severity:"critical",label:`expires in ${days}d`};
  if(days<=14)return {level:"high",severity:"high",label:`expires in ${days}d`};
  if(days<=warnDays)return {level:"warning",severity:"medium",label:`expires in ${days}d`};
  return {level:"ok",severity:null,label:`expires in ${days}d`};
}
const RANK={ok:1,unknown:2,warning:3,high:4,critical:5,expired:6};
export function assess(detail,lastCheck,now=Date.now()){
  const certDays=daysUntil(lastCheck?.valid_to,now);
  const domainDays=daysUntil(detail.domain_expiry,now);
  const cert=expiryStatus(certDays,detail.warn_days);
  const domain=expiryStatus(domainDays,detail.warn_days);
  const worst=RANK[cert.level]>=RANK[domain.level]?cert:domain;
  return {cert_days:certDays,domain_days:domainDays,cert,domain,
    level:worst.level,severity:worst.severity,
    alert:worst.severity!=null};
}
// SSRF-safe TLS probe: resolve, reject any private/reserved answer,
// pin the socket to a validated public IP, SNI = hostname. Certificate
// validation errors are recorded (expired/self-signed still readable),
// never trusted for anything beyond reporting expiry/issuer.
export async function probeTls(domain,port=443,{timeoutMs=6000,resolve=lookup,connect=tls.connect}={}){
  if(isIP(domain))bad("Register a domain name, not an IP address");
  const records=await resolve(domain,{all:true,verbatim:true})
    .catch(e=>bad(`DNS lookup failed for ${domain}: ${e.code||e.message}`));
  const addresses=[...new Set(records.map(r=>r.address))];
  if(!addresses.length)bad(`DNS lookup returned no addresses for ${domain}`);
  for(const ip of addresses)
    if(isPrivateIp(ip))bad(`${domain} resolves to private/reserved address ${ip} — check blocked (SSRF guard)`);
  const ip=addresses.find(a=>isIPv4(a))||addresses[0];
  return await new Promise((resolvePromise,reject)=>{
    const socket=connect({host:ip,port,servername:domain,rejectUnauthorized:false,
      timeout:timeoutMs},()=>{
      const cert=socket.getPeerCertificate(true)||{};
      const out={checked_at:new Date().toISOString(),ip,port,
        protocol:socket.getProtocol?.()||null,
        authorized:!!socket.authorized,
        auth_error:socket.authorizationError?String(socket.authorizationError):null,
        subject:cert.subject?.CN||null,
        issuer:cert.issuer?.O||cert.issuer?.CN||null,
        sans:str(cert.subjectaltname,500)||null,
        valid_from:cert.valid_from?new Date(cert.valid_from).toISOString():null,
        valid_to:cert.valid_to?new Date(cert.valid_to).toISOString():null,
        fingerprint:str(cert.fingerprint256||cert.fingerprint,128)||null,
        serial:str(cert.serialNumber,64)||null};
      socket.end();resolvePromise(out);});
    socket.on("timeout",()=>{socket.destroy();reject(Object.assign(
      Error(`TLS check timed out after ${timeoutMs}ms`),{status:400,public:true}));});
    socket.on("error",e=>reject(Object.assign(
      Error(`TLS check failed for ${domain}:${port}: ${e.code||e.message}`),
      {status:400,public:true})));
  });
}
const pub=r=>{const a=assess(r.detail,r.last_check);
  return {id:Number(r.id),domain:r.domain,status:r.status,detail:r.detail,
    last_check:r.last_check||null,checklist:r.checklist||[],assessment:a,
    created_at:r.created_at,updated_at:r.updated_at};};
export function installCerts(app,{one,rows,allow,check,event}){
  const base="/api/operations/certs";
  async function state(team){
    const list=await rows("select * from cert_domains where team=$1 order by id desc limit 200",team).catch(()=>[]);
    const domains=list.map(pub),active=domains.filter(d=>d.status==="active");
    return {domains,summary:{total:active.length,
      ok:active.filter(d=>d.assessment.level==="ok").length,
      warning:active.filter(d=>d.assessment.level==="warning").length,
      urgent:active.filter(d=>["high","critical","expired"].includes(d.assessment.level)).length,
      unknown:active.filter(d=>d.assessment.level==="unknown").length,
      steps:RENEWAL_STEPS}};
  }
  async function raiseIncident(team,d){
    const a=d.assessment,key="cert-expiry:"+d.id;
    const existing=await one("select id from security_incidents where team=$1 and group_key=$2 and status not in ('resolved','closed')",team,key).catch(()=>null);
    if(existing||!a.alert)return 0;
    const parts=[];
    if(a.cert.severity)parts.push(`TLS certificate ${a.cert.label}`+
      (d.last_check?.valid_to?` (${d.last_check.valid_to.slice(0,10)}, issuer ${d.last_check.issuer||"unknown"})`:""));
    if(a.domain.severity)parts.push(`domain registration ${a.domain.label} (${d.detail.domain_expiry})`);
    const ins=await one(`insert into security_incidents(team,group_key,source,title,severity,summary,first_seen,last_seen,occurrence_count)
      values($1,$2,'cert-watch',$3,$4,$5,now(),now(),1) returning id`,team,key,
      `Certificate/domain expiry: ${d.domain}`,a.severity,
      `${d.domain}: ${parts.join("; ")}. Owner: ${d.detail.owner||"unassigned"}. `+
      `Auto-renew: ${d.detail.auto_renew?"on (verify it succeeded)":"off"}. `+
      `Work the renewal checklist in Operations → Certs.`).catch(()=>null);
    return ins?1:0;
  }
  app.get(base,allow("Operations"),async(req,res)=>res.json(await state(req.user.team)));
  app.post(base,allow("Operations"),async(req,res)=>{
    const action=req.body?.action,team=req.user.team;
    if(action==="create"){
      const detail=validateDomain(req.body.domain_record||req.body);
      const dup=await one("select id from cert_domains where team=$1 and domain=$2 and status='active'",team,detail.domain).catch(()=>null);
      check(!dup,"That domain is already registered",400);
      await one(`insert into cert_domains(team,domain,status,detail,checklist,created_by)
        values($1,$2,'active',$3,'[]',$4) returning *`,team,detail.domain,
        JSON.stringify(detail),req.user.id);
      await event(req,"Operations",
        `Domain "${detail.domain}:${detail.port}" registered for cert/domain expiry watching (warn ${detail.warn_days}d)`);
      return res.status(201).json(await state(team));
    }
    if(action==="check_all"){
      const list=await rows("select * from cert_domains where team=$1 and status='active' order by id limit 50",team);
      let checked=0,failed=0,incidents=0;
      for(const r of list){
        try{const result=await probeTls(r.domain,r.detail.port||443);
          const row=await one("update cert_domains set last_check=$1,updated_at=now() where id=$2 returning *",
            JSON.stringify(result),r.id);checked++;
          incidents+=await raiseIncident(team,pub(row));
        }catch{failed++;}
      }
      await event(req,"Operations",
        `Cert watchdog sweep: ${checked} checked, ${failed} failed, ${many(incidents, "expiry incident(s)")} raised`);
      return res.json({ok:true,checked,failed,incidents_created:incidents,...(await state(team))});
    }
    const row=await one("select * from cert_domains where team=$1 and id=$2",team,Number(req.body?.id)||0);
    check(row,"Domain not found",404);
    if(action==="check"){
      check(row.status==="active","Archived domains are not checked",400);
      const result=await probeTls(row.domain,row.detail.port||443);
      const updated=await one("update cert_domains set last_check=$1,updated_at=now() where id=$2 returning *",
        JSON.stringify(result),row.id);
      const d=pub(updated),incidents=await raiseIncident(team,d);
      await event(req,"Operations",
        `TLS check ${row.domain}: cert ${d.assessment.cert.label}`+
        (result.issuer?`, issuer ${result.issuer}`:"")+
        (result.authorized?"":`, validation: ${result.auth_error||"not authorized"}`)+
        (incidents?", expiry incident raised":""));
      return res.json({ok:true,check:result,incidents_created:incidents,...(await state(team))});
    }
    if(action==="record"){
      // Manual evidence for endpoints Virgo cannot reach (CDN-only, mTLS):
      // operator records the observed cert expiry; labelled manual.
      const validTo=Date.parse(req.body.valid_to||"");
      check(Number.isFinite(validTo),"Record the observed certificate expiry date",400);
      const result={checked_at:new Date().toISOString(),manual:true,
        valid_to:new Date(validTo).toISOString(),
        issuer:str(req.body.issuer,160)||null,authorized:null,auth_error:null};
      const updated=await one("update cert_domains set last_check=$1,updated_at=now() where id=$2 returning *",
        JSON.stringify(result),row.id);
      const incidents=await raiseIncident(team,pub(updated));
      await event(req,"Operations",
        `Manual cert expiry recorded for ${row.domain}: ${result.valid_to.slice(0,10)}`);
      return res.json({ok:true,incidents_created:incidents,...(await state(team))});
    }
    if(action==="checklist"){
      const step=Math.round(num(req.body.step,0,RENEWAL_STEPS.length-1,-1));
      check(step>=0,"Invalid checklist step",400);
      const list=[...(row.checklist||[])];
      list[step]=!list[step];
      await one("update cert_domains set checklist=$1,updated_at=now() where id=$2 returning *",
        JSON.stringify(list),row.id);
      return res.json(await state(team));
    }
    if(action==="archive"||action==="restore"){
      check(req.user.role==="admin","Administrator access required",403);
      await one("update cert_domains set status=$1,updated_at=now() where id=$2 returning *",
        action==="archive"?"archived":"active",row.id);
      await event(req,"Operations",`Domain "${row.domain}" ${action==="archive"?"archived":"restored"} in cert watchdog`);
      return res.json(await state(team));
    }
    bad("Invalid action");
  });
}
