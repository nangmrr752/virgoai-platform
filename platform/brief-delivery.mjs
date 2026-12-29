// Brief delivery channels: email/Slack/Telegram/webhook destinations for
// the AI operations daily brief. Channels name a server environment
// credential reference only (BRIEF_CREDENTIAL_*); credential values are
// never accepted, stored, returned or logged. A different administrator
// must approve a channel before test/manual/scheduled delivery can use
// it. Every attempt is recorded with retry/backoff. See
// docs/daily-brief.md.
import {createHmac} from "node:crypto";
import {isIP} from "node:net";
import nodemailer from "nodemailer";
import {isNonPublicIp,ipInOutboundCidrs,pinnedFetch,LOOPBACK_CIDRS}
 from "./outbound-fetch.mjs";

function bad(m){throw Object.assign(Error(m),{status:400,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
export const BRIEF_CHANNEL_KINDS=["email","slack","telegram","webhook"];
const CREDENTIAL_KEYS=new Set(["password","api_key","apikey","access_token",
 "token","secret","secret_value","credential","credential_value",
 "private_key","authorization","bearer","bot_token","signing_secret"]);
const EMAIL=/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

export function validateBriefChannel(input={}){
 for(const key of Object.keys(input||{})){
  const normalized=key.toLowerCase().replace(/[^a-z0-9_]/g,"_");
  if(CREDENTIAL_KEYS.has(normalized))
   bad(`Credential values are never accepted — set credential_ref to a server environment variable name instead of ${key}`);}
 const kind=str(input.kind,30).toLowerCase();
 if(!BRIEF_CHANNEL_KINDS.includes(kind))
  bad(`kind must be one of ${BRIEF_CHANNEL_KINDS.join(", ")}`);
 const name=str(input.name,160);
 if(name.length<2)bad("name is required");
 const credential_ref=str(input.credential_ref,128);
 if(!/^BRIEF_CREDENTIAL_[A-Z0-9_]+$/.test(credential_ref))
  bad("credential_ref must use the BRIEF_CREDENTIAL_ prefix, e.g. BRIEF_CREDENTIAL_SLACK_OPS");
 const language=input.language??"en";
 if(!["en","km"].includes(language))bad("Language must be en or km");
 let destination=str(input.destination,500);
 if(kind==="email"){
  const list=destination.split(",").map(x=>x.trim()).filter(Boolean);
  if(!list.length||list.length>10||list.some(x=>!EMAIL.test(x)))
   bad("destination must be 1–10 comma-separated email addresses");
  destination=list.join(", ");
 }else if(kind==="slack"){
  if(!/^(#[a-z0-9][a-z0-9_-]{0,79}|[CG][A-Z0-9]{8,})$/.test(destination))
   bad("destination must be a Slack channel name (#ops) or channel id");
 }else if(kind==="telegram"){
  if(!/^(-?\d{5,20}|@[A-Za-z0-9_]{5,64})$/.test(destination))
   bad("destination must be a Telegram chat id or @channel");
 }else{
  let url;try{url=new URL(destination);}catch{bad("destination must be a valid webhook URL");}
  const allowLocal=process.env.BRIEF_DELIVERY_ALLOW_LOCAL==="1";
  const host=url.hostname.toLowerCase().replace(/^\[|\]$/g,"");
  const local=host==="localhost"||host==="127.0.0.1"||host==="::1";
  if(url.username||url.password||url.search||url.hash)
   bad("webhook URL must be credential-free with no query or fragment");
  if(url.protocol!=="https:"&&!(url.protocol==="http:"&&
     ((allowLocal&&local)||(isIP(host)&&ipInOutboundCidrs(host)))))
   bad("webhook URL must be https, or http to a private address inside OUTBOUND_ALLOW_PRIVATE_CIDRS");
  if((local&&!allowLocal)||host.endsWith(".local")||host.endsWith(".internal")||
     (isIP(host)&&isNonPublicIp(host)&&!(allowLocal&&local)&&
      !ipInOutboundCidrs(host)))
   bad("webhook URL must use a public hostname, or a private address inside OUTBOUND_ALLOW_PRIVATE_CIDRS");
  destination=url.toString().replace(/\/$/,"");
 }
 return {kind,name,destination,credential_ref,language,
  enabled:input.enabled!==false&&input.enabled!=="false"};
}
export function briefDeliveryBackoffMinutes(attempt){
 return [1,5,15,60,240][Math.min(4,Math.max(0,(Number(attempt)||1)-1))];
}
export function briefChannelEligible(channel){
 if(!channel)return {eligible:false,reason:"missing"};
 if(channel.status!=="approved")return {eligible:false,reason:"not_approved"};
 if(!channel.enabled)return {eligible:false,reason:"disabled"};
 if(!channel.credential_ref)return {eligible:false,reason:"no_credential_ref"};
 return {eligible:true,reason:null};
}
const truncate=(text,max,language)=>{
 const value=String(text||"");
 if(value.length<=max)return value;
 const note=language==="km"?"\n\n… កាត់ខ្លី — សេចក្តីសង្ខេបពេញលេញមាននៅក្នុង Virgo។":
  "\n\n… truncated — full brief is in Virgo.";
 return value.slice(0,max-note.length)+note;
};
export function briefDeliveryMessage({brief,markdown,language,test=false}){
 const km=language==="km";
 const title=test?(km?"សាកល្បងការដឹកជញ្ជូនសេចក្តីសង្ខេប Virgo":
  "Virgo brief delivery test"):
  `${km?"សេចក្តីសង្ខេបប្រតិបត្តិការប្រចាំថ្ងៃ":"AI operations daily brief"} #${brief?.id??""}`.trim();
 const body=test?(km?
  "នេះជាសារសាកល្បងពី Virgo។ ឆានែលនេះត្រូវបានអនុម័ត ហើយអាចទទួលសេចក្តីសង្ខេបប្រចាំថ្ងៃ។":
  "This is a test message from Virgo. This approved channel can receive the daily operations brief."):
  String(markdown||brief?.summary||"");
 return {title,body,language};
}
function redact(text,secret=""){
 let out=String(text||"").slice(0,500);
 if(secret)out=out.split(secret).join("[redacted]");
 return out.replace(/(authorization|api[_-]?key|access[_-]?token|password|secret|bot[_-]?token)["'\s:=]+[^\s"',}]+/gi,
  "$1=[redacted]");
}
// Deliver one prepared message. Returns {status}; throws with a redacted
// message on failure. fetchImpl/mailImpl are injectable for fixture tests.
export async function deliverBrief(channel,message,
 {env=process.env,fetchImpl=null,mailImpl=null,timeoutMs=10000}={}){
 const ref=channel.credential_ref;
 const secret=env[ref]||"";
 try{
  if(channel.kind==="email"){
   const host=env[`${ref}_HOST`],from=env[`${ref}_FROM`];
   if(!host||!from)
    throw Error(`credential_ref ${ref} needs ${ref}_HOST and ${ref}_FROM in the server environment`);
   const security=(env[`${ref}_SECURITY`]||"starttls").toLowerCase();
   if(!["tls","starttls","none"].includes(security))
    throw Error(`${ref}_SECURITY must be tls, starttls or none`);
   // Plaintext SMTP (security batch 4) is refused unless the operator
   // explicitly opts in per credential ref; briefs and any SMTP
   // password would otherwise cross the network in clear text.
   if(security==="none"&&env[`${ref}_ALLOW_PLAINTEXT`]!=="1")
    throw Error(`${ref}_SECURITY=none sends mail in plaintext and is refused; use tls/starttls, or set ${ref}_ALLOW_PLAINTEXT=1 to explicitly allow it`);
   const send=mailImpl||(async cfg=>{
    const transport=nodemailer.createTransport({
     host:cfg.host,port:cfg.port,secure:cfg.security==="tls",
     requireTLS:cfg.security==="starttls",ignoreTLS:cfg.security==="none",
     auth:cfg.username?{user:cfg.username,pass:cfg.password}:undefined,
     connectionTimeout:timeoutMs,greetingTimeout:timeoutMs,
     socketTimeout:timeoutMs*2});
    try{await transport.sendMail({from:cfg.from,to:cfg.to,
      subject:`[Virgo] ${message.title}`.replace(/[\r\n]+/g," ").slice(0,200),
      text:message.body});}
    finally{transport.close();}});
   await send({host,port:Number(env[`${ref}_PORT`])||587,security,from,
    username:env[`${ref}_USER`]||"",password:secret,
    to:channel.destination.split(",").map(x=>x.trim()),
    title:message.title,text:message.body});
   return {status:250};
  }
  if(!secret)
   throw Error(`credential_ref ${ref} is not set in the server environment`);
  const doFetch=fetchImpl;
  let url,headers={"content-type":"application/json","user-agent":"Virgo-BriefDelivery/1.0"},body;
  if(channel.kind==="slack"){
   url="https://slack.com/api/chat.postMessage";
   headers.authorization=`Bearer ${secret}`;
   body=JSON.stringify({channel:channel.destination,
    text:truncate(`*${message.title}*\n\n${message.body}`,3500,message.language)});
  }else if(channel.kind==="telegram"){
   url=`https://api.telegram.org/bot${encodeURIComponent(secret)}/sendMessage`;
   body=JSON.stringify({chat_id:channel.destination,
    text:truncate(`${message.title}\n\n${message.body}`,3900,message.language),
    disable_web_page_preview:true});
  }else if(channel.kind==="webhook"){
   url=channel.destination;
   // Freshness (security batch 4): the timestamp header is inside the
   // HMAC, so receivers can reject replays older than their window
   // (verify sha256 HMAC over "<timestamp>.<body>").
   const timestamp=String(Math.floor(Date.now()/1000));
   body=JSON.stringify({event:"brief.delivered",title:message.title,
    language:message.language,markdown:message.body,
    sent_at:new Date(Number(timestamp)*1000).toISOString()});
   headers["x-virgo-timestamp"]=timestamp;
   headers["x-virgo-signature"]="sha256="+
    createHmac("sha256",secret).update(`${timestamp}.${body}`)
     .digest("hex");
  }else throw Error("Unsupported channel kind");
  // Pinned fetch (resolve-validate-connect, no rebinding window).
  // Fixed vendor hosts ignore the private opt-in; the admin-set
  // webhook may use a private endpoint inside the operator opt-in,
  // with BRIEF_DELIVERY_ALLOW_LOCAL=1 as the loopback legacy flag.
  const response=doFetch?await doFetch(url,{method:"POST",headers,body,
   redirect:"error",signal:AbortSignal.timeout(timeoutMs)}):
   await pinnedFetch(url,{method:"POST",headers,body,redirect:"error",
    timeoutMs,maxBodyBytes:65536,label:"Brief delivery destination",
    env:channel.kind==="webhook"?env:{},
    allowPrivateCidrs:channel.kind==="webhook"&&
     env.BRIEF_DELIVERY_ALLOW_LOCAL==="1"?LOOPBACK_CIDRS:null});
  const text=String(await response.text().catch(()=>"")).slice(0,4000);
  if(response.status<200||response.status>=300)
   throw Error(`${channel.kind} delivery failed with HTTP ${response.status}`);
  if(channel.kind==="slack"){
   let parsed=null;try{parsed=JSON.parse(text);}catch{/* shape below */}
   if(!parsed?.ok)throw Error(`Slack delivery failed: ${parsed?.error||"unexpected response"}`);
  }
  if(channel.kind==="telegram"){
   let parsed=null;try{parsed=JSON.parse(text);}catch{/* shape below */}
   if(!parsed?.ok)throw Error(`Telegram delivery failed: ${parsed?.description||"unexpected response"}`);
  }
  return {status:response.status};
 }catch(error){
  throw Error(redact(error?.message||"delivery failed",secret));
 }
}
