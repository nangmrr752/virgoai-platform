// Mobile approval PWA (Respond -> Mobile approvals).
// One inbox over the approval queues that already exist: incident
// triage, remediation plans, pentest intents, computer exact-calls
// and retention purges. Deciding here reuses each source's own
// guards (administrator, independent review, different operator,
// expiry, stale observation, active-check attestation) — the PWA
// never widens who may approve what, and approval still does not
// execute anything by itself. Web Push uses VAPID + RFC 8291
// aes128gcm payload encryption implemented on node:crypto; WebAuthn
// step-up (attestation "none", ES256/RS256) gates decisions once a
// credential is registered, or for everyone when policy requires it.
// See docs/mobile-approval-pwa.md.
import { many } from "./text.mjs";
import {createCipheriv,createDecipheriv,createHash,createPrivateKey,
 createPublicKey,createSign,createVerify,diffieHellman,
 generateKeyPairSync,hkdfSync,randomBytes} from "node:crypto";
import {loadKey,seal,open} from "./settings.mjs";
import {isActiveKind} from "./pentest.mjs";
function bad(m,s=400){throw Object.assign(Error(m),{status:s,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
const b64u=buf=>Buffer.from(buf).toString("base64url");
const unb64u=s=>Buffer.from(String(s||""),"base64url");
const sha=s=>createHash("sha256").update(s).digest("hex");
export const SOURCES=["incident","remediation","pentest","computer",
 "retention"];
// --- Web Push -------------------------------------------------------
export function validateSubscription(input={}){
 const endpoint=str(input.endpoint,2000);
 let url;try{url=new URL(endpoint);}catch{bad("Push endpoint is not a URL");}
 if(url.protocol!=="https:"||url.username||url.password)
  bad("Push endpoint must be credential-free https");
 const host=url.hostname.toLowerCase();
 if(host==="localhost"||host.endsWith(".local")||
   /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)||
   /^172\.(1[6-9]|2\d|3[01])\./.test(host)||host.includes(":"))
  bad("Push endpoint host is not a public push service");
 const p256dh=str(input.keys?.p256dh,200),auth=str(input.keys?.auth,100);
 if(unb64u(p256dh).length!==65||unb64u(p256dh)[0]!==4)
  bad("Push p256dh key must be an uncompressed P-256 point");
 if(unb64u(auth).length<16)bad("Push auth secret is too short");
 return {endpoint,p256dh,auth};}
export function generateVapid(){
 const {publicKey,privateKey}=generateKeyPairSync("ec",
  {namedCurve:"prime256v1"});
 const jwk=publicKey.export({format:"jwk"});
 const raw=Buffer.concat([Buffer.from([4]),unb64u(jwk.x),unb64u(jwk.y)]);
 return {publicKey:b64u(raw),
  privateJwk:privateKey.export({format:"jwk"}),publicJwk:jwk};}
export function vapidJwt({endpoint,subject,privateJwk},now=Date.now()){
 const aud=new URL(endpoint).origin;
 const head=b64u(JSON.stringify({typ:"JWT",alg:"ES256"}));
 const body=b64u(JSON.stringify({aud,exp:Math.floor(now/1000)+12*3600,
  sub:subject||"mailto:admin@example.org"}));
 const signer=createSign("sha256");signer.update(`${head}.${body}`);
 const sig=signer.sign({key:createPrivateKey({key:privateJwk,
  format:"jwk"}),dsaEncoding:"ieee-p1363"});
 return `${head}.${body}.${b64u(sig)}`;}
// RFC 8291 aes128gcm: ECDH with the subscription key, HKDF bound to
// the auth secret, single record. Exported decrypt is for tests and
// operator debugging of captured payloads with their own keys.
export function encryptPush({p256dh,auth},payload){
 const uaPublic=unb64u(p256dh),authSecret=unb64u(auth);
 const {publicKey,privateKey}=generateKeyPairSync("ec",
  {namedCurve:"prime256v1"});
 const jwk=publicKey.export({format:"jwk"});
 const asPublic=Buffer.concat([Buffer.from([4]),
  unb64u(jwk.x),unb64u(jwk.y)]);
 const uaKey=createPublicKey({key:{kty:"EC",crv:"P-256",
  x:b64u(uaPublic.subarray(1,33)),y:b64u(uaPublic.subarray(33,65))},
  format:"jwk"});
 const secret=diffieHellman({privateKey,publicKey:uaKey});
 const keyInfo=Buffer.concat([Buffer.from("WebPush: info\0"),
  uaPublic,asPublic]);
 const ikm=Buffer.from(hkdfSync("sha256",secret,authSecret,keyInfo,32));
 const salt=randomBytes(16);
 const cek=Buffer.from(hkdfSync("sha256",ikm,salt,
  Buffer.from("Content-Encoding: aes128gcm\0"),16));
 const nonce=Buffer.from(hkdfSync("sha256",ikm,salt,
  Buffer.from("Content-Encoding: nonce\0"),12));
 const plain=Buffer.concat([Buffer.from(payload),Buffer.from([2])]);
 const cipher=createCipheriv("aes-128-gcm",cek,nonce);
 const encrypted=Buffer.concat([cipher.update(plain),cipher.final(),
  cipher.getAuthTag()]);
 const header=Buffer.alloc(16+4+1);
 salt.copy(header,0);header.writeUInt32BE(4096,16);header[20]=65;
 return Buffer.concat([header,asPublic,encrypted]);}
export function decryptPush({privateJwk,auth},body){
 const salt=body.subarray(0,16),idLen=body[20];
 const asPublic=body.subarray(21,21+idLen);
 const encrypted=body.subarray(21+idLen);
 const priv=createPrivateKey({key:privateJwk,format:"jwk"});
 const pubJwk=createPublicKey(priv).export({format:"jwk"});
 const uaPublic=Buffer.concat([Buffer.from([4]),
  unb64u(pubJwk.x),unb64u(pubJwk.y)]);
 const asKey=createPublicKey({key:{kty:"EC",crv:"P-256",
  x:b64u(asPublic.subarray(1,33)),y:b64u(asPublic.subarray(33,65))},
  format:"jwk"});
 const secret=diffieHellman({privateKey:priv,publicKey:asKey});
 const keyInfo=Buffer.concat([Buffer.from("WebPush: info\0"),
  uaPublic,asPublic]);
 const ikm=Buffer.from(hkdfSync("sha256",secret,unb64u(auth),
  keyInfo,32));
 const cek=Buffer.from(hkdfSync("sha256",ikm,salt,
  Buffer.from("Content-Encoding: aes128gcm\0"),16));
 const nonce=Buffer.from(hkdfSync("sha256",ikm,salt,
  Buffer.from("Content-Encoding: nonce\0"),12));
 const decipher=createDecipheriv("aes-128-gcm",cek,nonce);
 decipher.setAuthTag(encrypted.subarray(encrypted.length-16));
 const plain=Buffer.concat([
  decipher.update(encrypted.subarray(0,encrypted.length-16)),
  decipher.final()]);
 if(plain[plain.length-1]!==2)bad("Push payload padding invalid");
 return plain.subarray(0,plain.length-1).toString();}
// --- WebAuthn -------------------------------------------------------
// Minimal CBOR decoder for attestation objects / COSE keys.
export function cborDecode(buf,offset=0){
 const first=buf[offset],major=first>>5,info=first&31;
 let pos=offset+1,value;
 if(info<24)value=info;
 else if(info===24)value=buf[pos++];
 else if(info===25){value=buf.readUInt16BE(pos);pos+=2;}
 else if(info===26){value=buf.readUInt32BE(pos);pos+=4;}
 else if(info===27){value=Number(buf.readBigUInt64BE(pos));pos+=8;}
 else bad("Unsupported CBOR length");
 if(major===0)return [value,pos];
 if(major===1)return [-1-value,pos];
 if(major===2)return [buf.subarray(pos,pos+value),pos+value];
 if(major===3)return [buf.subarray(pos,pos+value).toString(),pos+value];
 if(major===4){const out=[];for(let i=0;i<value;i++){
   const [item,next]=cborDecode(buf,pos);out.push(item);pos=next;}
  return [out,pos];}
 if(major===5){const out=new Map();for(let i=0;i<value;i++){
   const [k,p1]=cborDecode(buf,pos);const [v,p2]=cborDecode(buf,p1);
   out.set(k,v);pos=p2;}return [out,pos];}
 if(major===7)return [value===20?false:value===21?true:null,pos];
 bad("Unsupported CBOR type");}
export function parseAuthData(buf){
 if(buf.length<37)bad("Authenticator data too short");
 const rpIdHash=buf.subarray(0,32),flags=buf[32];
 const signCount=buf.readUInt32BE(33);
 let pos=37,credentialId=null,publicJwk=null;
 if(flags&0x40){ // attested credential data
  pos+=16;const len=buf.readUInt16BE(pos);pos+=2;
  credentialId=buf.subarray(pos,pos+len);pos+=len;
  const [cose]=cborDecode(buf,pos);
  publicJwk=coseToJwk(cose);}
 return {rpIdHash,flags,signCount,credentialId,publicJwk,
  userPresent:Boolean(flags&1),userVerified:Boolean(flags&4)};}
export function coseToJwk(cose){
 const kty=cose.get(1),alg=cose.get(3);
 if(kty===2&&alg===-7)return {kty:"EC",crv:"P-256",
  x:b64u(cose.get(-2)),y:b64u(cose.get(-3))};
 if(kty===3&&alg===-257)return {kty:"RSA",
  n:b64u(cose.get(-1)),e:b64u(cose.get(-2))};
 bad("Only ES256 and RS256 passkeys are supported");}
function checkClientData(clientDataJSON,{type,challenge,origin}){
 let data;try{data=JSON.parse(clientDataJSON.toString());}
 catch{bad("clientDataJSON is not JSON");}
 if(data.type!==type)bad(`Expected ${type} ceremony`);
 if(data.challenge!==challenge)bad("Challenge mismatch",409);
 if(origin&&data.origin!==origin)
  bad(`Origin mismatch: ${data.origin}`,403);
 return data;}
export function verifyRegistration({attestationObject,clientDataJSON,
 challenge,origin,rpId}){
 const [att]=cborDecode(attestationObject);
 if(att.get("fmt")!=="none")
  bad("Only attestation \"none\" passkeys are accepted");
 const auth=parseAuthData(att.get("authData"));
 checkClientData(clientDataJSON,
  {type:"webauthn.create",challenge,origin});
 if(sha(rpId)!==auth.rpIdHash.toString("hex"))
  bad("RP ID hash mismatch",403);
 if(!auth.userPresent)bad("User presence not confirmed",403);
 if(!auth.credentialId||!auth.publicJwk)
  bad("No attested credential in response");
 return {credentialId:b64u(auth.credentialId),
  publicJwk:auth.publicJwk,signCount:auth.signCount,
  userVerified:auth.userVerified};}
export function verifyAssertion({authenticatorData,clientDataJSON,
 signature,publicJwk,challenge,origin,rpId,lastSignCount=0}){
 const auth=parseAuthData(authenticatorData);
 checkClientData(clientDataJSON,
  {type:"webauthn.get",challenge,origin});
 if(sha(rpId)!==auth.rpIdHash.toString("hex"))
  bad("RP ID hash mismatch",403);
 if(!auth.userPresent)bad("User presence not confirmed",403);
 if(auth.signCount&&lastSignCount&&auth.signCount<=lastSignCount)
  bad("Passkey sign counter did not advance (possible clone)",409);
 const signed=Buffer.concat([authenticatorData,
  createHash("sha256").update(clientDataJSON).digest()]);
 const verifier=createVerify("sha256");verifier.update(signed);
 const ok=verifier.verify(createPublicKey({key:publicJwk,
  format:"jwk"}),signature);
 if(!ok)bad("Passkey signature invalid",403);
 return {signCount:auth.signCount,userVerified:auth.userVerified};}
// --- Inbox ----------------------------------------------------------
const item=(source,row,title,detail,extra={})=>({key:`${source}:${row.id}`,
 source,id:Number(row.id),title,detail:str(detail,600),
 severity:extra.severity||"medium",created_at:row.created_at,
 expires_at:extra.expires_at||null,link:extra.link||"#Respond/mobile",
 can_decide:extra.can_decide!==false,ref:extra.ref||null,
 blocked_reason:extra.blocked_reason||null});
async function inbox(db,user){
 const team=user.team,admin=user.role==="admin",out=[];
 const [triage,plans,intents,calls,runs]=await Promise.all([
  admin?db.rows(`select t.*,i.title incident_title,i.severity,
    t.created_by=$2 and independent_review(t.team,'Security') independent
    from security_triage t join security_incidents i
     on i.id=t.incident_id
    where t.team=$1 and t.status='pending_approval'
    order by t.created_at limit 50`,team,user.id).catch(()=>[]):[],
  admin?db.rows(`select p.*,i.title incident_title,i.severity
    from remediation_plans p join security_incidents i
     on i.id=p.incident_id
    where p.team=$1 and p.status='proposed'
     and i.status not in ('resolved','closed')
    order by p.created_at limit 50`,team).catch(()=>[]):[],
  user.modules?.includes("Security")?db.rows(
   `select i.*,e.name engagement,e.active_enabled,
     e.active_attested_at from pentest_intents i
     join pentest_engagements e on e.id=i.engagement_id
     where i.team=$1 and i.status='planned'
     order by i.created_at limit 50`,team).catch(()=>[]):[],
  db.rows(`select c.*,t.goal task_title,t.status task_status
    from computer_calls c join computer_tasks t on t.id=c.task_id
    where c.team=$1 and c.status='proposed' and c.expires_at>now()
    order by c.created_at limit 50`,team).catch(()=>[]),
  admin?db.rows(`select * from retention_runs where team=$1
    and status='pending_approval' and expires_at>now()
    order by created_at limit 50`,team).catch(()=>[]):[]]);
 for(const r of triage)out.push(item("incident",r,
  `Incident triage: ${r.incident_title}`,
  r.recommendation||r.summary,{severity:r.severity||"high",
   link:"#Respond/incidents",ref:Number(r.incident_id),can_decide:!r.independent,
   blocked_reason:r.independent?
    "Independent review: a different administrator must decide":null}));
 for(const r of plans)out.push(item("remediation",r,
  `Remediation plan v${r.version}: ${r.title}`,
  r.summary||r.incident_title,{severity:r.severity||"high",
   link:"#Respond/incidents"}));
 for(const r of intents){
  const active=isActiveKind(r.kind);
  const gated=active&&!(r.active_enabled&&r.active_attested_at);
  out.push(item("pentest",r,`Pentest ${r.kind}: ${r.target}`,
   `${r.title} · engagement ${r.engagement} · risk ${r.risk||"?"}`,
   {severity:active?"high":"medium",link:"#Security/pentest",
    can_decide:!gated,blocked_reason:gated?
     "Active checks need engagement opt-in + attestation first":null}));}
 for(const r of calls){
  const own=r.requested_by!=null&&
   Number(r.requested_by)===Number(user.id);
  out.push(item("computer",r,`Computer call: ${r.tool}`,
   `${r.task_title||"task"} · ${r.reason||"exact call"}`,
   {severity:"high",expires_at:r.expires_at,link:"#Connect/computer",
    can_decide:!own,blocked_reason:own?
     "A different operator must approve the exact call":null}));}
 for(const r of runs){
  const own=r.requested_by!=null&&
   Number(r.requested_by)===Number(user.id);
  out.push(item("retention",r,
   `Retention purge run #${r.id} (${r.trigger})`,
   `${many(Number(r.eligible_rows)-Number(r.held_rows), "deletable row(s)")}, `+
   `${r.held_rows} held by legal hold`,
   {severity:"high",expires_at:r.expires_at,link:"#Govern/retention",
    can_decide:!own,blocked_reason:own?
     "A different administrator must approve the purge":null}));}
 out.sort((a,b)=>new Date(a.created_at)-new Date(b.created_at));
 return out;}
export function installMobilePwa(app,{one,rows,allow,check,event,
 origin,confirm,env=process.env,fetchImpl=fetch}){
 const db={one,rows},base="/api/operations/mobile-pwa";
 const rpId=(()=>{try{return new URL(origin).hostname;}
  catch{return "localhost";}})();
 let ephemeral=null;
 async function vapid(){
  if(env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY){
   let privateJwk;try{privateJwk=JSON.parse(env.VAPID_PRIVATE_KEY);}
   catch{bad("VAPID_PRIVATE_KEY must be a JWK JSON",503);}
   return {publicKey:env.VAPID_PUBLIC_KEY,privateJwk,
    subject:env.VAPID_SUBJECT||"mailto:admin@example.org",
    persistent:true,source:"env"};}
  const key=loadKey(env.SETTINGS_KEY);
  const stored=await one("select * from pwa_vapid where id=1")
   .catch(()=>null);
  if(stored?.private_sealed&&key)
   return {publicKey:stored.public_key,
    privateJwk:open(key,stored.private_sealed,"pwa-vapid"),
    subject:stored.subject,persistent:true,source:"sealed"};
  if(!ephemeral){
   ephemeral={...generateVapid(),
    subject:env.VAPID_SUBJECT||"mailto:admin@example.org",
    persistent:false,source:key?"sealed":"ephemeral"};
   if(key)await one(`insert into pwa_vapid
     (id,public_key,private_sealed,subject) values(1,$1,$2,$3)
     on conflict(id) do nothing returning id`,
     ephemeral.publicKey,
     JSON.stringify(seal(key,ephemeral.privateJwk,"pwa-vapid")),
     ephemeral.subject).catch(()=>null);
   else ephemeral.source="ephemeral";}
  return ephemeral;}
 async function policy(team){
  const row=await one("select * from pwa_policy where team=$1",team)
   .catch(()=>null);
  return {require_step_up:Boolean(row?.require_step_up),
   push_enabled:row?Boolean(row.push_enabled):true};}
 async function state(req){
  const user=req.user,team=user.team;
  const [items,pol,subs,creds,v]=await Promise.all([
   inbox(db,user),policy(team),
   rows(`select id,endpoint,user_agent,failures,last_ok_at,created_at
     from pwa_push_subscriptions where person=$1 order by id`,
     user.id).catch(()=>[]),
   rows(`select id,label,sign_count,created_at,last_used_at
     from pwa_webauthn_credentials where person=$1 order by id`,
     user.id).catch(()=>[]),
   vapid().catch(e=>({publicKey:null,error:e.message,
     persistent:false,source:"unavailable"}))]);
  const bySource={};for(const s of SOURCES)bySource[s]=0;
  for(const i of items)bySource[i.source]++;
  return {items,summary:{total:items.length,by_source:bySource,
    decidable:items.filter(i=>i.can_decide).length},
   policy:pol,admin:user.role==="admin",
   push:{vapid_public_key:v.publicKey||null,persistent:v.persistent,
    source:v.source,error:v.error||null,
    subscriptions:subs.map(s=>({id:Number(s.id),
     endpoint_host:(()=>{try{return new URL(s.endpoint).host;}
      catch{return "?";}})(),
     user_agent:s.user_agent,failures:s.failures,
     last_ok_at:s.last_ok_at,created_at:s.created_at}))},
   webauthn:{rp_id:rpId,origin,
    credentials:creds.map(c=>({id:Number(c.id),label:c.label,
     sign_count:Number(c.sign_count),created_at:c.created_at,
     last_used_at:c.last_used_at})),
    step_up_enforced:pol.require_step_up||creds.length>0}};}
 async function sendPush(team,title,body,link="#Respond/mobile",
  excludePerson=null){
  const pol=await policy(team);
  if(!pol.push_enabled)return {sent:0,failed:0,pruned:0,disabled:true};
  const subs=await rows(`select * from pwa_push_subscriptions
   where team=$1 and ($2::int is null or person<>$2)`,team,
   excludePerson).catch(()=>[]);
  if(!subs.length)return {sent:0,failed:0,pruned:0};
  const v=await vapid();
  let sent=0,failed=0,pruned=0;
  for(const sub of subs){
   try{
    const payload=JSON.stringify({title,body,link,
     tag:"virgo-approvals"});
    const res=await fetchImpl(sub.endpoint,{method:"POST",redirect:"error",
     signal:AbortSignal.timeout(10000),
     headers:{"content-encoding":"aes128gcm",
      "content-type":"application/octet-stream",ttl:"3600",
      urgency:"high",topic:"virgo-approvals",
      authorization:`vapid t=${vapidJwt({endpoint:sub.endpoint,
       subject:v.subject,privateJwk:v.privateJwk})}, k=${v.publicKey}`},
     body:encryptPush(sub,payload)});
    if(res.status===404||res.status===410){
     await rows("delete from pwa_push_subscriptions where id=$1",
      sub.id).catch(()=>[]);
     pruned++;
     await rows(`insert into pwa_push_log(team,person,title,status,
       detail) values($1,$2,$3,'pruned',$4)`,team,sub.person,title,
       `push service ${res.status}`).catch(()=>[]);
    }else if(res.ok||res.status===201){
     sent++;
     await rows(`update pwa_push_subscriptions set failures=0,
       last_ok_at=now(),updated_at=now() where id=$1`,sub.id)
      .catch(()=>[]);
     await rows(`insert into pwa_push_log(team,person,title,status)
       values($1,$2,$3,'sent')`,team,sub.person,title).catch(()=>[]);
    }else throw Error(`push service ${res.status}`);
   }catch(e){
    failed++;
    await rows(`update pwa_push_subscriptions
      set failures=failures+1,updated_at=now() where id=$1`,sub.id)
     .catch(()=>[]);
    await rows(`insert into pwa_push_log(team,person,title,status,
      detail) values($1,$2,$3,'failed',$4)`,team,sub.person,title,
      str(e.message,300)).catch(()=>[]);}}
  return {sent,failed,pruned};}
 async function requireStepUp(req,token){
  const pol=await policy(req.user.team);
  const creds=await rows(`select id from pwa_webauthn_credentials
   where person=$1`,req.user.id).catch(()=>[]);
  if(!pol.require_step_up&&!creds.length)return;
  if(pol.require_step_up&&!creds.length)
   bad("Policy requires passkey step-up: register a passkey first",403);
  const row=token?await one(`select id from pwa_stepups
   where person=$1 and token_hash=$2 and expires_at>now()`,
   req.user.id,sha(String(token))).catch(()=>null):null;
  check(row,"Passkey step-up required (valid 5 minutes)",403);}
 async function decide(req,source,id,approve,note){
  const user=req.user,team=user.team;
  const decision=approve?"approved":"rejected";
  if(source==="incident"){
   check(user.role==="admin","Administrator required",403);
   const triage=await one(`select id,incident_id,status,
     created_by=$3 and independent_review(team,'Security') independent
     from security_triage where id=$1 and team=$2`,id,team,user.id)
    .catch(()=>null);
   check(triage,"Triage record not found",404);
   check(!triage.independent,
    "A different administrator must review this recommendation",403);
   check(triage.status==="pending_approval",
    "Triage already decided",409);
   if(approve&&confirm)
    await confirm(req,`Approve AI triage for incident #${triage.incident_id}`);
   const recorded=await one(`with decided as (
     update security_triage t set status=$1,decided_by=$2,
      decided_at=now() from people p
     where t.id=$3 and t.status='pending_approval' and p.id=$2
      and p.role='admin' and p.team=t.team
      and (t.created_by<>$2 or not independent_review(t.team,'Security'))
     returning t.id,t.incident_id,t.team), changed as (
     update security_incidents i set status=$4,updated_at=now()
      from decided d where i.id=d.incident_id and i.team=d.team
       and i.status not in ('closed','resolved'))
     insert into review_history(source,request_id,run_id,reviewer,
      approved,note) select 'Security',id,incident_id,$2,$1='approved',$5
      from decided returning request_id`,
    decision,user.id,id,approve?"triaged":"open",note);
   check(recorded,"Triage no longer available",409);
   return `Incident triage ${decision} (not executed)`;}
  if(source==="remediation"){
   check(user.role==="admin","Administrator required",403);
   const plan=await one(`select * from remediation_plans
    where id=$1 and team=$2`,id,team).catch(()=>null);
   check(plan,"Plan not found",404);
   check(plan.status==="proposed","Plan already decided",409);
   if(approve&&Number(plan.created_by)===Number(user.id)){
    const ind=await one(
     "select independent_review($1,'Security') as required",team)
     .catch(()=>null);
    check(!ind?.required,
     "A different administrator must approve this plan",403);}
   const saved=await one(`update remediation_plans set status=$1,
     approved_by=$2,approved_at=now(),
     approval_expires_at=case when $1='approved'
      then now()+interval '60 minutes' else null end,
     decision_note=$3 where id=$4 and status='proposed' returning id`,
    decision,user.id,note||null,id);
   check(saved,"Plan already decided",409);
   await rows(`insert into review_history(source,request_id,run_id,
     reviewer,approved,note)
     values('RemediationRun',$1,$2,$3,$4,$5)`,id,plan.incident_id,
    user.id,approve,note).catch(()=>{});
   await rows(`insert into incident_journal(incident_id,author,action,
     body) values($1,$2,'Remediation decision',$3)`,plan.incident_id,
    user.id,`Plan v${plan.version} ${decision} via mobile approvals`)
    .catch(()=>{});
   return `Remediation plan v${plan.version} ${decision}`;}
  if(source==="pentest"){
   check(user.modules?.includes("Security"),
    "Security access required",403);
   const intent=await one(`select i.*,e.active_enabled,
     e.active_attested_at from pentest_intents i
     join pentest_engagements e on e.id=i.engagement_id
     where i.id=$1 and i.team=$2`,id,team).catch(()=>null);
   check(intent,"Intent not found",404);
   check(intent.status==="planned","Intent already decided",409);
   if(!approve){
    const row=await one(`update pentest_intents set status='blocked',
      error='Dismissed by reviewer',decided_by='human',
      decision_reason='Dismissed via mobile approvals',updated_at=now()
      where id=$1 and team=$2 and status='planned' returning id`,
     id,team);
    check(row,"Intent already decided",409);
    return `Pentest intent dismissed: ${intent.kind} ${intent.target}`;}
   let expires=null;
   if(isActiveKind(intent.kind)){
    check(intent.active_enabled&&intent.active_attested_at,
     "Active checks are not enabled for this engagement "+
     "(opt-in + attestation required)",409);
    expires=new Date(Date.now()+60*60000);}
   const row=await one(`update pentest_intents set status='approved',
     approved_by=$1,approved_at=now(),approval_expires_at=$4,
     decided_by='human',decision_reason='Approved via mobile approvals',
     updated_at=now() where id=$2 and team=$3 and status='planned'
     returning id`,user.id,id,team,expires);
   check(row,"Intent already decided",409);
   return `Pentest intent approved: ${intent.kind} ${intent.target} `+
    "(not run)";}
  if(source==="computer"){
   const call=await one(`select * from computer_calls
    where team=$1 and id=$2`,team,id).catch(()=>null);
   check(call,"Call not found",404);
   check(call.status==="proposed","Call is not proposed",409);
   if(!approve){
    await one(`update computer_calls set status='rejected',
      outcome=$2,updated_at=now() where id=$1 and status='proposed'
      returning id`,id,note||"rejected via mobile approvals");
    return `Computer exact-call rejected: ${call.tool}`;}
   check(new Date(call.expires_at)>new Date(),"Approval expired",409);
   check(call.requested_by==null||
    Number(call.requested_by)!==Number(user.id),
    "A different operator must approve the exact call",403);
   const obs=await one("select * from computer_observations where id=$1",
    call.observation_id).catch(()=>null);
   const latest=obs?await one(`select max(version) v
     from computer_observations where task_id=$1 and surface=$2`,
    call.task_id,obs.surface).catch(()=>null):null;
   if(obs&&Number(latest?.v)!==obs.version){
    await one(`update computer_calls set status='stale',
      updated_at=now() where id=$1`,id).catch(()=>null);
    bad("Observation changed since proposal; approval invalidated",409);}
   const task=await one("select status from computer_tasks where id=$1",
    call.task_id).catch(()=>null);
   check(task&&!["killed","takeover","paused","completed"]
    .includes(task.status),`Task is ${task?.status}; blocked`,409);
   const row=await one(`update computer_calls set status='approved',
     approved_by=$2,updated_at=now()
     where id=$1 and status='proposed' returning id`,id,user.id);
   check(row,"Call already decided",409);
   return `Computer exact-call approved: ${call.tool} `+
    "(executor only, not executed)";}
  if(source==="retention"){
   check(user.role==="admin","Administrator required",403);
   const run=await one(`select * from retention_runs
    where team=$1 and id=$2`,team,id).catch(()=>null);
   check(run,"Purge run not found",404);
   check(run.status==="pending_approval"&&
    new Date(run.expires_at)>new Date(),
    "Purge run is not pending approval (or expired)",409);
   check(run.requested_by==null||
    Number(run.requested_by)!==Number(user.id),
    "A purge must be approved by a different administrator",403);
   const row=await one(`update retention_runs set status=$1,
     approved_by=$2,decided_at=now(),updated_at=now()
     where id=$3 and status='pending_approval' returning id`,
    decision,user.id,id);
   check(row,"Purge run already decided",409);
   return `Retention purge run #${id} ${decision} (not executed)`;}
  bad("Unknown approval source");}
 app.get(base,allow("Operations"),async(req,res)=>{
  res.json(await state(req));});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,user=req.user,team=user.team;
  const reply=async(extra={},status=200)=>
   res.status(status).json({...extra,...await state(req)});
  if(action==="sample"){
   check(user.role==="admin","Administrator required",403);
   const incident=await one(`insert into security_incidents
     (team,group_key,source,title,severity,summary,first_seen,
      last_seen,occurrence_count,status)
     values($1,'mobile-pwa-sample-'||extract(epoch from now())::bigint,
      'mobile-pwa-sample',
      'Synthetic mobile-approval sample incident','high',
      'Labelled sample for the mobile approval inbox',now(),now(),1,
      'awaiting_approval')
     returning id`,team).catch(()=>null);
   if(incident)await one(`insert into security_triage
     (incident_id,team,created_by,model,summary,root_cause,
      recommendation,status)
     values($1,$2,$3,'sample','Synthetic triage awaiting approval',
      'Labelled sample','Approve or reject from Mobile approvals; '||
      'nothing executes','pending_approval') returning id`,
    incident.id,team,user.id).catch(()=>null);
   await one(`insert into retention_runs
     (team,trigger,status,detail,eligible_rows,held_rows)
     values($1,'sample','pending_approval',
      '{"classes":[],"sample":true}'::jsonb,3,1) returning id`,team)
    .catch(()=>null);
   await event(req,"Respond",
    "Mobile approval sample items registered (synthetic, labelled)");
   return reply({sample:true},201);}
  if(action==="decide"){
   const source=str(req.body?.source,30);
   if(!SOURCES.includes(source))bad("Unknown approval source");
   const id=Number(req.body?.id)||0;
   if(!id)bad("Approval id required");
   await requireStepUp(req,req.body?.step_up_token);
   const message=await decide(req,source,id,
    req.body?.approve===true,str(req.body?.note,500));
   await event(req,"Respond",`Mobile approval: ${message}`);
   const push=await sendPush(team,"Approval decided",message,
    "#Respond/mobile",user.id).catch(()=>null);
   return reply({decided:{source,id,
    approve:req.body?.approve===true,message},push_result:push});}
  if(action==="push_subscribe"){
   const sub=validateSubscription(req.body?.subscription||{});
   const row=await one(`insert into pwa_push_subscriptions
     (team,person,endpoint,p256dh,auth,user_agent)
     values($1,$2,$3,$4,$5,$6)
     on conflict(endpoint) do update set team=excluded.team,
      person=excluded.person,p256dh=excluded.p256dh,
      auth=excluded.auth,user_agent=excluded.user_agent,failures=0,
      updated_at=now() returning id`,team,user.id,sub.endpoint,
    sub.p256dh,sub.auth,str(req.body?.user_agent,300));
   await event(req,"Respond",
    "Mobile push subscription registered for approval alerts");
   return reply({subscription_id:Number(row.id)},201);}
  if(action==="push_unsubscribe"){
   await rows(`delete from pwa_push_subscriptions
    where person=$1 and endpoint=$2`,user.id,
    str(req.body?.endpoint,2000)).catch(()=>[]);
   return reply({unsubscribed:true});}
  if(action==="push_test"){
   const mine=await rows(`select count(*)::int n
    from pwa_push_subscriptions where person=$1`,user.id)
    .catch(()=>[{n:0}]);
   check(mine[0]?.n,"No push subscription on this account yet",409);
   const push=await sendPush(team,"Virgo approvals",
    "Test notification from Mobile approvals","#Respond/mobile");
   await event(req,"Respond",
    `Mobile push test: ${push.sent} sent, ${push.failed} failed, `+
    `${push.pruned} pruned`);
   return reply({push_result:push});}
  if(action==="policy"){
   check(user.role==="admin","Administrator required",403);
   await one(`insert into pwa_policy
     (team,require_step_up,push_enabled,updated_by)
     values($1,$2,$3,$4) on conflict(team) do update set
      require_step_up=excluded.require_step_up,
      push_enabled=excluded.push_enabled,
      updated_by=excluded.updated_by,updated_at=now() returning team`,
    team,req.body?.require_step_up===true,
    req.body?.push_enabled!==false,user.id);
   await event(req,"Respond",
    `Mobile approval policy: step-up `+
    `${req.body?.require_step_up?"required for everyone":"per-device"}, `+
    `push ${req.body?.push_enabled===false?"off":"on"}`);
   return reply({policy_saved:true});}
  if(action==="webauthn_register_options"||
     action==="webauthn_assert_options"){
   const kind=action.includes("register")?"register":"assert";
   const challenge=b64u(randomBytes(32));
   await rows("delete from pwa_challenges where expires_at<now()")
    .catch(()=>[]);
   await one(`insert into pwa_challenges
     (person,kind,challenge_hash,expires_at)
     values($1,$2,$3,now()+interval '5 minutes') returning id`,
    user.id,kind,sha(challenge));
   const creds=await rows(`select credential_id
    from pwa_webauthn_credentials where person=$1`,user.id)
    .catch(()=>[]);
   if(kind==="assert")check(creds.length,
    "No passkey registered on this account",409);
   return res.json({options:kind==="register"?{
     challenge,rp:{id:rpId,name:"Virgo AI"},
     user:{id:b64u(Buffer.from(String(user.id))),
      name:user.email,displayName:user.email},
     pubKeyCredParams:[{type:"public-key",alg:-7},
      {type:"public-key",alg:-257}],
     authenticatorSelection:{residentKey:"preferred",
      userVerification:"preferred"},
     attestation:"none",timeout:120000,
     excludeCredentials:creds.map(c=>({type:"public-key",
      id:c.credential_id}))}:{
     challenge,rpId,timeout:120000,userVerification:"preferred",
     allowCredentials:creds.map(c=>({type:"public-key",
      id:c.credential_id}))}});}
  if(action==="webauthn_register"||action==="webauthn_assert"){
   const kind=action.endsWith("register")?"register":"assert";
   const response=req.body?.response||{};
   const clientDataJSON=unb64u(response.clientDataJSON);
   let parsed;try{parsed=JSON.parse(clientDataJSON.toString());}
   catch{bad("clientDataJSON is not JSON");}
   const challengeRow=await one(`delete from pwa_challenges
     where person=$1 and kind=$2 and challenge_hash=$3
      and expires_at>now() returning id`,user.id,kind,
    sha(String(parsed.challenge||""))).catch(()=>null);
   check(challengeRow,"Challenge expired or unknown; try again",409);
   if(kind==="register"){
    const verified=verifyRegistration({
     attestationObject:unb64u(response.attestationObject),
     clientDataJSON,challenge:parsed.challenge,origin,rpId});
    const row=await one(`insert into pwa_webauthn_credentials
      (team,person,credential_id,public_jwk,sign_count,label)
      values($1,$2,$3,$4,$5,$6)
      on conflict(credential_id) do nothing returning id`,team,user.id,
     verified.credentialId,JSON.stringify(verified.publicJwk),
     verified.signCount,str(req.body?.label,80)||"This device");
    check(row,"That passkey is already registered",409);
    await event(req,"Respond",
     "Passkey registered for mobile approval step-up");
    return reply({credential_id:Number(row.id)},201);}
   const cred=await one(`select * from pwa_webauthn_credentials
    where person=$1 and credential_id=$2`,user.id,
    str(response.id,500)).catch(()=>null);
   check(cred,"Passkey not registered on this account",404);
   const verified=verifyAssertion({
    authenticatorData:unb64u(response.authenticatorData),
    clientDataJSON,signature:unb64u(response.signature),
    publicJwk:cred.public_jwk,challenge:parsed.challenge,origin,rpId,
    lastSignCount:Number(cred.sign_count)||0});
   await one(`update pwa_webauthn_credentials
     set sign_count=$1,last_used_at=now() where id=$2 returning id`,
    verified.signCount,cred.id).catch(()=>null);
   const token=randomBytes(32).toString("hex");
   await one(`insert into pwa_stepups(person,token_hash,expires_at)
     values($1,$2,now()+interval '5 minutes') returning id`,
    user.id,sha(token));
   await event(req,"Respond",
    "Passkey step-up verified for mobile approvals (5 minutes)");
   return res.json({step_up_token:token,expires_in:300,
    user_verified:verified.userVerified});}
  if(action==="credential_delete"){
   await rows(`delete from pwa_webauthn_credentials
    where person=$1 and id=$2`,user.id,
    Number(req.body?.credential_id)||0).catch(()=>[]);
   await event(req,"Respond","Passkey removed from mobile approvals");
   return reply({deleted:true});}
  bad("Unknown action");});
 return {sendPush,inbox:()=>inbox(db,{team:"",role:"",modules:[]})};}

