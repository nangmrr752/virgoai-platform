import React,{useEffect,useState} from "react";
import {Shield,Plus,RefreshCw,Archive,RotateCcw,AlertTriangle,Ban,Play} from "lucide-react";
import "./shield.css";
const DIMS=["ip","api-key","user","route"];
const METHODS=["ANY","GET","POST","PUT","PATCH","DELETE"];
export function ShieldPage({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),[note,say]=useState(""),
  [busy,lock]=useState(false),[token,setToken]=useState(""),[decision,setDecision]=useState(null),
  [form,setForm]=useState({name:"",route:"/api/*",method:"ANY",dimension:"ip",
   capacity:100,refill_per_minute:100,mode:"enforce",owner:"",description:""}),
  [test,setTest]=useState({route:"/api/auth/login",method:"POST",ip:"203.0.113.9",
   api_key_id:"",user:"",cost:1}),
  [block,setBlock]=useState({subject_type:"ip",subject:"",reason:"",hours:24});
 async function load(){try{setData(await api("operations/shield"));}
  catch(e){warn(e.message);setData({policies:[],blocks:[],buckets:[],signals:[]});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/shield",body);
   if(r.policies&&r.summary)setData(r);
   if(r.token)setToken(r.token);
   if(r.decision)setDecision(r.decision);
   if(r.pending_approval)say("Block proposed — a different administrator must approve it.");
   else say(msg);return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading API shield…</p>;
 const policies=data.policies||[],blocks=data.blocks||[],buckets=data.buckets||[],
  signals=data.signals||[],s=data.summary||{};
 const f=(k,v)=>setForm({...form,[k]:v}),t=(k,v)=>setTest({...test,[k]:v}),
  b=(k,v)=>setBlock({...block,[k]:v});
 return <section className="stack shield">
  <div className="row wrap"><Shield/><h2>API shield</h2>
   <span className="sh-badge">Virgo decides — your app enforces</span></div>
  <small>Rate-limit policies per route, method and dimension (IP, API key,
   user or route) with persistent token buckets. Applications call the
   evaluate API before serving a request and return 429 with
   Retry-After when denied. Denials raise abuse signals; blocklist
   entries need a second administrator's approval.</small>
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <div className="row wrap">
   <span className="sh-pill">{s.policies||0} policies</span>
   <span className="sh-pill sh-ok">{s.enforcing||0} enforcing</span>
   <span className="sh-pill sh-bad">{s.denied||0} denied</span>
   <span className="sh-pill sh-warn">{s.signals||0} abuse signals</span>
   <span className="sh-pill sh-bad">{s.blocks_active||0} active blocks</span>
   <span className="sh-pill sh-warn">{s.blocks_pending||0} pending blocks</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
  </div>
  <article className="card stack sh-card">
   <strong>New rate-limit policy</strong>
   <div className="row wrap">
    <input value={form.name} placeholder="Name e.g. Login attempts" aria-label="Policy name"
     style={{flex:1,minWidth:180}} onChange={e=>f("name",e.target.value)}/>
    <input value={form.route} placeholder="Route /api/auth/*" aria-label="Route pattern"
     style={{flex:1,minWidth:160}} onChange={e=>f("route",e.target.value)}/>
    <select value={form.method} aria-label="Method" onChange={e=>f("method",e.target.value)}>
     {METHODS.map(m=><option key={m} value={m}>{m}</option>)}</select>
    <select value={form.dimension} aria-label="Dimension"
     onChange={e=>f("dimension",e.target.value)}>
     {DIMS.map(m=><option key={m} value={m}>per {m}</option>)}</select>
    <select value={form.mode} aria-label="Mode" onChange={e=>f("mode",e.target.value)}>
     <option value="enforce">enforce</option><option value="log-only">log-only</option></select>
   </div>
   <div className="row wrap">
    <label>Burst capacity <input type="number" min="1" value={form.capacity}
     aria-label="Burst capacity" style={{width:90}}
     onChange={e=>f("capacity",Number(e.target.value))}/></label>
    <label>Refill / minute <input type="number" min="1" value={form.refill_per_minute}
     aria-label="Refill per minute" style={{width:90}}
     onChange={e=>f("refill_per_minute",Number(e.target.value))}/></label>
    <input value={form.owner} placeholder="Owner" aria-label="Owner"
     onChange={e=>f("owner",e.target.value)}/>
    <button disabled={busy||!form.name}
     onClick={async()=>{await act({action:"create-policy",policy:form},"Policy created.");
      setForm({...form,name:""});}}><Plus size={15}/> Create policy</button>
    <button disabled={busy} onClick={()=>act({action:"sample"},
     "Sample login policy created.")}>Sample (login)</button>
   </div>
  </article>
  {!policies.length&&<article className="card"><strong>No policies yet.</strong>
   <p>Create one above, or load the sample login policy.</p></article>}
  {policies.map(p=>{const d=p.detail;return <article className="card stack sh-card" key={p.id}>
   <div className="row wrap"><strong>{p.name}</strong>
    <span className={"sh-pill "+(d.enabled?"sh-ok":"sh-off")}>{d.enabled?"enabled":"disabled"}</span>
    <span className={"sh-pill "+(d.mode==="enforce"?"sh-bad":"sh-warn")}>{d.mode}</span>
    <span className="sh-pill">{d.method} {d.route}</span>
    <span className="sh-pill">per {d.dimension}</span>
    <span className="sh-pill">{d.capacity} burst · {d.refill_per_minute}/min</span>
    {d.owner&&<span className="sh-pill">owner {d.owner}</span>}
    {p.status==="archived"&&<span className="sh-pill sh-off">archived</span>}
   </div>
   {d.description&&<small>{d.description}</small>}
   <div className="row wrap">
    <button disabled={busy} onClick={()=>act({action:"toggle-policy",id:p.id},
     d.enabled?"Policy disabled.":"Policy enabled.")}>{d.enabled?"Disable":"Enable"}</button>
    {data.admin&&(p.status==="archived"
     ?<button disabled={busy} onClick={()=>act({action:"restore-policy",id:p.id},"Restored.")}>
       <RotateCcw size={15}/> Restore</button>
     :<button disabled={busy} onClick={()=>act({action:"archive-policy",id:p.id},"Archived.")}>
       <Archive size={15}/> Archive</button>)}
   </div>
  </article>;})}
  <article className="card stack sh-card">
   <strong>Evaluate tester</strong>
   <div className="row wrap">
    <input value={test.route} aria-label="Test route" onChange={e=>t("route",e.target.value)}/>
    <select value={test.method} aria-label="Test method" onChange={e=>t("method",e.target.value)}>
     {METHODS.slice(1).map(m=><option key={m} value={m}>{m}</option>)}</select>
    <input value={test.ip} aria-label="Test IP" placeholder="IP"
     onChange={e=>t("ip",e.target.value)}/>
    <input value={test.api_key_id} aria-label="Test API key id" placeholder="API key id"
     onChange={e=>t("api_key_id",e.target.value)}/>
    <input value={test.user} aria-label="Test user" placeholder="User"
     onChange={e=>t("user",e.target.value)}/>
    <label>Cost <input type="number" min="1" value={test.cost} aria-label="Cost"
     style={{width:70}} onChange={e=>t("cost",Number(e.target.value))}/></label>
    <button disabled={busy} onClick={()=>act({action:"evaluate",...test},"Decision below.")}>
     <Play size={15}/> Evaluate</button>
   </div>
   {decision&&<p><span className={"sh-pill "+(decision.allowed?"sh-ok":"sh-bad")}>
     {decision.allowed?"ALLOW":"DENY 429"}</span>{" "}
    {decision.reason}
    {decision.policy?` · policy ${decision.policy.name}`:""}
    {decision.remaining!=null?` · remaining ${decision.remaining}`:""}
    {!decision.allowed?` · retry after ${decision.retry_after_seconds}s`:""}</p>}
  </article>
  {!!signals.length&&<article className="card stack sh-card">
   <strong><AlertTriangle size={15}/> Abuse signals</strong>
   {signals.map((x,i)=><p key={i}><span className={"sh-pill "+
     (x.level==="critical"||x.level==="high"?"sh-bad":"sh-warn")}>{x.level}</span>{" "}
    {x.subject} — {x.detail}</p>)}
  </article>}
  {!!buckets.length&&<article className="card stack sh-card">
   <strong>Top subjects</strong>
   {buckets.slice(0,10).map((x,i)=><small key={i}>{x.subject} · policy {x.policy_id} ·
    {" "}{x.allowed_count} allowed · {x.denied_count} denied ·
    {" "}{Math.floor(x.tokens)} tokens left</small>)}
  </article>}
  <article className="card stack sh-card">
   <strong><Ban size={15}/> Propose blocklist entry</strong>
   <div className="row wrap">
    <select value={block.subject_type} aria-label="Block subject type"
     onChange={e=>b("subject_type",e.target.value)}>
     {DIMS.map(m=><option key={m} value={m}>{m}</option>)}</select>
    <input value={block.subject} placeholder="Subject e.g. 203.0.113.9"
     aria-label="Block subject" onChange={e=>b("subject",e.target.value)}/>
    <input value={block.reason} placeholder="Reason (10+ characters)"
     aria-label="Block reason" style={{flex:1,minWidth:200}}
     onChange={e=>b("reason",e.target.value)}/>
    <label>Hours <input type="number" min="1" value={block.hours} aria-label="Block hours"
     style={{width:80}} onChange={e=>b("hours",Number(e.target.value))}/></label>
    <button disabled={busy||!block.subject}
     onClick={()=>act({action:"propose-block",block},"Block proposed.")}>Propose block</button>
   </div>
   {blocks.map(x=><div className="row wrap" key={x.id}>
    <span className={"sh-pill "+(x.status==="active"?"sh-bad":
     x.status==="pending"?"sh-warn":"sh-off")}>{x.status}</span>
    <span>{x.detail.subject_type} {x.detail.subject}</span>
    <small>{x.detail.reason} · until {String(x.detail.expires_at).slice(0,16).replace("T"," ")}
     {" "}· requested by {x.requested_by}</small>
    {data.admin&&x.status==="pending"&&<>
     <button disabled={busy} onClick={()=>act({action:"decide-block",id:x.id,
      decision:"approve"},"Block approved.")}>Approve</button>
     <button disabled={busy} onClick={()=>act({action:"decide-block",id:x.id,
      decision:"reject",note:"Not enough evidence"},"Block rejected.")}>Reject</button></>}
    {data.admin&&x.status==="active"&&<button disabled={busy}
     onClick={()=>act({action:"lift-block",id:x.id},"Block lifted.")}>Lift</button>}
   </div>)}
  </article>
  <article className="card stack sh-card">
   <strong>Application integration</strong>
   <small>{data.token_configured?"Shield token configured.":"No shield token yet."}
    {" "}Generate one (shown once, stored hashed), then call the evaluate
    API server-side before serving each request.</small>
   {data.admin&&<div className="row wrap"><button disabled={busy}
    onClick={()=>act({action:"token"},"Token generated — copy it now, shown once.")}>
    Generate / rotate token</button></div>}
   {token&&<code style={{wordBreak:"break-all"}}>{token}</code>}
   <pre style={{overflowX:"auto"}}>{data.sdk}</pre>
  </article>
 </section>;
}
