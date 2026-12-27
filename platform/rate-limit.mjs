// Per-client fixed-window limiter for public/token endpoints. Keyed by
// client IP (req.ip honours TRUST_PROXY only when the operator enables
// it), never one global bucket a single caller can exhaust for every
// tenant. In-process: replicas each enforce their own window, so put a
// shared limiter at the proxy for multi-replica deployments.
export function rateLimiter({limit=600,windowMs=60000,message="Too many requests — slow down and retry shortly"}={}){
 const buckets=new Map();
 return (req,res,next)=>{
  const now=Date.now();
  const key=String(req.ip||req.socket?.remoteAddress||"unknown");
  let bucket=buckets.get(key);
  if(!bucket||now-bucket.start>=windowMs){
   if(buckets.size>10000){
    for(const [k,v] of buckets)if(now-v.start>=windowMs)buckets.delete(k);
    if(buckets.size>10000)buckets.clear();}
   bucket={start:now,count:0};buckets.set(key,bucket);}
  if(++bucket.count>limit){
   res.set("Retry-After",String(Math.max(1,
    Math.ceil((bucket.start+windowMs-now)/1000))));
   return res.status(429).json({error:message});}
  return next();};}
// Capped upstream body readers: abort instead of buffering unbounded
// responses from hostile/compromised upstreams.
export async function readCappedText(res,cap=262144){
 if(!res.body?.getReader){
  if(typeof res.text==="function")return String(await res.text()).slice(0,cap);
  if(typeof res.json==="function")return JSON.stringify(await res.json()).slice(0,cap);
  return "";}
 const reader=res.body.getReader();const chunks=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;
  size+=value.length;
  if(size>cap){await reader.cancel().catch(()=>{});
   throw Object.assign(Error(`Upstream response exceeded ${cap} byte cap`),
    {status:502,public:true});}
  chunks.push(value);}
 return Buffer.concat(chunks).toString("utf8");}
export async function readCappedJson(res,cap=262144){
 return JSON.parse(await readCappedText(res,cap));}
