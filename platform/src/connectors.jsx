import React,{useEffect,useState} from "react";
import {PlugZap,RefreshCw,Play,Pause,Archive,RotateCcw,ShieldCheck,
 Search,Webhook,Network,Server,AppWindow,Wrench,MonitorSmartphone} from "lucide-react";
import "./connectors.css";
const icons={device:MonitorSmartphone,network:Network,security:ShieldCheck,
 server:Server,devops:Wrench,application:AppWindow};
const proofClass=p=>p==="live"?"cn-ok":p==="stub"?"cn-warn":"cn-off";
export function Connectors({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
  [note,say]=useState(""),[busy,lock]=useState(false),
  [query,setQuery]=useState(""),[category,setCategory]=useState("all"),
  [engagement,setEngagement]=useState(""),
  [form,setForm]=useState({catalog_key:"generic-rest",name:"",
   endpoint:"",host:"",username:"",profile:"linux-inventory",
   auth_type:"bearer",token:"",community:"",password:"",
   owner:"",environment:"",allow_private:false,interval_minutes:60,
   asset_path:"",event_path:""});
 async function load(){try{setData(await api("operations/connectors"));}
  catch(e){warn(e.message);setData({catalog:[],instances:[],assets:[],
   events:[],actions:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/connectors",body);
   if(r.instances)setData(r);
   say(msg+(r.webhook_token?` Webhook token (shown once): ${r.webhook_token}`:"")+
    (r.webhook_url?` URL: ${r.webhook_url}`:""));return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading Connector Hub…</p>;
 const s=data.summary||{},instances=data.instances||[],
  catalog=(data.catalog||[]).filter(x=>
   (category==="all"||x.category===category)&&
   (!query||`${x.label} ${x.category} ${x.protocol} ${x.description}`
    .toLowerCase().includes(query.toLowerCase())));
 const spec=(data.catalog||[]).find(x=>x.key===form.catalog_key);
 const f=(k,v)=>setForm({...form,[k]:v});
 const instanceName=id=>instances.find(x=>x.id===id)?.name||`#${id}`;
 return <section className="stack connectors">
  <div className="row wrap"><PlugZap/><h2>Connector Hub</h2>
   <span className="cn-badge">Device · Network · Security · Server · DevOps · Application</span></div>
  <small>One registry for every tool. Phase 1 proves generic REST/OpenAPI,
   SNMPv2c read, SSH fixed read profiles, syslog and webhook-in, normalized
   into assets and events. Vendor entries are catalogued honestly as
   planned/generic-REST until native connectors are built and proven.
   Credentials are sealed and never shown. Read-only by default; writes need
   a different administrator and Phase 1 executes no writes. Security assets
   enter ARTEX scope only by your explicit action.</small>
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <div className="row wrap">
   <span className="cn-pill">{s.instances||0} connector(s)</span>
   <span className="cn-pill cn-ok">{s.healthy||0} healthy</span>
   <span className="cn-pill">{s.assets||0} asset(s)</span>
   <span className="cn-pill">{s.events||0} event(s)</span>
   <span className={"cn-pill "+(s.pending_actions?"cn-warn":"cn-ok")}>
    {s.pending_actions||0} pending write approval(s)</span>
   <span className={"cn-pill "+(data.encryption_available?"cn-ok":"cn-bad")}>
    credential sealing {data.encryption_available?"on":"needs SETTINGS_KEY"}</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   {data.admin&&<button disabled={busy}
    onClick={()=>act({action:"sample"},"Sample connectors loaded (stub data).")}>
    Load sample</button>}
  </div>
  <div className="cn-grid">
   {(data.categories||[]).map(c=>{const Icon=icons[c]||PlugZap;
    return <article className="card cn-card cn-cat" key={c}>
     <div className="row wrap"><Icon size={18}/><strong>
      {c[0].toUpperCase()+c.slice(1)}</strong>
      <span className="cn-pill right">{s.by_category?.[c]||0} connected</span></div>
     <small>{(data.catalog||[]).filter(x=>x.category===c)
      .slice(0,5).map(x=>x.label).join(" · ")}</small>
    </article>;})}
  </div>
  <article className="card stack cn-card">
   <strong>Catalog</strong>
   <div className="row wrap">
    <Search size={15}/><input value={query} aria-label="Search catalog"
     placeholder="Search Cisco, EDR, server, DevOps…" style={{flex:1,minWidth:180}}
     onChange={e=>setQuery(e.target.value)}/>
    <select value={category} aria-label="Category"
     onChange={e=>setCategory(e.target.value)}>
     <option value="all">All categories</option>
     {(data.categories||[]).map(c=><option key={c} value={c}>{c}</option>)}
    </select>
   </div>
   <div className="cn-list">
    {catalog.slice(0,24).map(x=><div className="cn-row" key={x.key}>
     <div className="row wrap"><strong>{x.label}</strong>
      <span className="cn-pill">{x.category}</span>
      <span className="cn-pill">{x.protocol}</span>
      <span className={"cn-pill "+(x.maturity==="generic-live"?"cn-ok":
       x.maturity==="generic-stub"?"cn-warn":"cn-off")}>{x.maturity}</span>
      <button disabled={busy||!data.admin}
       onClick={()=>f("catalog_key",x.key)}>Use</button></div>
     <small>{x.description}</small>
     <small>Capabilities: {x.capabilities.map(c=>
      `${c.label} (${c.mode})`).join(" · ")}</small>
    </div>)}
   </div>
  </article>
  {data.admin&&<article className="card stack cn-card cn-form">
   <strong>Add connector{spec?` — ${spec.label}`:""}</strong>
   <div className="row wrap">
    <select value={form.catalog_key} aria-label="Connector type"
     onChange={e=>f("catalog_key",e.target.value)}>
     {(data.catalog||[]).map(x=><option key={x.key} value={x.key}>
      {x.label} · {x.category} · {x.maturity}</option>)}
    </select>
    <input value={form.name} placeholder="Name e.g. core-switch-01"
     aria-label="Connector name" onChange={e=>f("name",e.target.value)}/>
    <input value={form.owner} placeholder="Owner" aria-label="Owner"
     onChange={e=>f("owner",e.target.value)}/>
    <input value={form.environment} placeholder="Environment"
     aria-label="Environment" onChange={e=>f("environment",e.target.value)}/>
   </div>
   {(spec?.protocol==="rest"||spec?.protocol==="openapi")&&<div className="row wrap">
    <input value={form.endpoint} placeholder="https://tool.example.com"
     aria-label="Endpoint" style={{flex:1}}
     onChange={e=>f("endpoint",e.target.value)}/>
    <input value={form.asset_path} placeholder="Asset JSON path e.g. data.items"
     aria-label="Asset path" onChange={e=>f("asset_path",e.target.value)}/>
    <input value={form.event_path} placeholder="Event JSON path e.g. data.events"
     aria-label="Event path" onChange={e=>f("event_path",e.target.value)}/>
    <select value={form.auth_type} aria-label="Auth type"
     onChange={e=>f("auth_type",e.target.value)}>
     <option value="none">No auth</option><option value="bearer">Bearer token</option>
     <option value="api-key">API key header</option><option value="basic">Basic</option>
    </select>
    <input type="password" value={form.token} placeholder="Token / API key (sealed)"
     aria-label="Token" onChange={e=>f("token",e.target.value)}/>
   </div>}
   {(spec?.protocol==="snmp"||spec?.protocol==="ssh")&&<div className="row wrap">
    <input value={form.host} placeholder="Host or IP" aria-label="Host"
     onChange={e=>f("host",e.target.value)}/>
    {spec.protocol==="snmp"
     ?<input type="password" value={form.community}
       placeholder="SNMP community (sealed)" aria-label="SNMP community"
       onChange={e=>f("community",e.target.value)}/>
     :<><input value={form.username} placeholder="SSH username"
       aria-label="SSH username" onChange={e=>f("username",e.target.value)}/>
      <select value={form.profile} aria-label="SSH read profile"
       onChange={e=>f("profile",e.target.value)}>
       {(data.ssh_profiles||[]).map(p=><option key={p.id} value={p.id}>
        {p.label}: {p.commands.join("; ")}</option>)}
      </select></>}
   </div>}
   <div className="row wrap">
    <label><input type="checkbox" checked={form.allow_private}
     onChange={e=>f("allow_private",e.target.checked)}/>
     Explicit private-network / LAN opt-in</label>
    <label>Sync every <input type="number" min="5" max="1440"
     value={form.interval_minutes} aria-label="Sync interval minutes"
     onChange={e=>f("interval_minutes",Number(e.target.value))}/> min</label>
    <button disabled={busy||!form.name}
     onClick={async()=>{const r=await act({action:"create",...form},
      "Connector created read-only.");if(r)setForm({...form,name:"",
      token:"",community:"",password:""});}}>
     <PlugZap size={15}/> Create connector</button>
   </div>
   <small>Private addresses are refused unless you opt in per connector.
    Metadata/link-local addresses are always refused. SSH arbitrary shell
    is never accepted.</small>
  </article>}
  {!!(data.engagements||[]).length&&<div className="row wrap">
   <ShieldCheck size={15}/><span>ARTEX engagement:</span>
   <select value={engagement} aria-label="ARTEX engagement"
    onChange={e=>setEngagement(e.target.value)}>
    <option value="">Choose engagement for explicit scope/finding actions</option>
    {data.engagements.map(e=><option key={e.id} value={e.id}>
     {e.name} · {e.status}</option>)}
   </select>
  </div>}
  <article className="card stack cn-card">
   <strong>Connected tools</strong>
   {!instances.length&&<small>No connectors yet. Load the sample or add one above.</small>}
   <div className="cn-list">{instances.map(x=><div className="cn-row" key={x.id}>
    <div className="row wrap"><strong>{x.name}</strong>
     <span className="cn-pill">{x.category}</span>
     <span className="cn-pill">{x.protocol}</span>
     <span className={"cn-pill "+proofClass(x.detail?.proof||x.detail?.maturity)}>
      {x.detail?.proof||x.detail?.maturity}</span>
     <span className={"cn-pill "+(x.last_status==="ok"?"cn-ok":
      x.last_status==="error"?"cn-bad":"cn-off")}>{x.last_status||"not synced"}</span>
     <span className="cn-pill">{x.status}</span>
     {x.has_credentials&&<span className="cn-pill cn-ok">credentials sealed</span>}
     {x.detail?.allow_private&&<span className="cn-pill cn-warn">LAN opt-in</span>}
    </div>
    <small>{x.detail?.endpoint||x.detail?.host||"push receiver"}
     {x.detail?.last_note?` · ${x.detail.last_note}`:""}
     {x.last_error?` · ${x.last_error}`:""}</small>
    {data.admin&&<div className="row wrap">
     <button disabled={busy||x.status!=="active"}
      onClick={()=>act({action:"sync",id:x.id},"Sync complete.")}>
      <Play size={15}/> Sync now</button>
     {x.status==="active"
      ?<button disabled={busy} onClick={()=>act({action:"pause",id:x.id},"Paused.")}>
        <Pause size={15}/> Pause</button>
      :<button disabled={busy} onClick={()=>act({action:"resume",id:x.id},"Resumed.")}>
        <RotateCcw size={15}/> Resume</button>}
     {x.protocol==="webhook"&&<button disabled={busy}
      onClick={()=>act({action:"rotate_webhook",id:x.id},"Webhook token rotated.")}>
      <Webhook size={15}/> Rotate token</button>}
     <button disabled={busy}
      onClick={()=>act({action:x.status==="archived"?"restore":"archive",id:x.id},
       x.status==="archived"?"Restored.":"Archived.")}>
      <Archive size={15}/> {x.status==="archived"?"Restore":"Archive"}</button>
     <button disabled={busy} onClick={()=>act({action:"propose_action",
      instance_id:x.id,capability:"action",title:"Approved write request",
      reason:"Operator requested a reviewed write action from Connector Hub."},
      "Write action proposed; different administrator must approve.")}>
      Propose write</button>
    </div>}
   </div>)}</div>
  </article>
  <div className="cn-grid">
   <article className="card stack cn-card"><strong>Normalized assets</strong>
    <div className="cn-list">{(data.assets||[]).slice(0,20).map(a=>
     <div className="cn-row" key={a.id}>
      <div className="row wrap"><strong>{a.name}</strong>
       <span className="cn-pill">{a.kind}</span>
       <span className="cn-pill">{a.status}</span></div>
      <small>{a.address} · via {instanceName(a.instance_id)}</small>
      <button disabled={busy||!engagement}
       onClick={()=>act({action:"add_to_pentest",asset_id:a.id,
        engagement_id:Number(engagement)},
        "Asset added to ARTEX engagement (scope was not widened).")}>
       Add to ARTEX scope assets</button>
     </div>)}</div>
   </article>
   <article className="card stack cn-card"><strong>Normalized events</strong>
    <div className="cn-list">{(data.events||[]).slice(0,20).map(e=>
     <div className="cn-row" key={e.id}>
      <div className="row wrap"><strong>{e.title}</strong>
       <span className={"cn-pill "+(e.severity==="critical"||e.severity==="high"?
        "cn-bad":e.severity==="medium"?"cn-warn":"cn-off")}>{e.severity}</span></div>
      <small>{e.summary} · via {instanceName(e.instance_id)}</small>
      <button disabled={busy||!engagement}
       onClick={()=>act({action:"import_finding",event_id:e.id,
        engagement_id:Number(engagement)},
        "Event imported into ARTEX findings SLA.")}>
       Import to findings SLA</button>
     </div>)}</div>
   </article>
  </div>
  {!!(data.actions||[]).length&&<article className="card stack cn-card">
   <strong>Write approval queue</strong>
   <div className="cn-list">{data.actions.map(a=><div className="cn-row" key={a.id}>
    <div className="row wrap"><strong>{a.title}</strong>
     <span className="cn-pill">{instanceName(a.instance_id)}</span>
     <span className={"cn-pill "+(a.status==="pending"?"cn-warn":"cn-off")}>
      {a.status}</span></div>
    <small>{a.reason} · {a.detail?.dry_run}</small>
    {data.admin&&a.status==="pending"&&<div className="row wrap">
     <button disabled={busy} onClick={()=>act({action:"approve_action",id:a.id},
      "Approved — recorded only, nothing executed.")}>Approve (no execution)</button>
     <button disabled={busy} onClick={()=>act({action:"reject_action",id:a.id},
      "Rejected.")}>Reject</button>
    </div>}
   </div>)}</div>
  </article>}
 </section>;
}
