import { words } from "../text.mjs";
import React,{useEffect,useState} from "react";
import { FormCard, StatBar } from "./page.jsx";
import {PlugZap,RefreshCw,Play,Pause,Archive,RotateCcw,ShieldCheck,
 Search,Webhook,Network,Server,Wrench} from "lucide-react";
import "./connectors.css";
const proofClass=p=>["live","live-read","generic-live","vendor-read-stub-proven"].includes(p)?"cn-ok":
 ["stub","generic-stub","profile-stub","executor-read"].includes(p)?"cn-warn":"cn-off";
export function Connectors({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
  [note,say]=useState(""),[busy,lock]=useState(false),
  [limit,setLimit]=useState(8),
  [query,setQuery]=useState(""),[category,setCategory]=useState("all"),
  [view,show]=useState(null),
  [engagement,setEngagement]=useState(""),
  [form,setForm]=useState({catalog_key:"generic-rest",name:"",
   endpoint:"",host:"",username:"",profile:"linux-inventory",
   auth_type:"bearer",token:"",community:"",password:"",
   owner:"",environment:"",allow_private:false,allow_self_signed:false,
   site:"default",controller_type:"network-controller",interval_minutes:60,
   zone_id:"",feed_path:"",scope_ref:"",credential_ref:"",
   host_key_fingerprint:"",winrm_auth:"ntlm",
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
 const current=view||(instances.length?"Tools":"Catalog");
 const pages=["Tools","Catalog",...(data.admin?["Add connector"]:[]),"Inventory"];
 const spec=(data.catalog||[]).find(x=>x.key===form.catalog_key);
 const f=(k,v)=>setForm({...form,[k]:v});
 const instanceName=id=>instances.find(x=>x.id===id)?.name||`#${id}`;
 return <section className="stack connectors">
  <StatBar>
   <span>{s.instances ? instances.filter(x=>x.status!=="archived"&&x.last_status==="ok").length+" of "+s.instances+" healthy" : "No active connectors"}</span>
   <span>Assets {s.assets||0}</span><span>Events {s.events||0}</span>
   {!!s.pending_actions&&<span className="cn-pill cn-warn">Pending approvals {s.pending_actions}</span>}
   {!!s.security_events&&<span className="cn-pill cn-warn">High or critical events {s.security_events}</span>}
   {!data.encryption_available&&<span className="cn-pill cn-bad">Credential storage needs SETTINGS_KEY</span>}
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
  </StatBar>
  <div className="row wrap cn-views" role="group" aria-label="Connector views">
   {pages.map(page=><button key={page} aria-pressed={current===page}
    onClick={()=>show(page)}>{page}</button>)}
  </div>
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  {current==="Catalog"&&<>
  <details className="cn-options">
   <summary>Adapter support and permissions</summary>
   <p>Check the maturity label before use. Stub adapters have only been tested with simulated data.
    Database and queue adapters read health metadata only. SSH and WinRM require an isolated executor.
    Writes require a separate administrator’s approval and are recorded without execution.</p>
   <small>SSH and WinRM executor {data.ssh_winrm_executor_configured?"configured":"not configured"}</small>
  </details>
  {data.admin&&<details className="cn-options"><summary>Sample data</summary><div className="row wrap">
   {data.admin&&<button disabled={busy}
    onClick={()=>act({action:"sample"},"Sample connectors loaded (stub data).")}>
    Load sample</button>}
   {data.admin&&<button disabled={busy}
    onClick={()=>act({action:"sample_network"},"Network sample loaded (stub data).")}>
    <Network size={15}/> Load network sample</button>}
   {data.admin&&<button disabled={busy}
    onClick={()=>act({action:"sample_server_security"},
     "Server/security sample loaded (stub data).")}>
    <Server size={15}/> Load server/security sample</button>}
   {data.admin&&<button disabled={busy}
    onClick={()=>act({action:"sample_devops_apps"},
     "DevOps/apps sample loaded (stub data).")}>
    <Wrench size={15}/> Load DevOps/apps sample</button>}
  </div></details>}
  <article className="card stack cn-card">
   <div className="cn-filters">
    <label><Search size={16}/><input type="search" value={query} aria-label="Search catalog"
      placeholder="Search catalog" onChange={e=>{setQuery(e.target.value);setLimit(8)}}/></label>
    <select value={category} aria-label="Category"
      onChange={e=>{setCategory(e.target.value);setLimit(8)}}>
      <option value="all">All categories</option>
      {(data.categories||[]).map(c=><option value={c} key={c}>
        {c} · {s.by_category?.[c]||0} connected
      </option>)}
    </select>
   </div>
   <small role="status">{Math.min(limit,catalog.length)} of {catalog.length} integrations</small>
   <div className="cn-list">
    {catalog.slice(0,limit).map(x=><div className="cn-row" key={x.key}>
     <div className="row wrap"><strong>{x.label}</strong>
      <span className="cn-pill">{x.category}</span>
      <span className="cn-pill">{x.protocol}</span>
      <span className={"cn-pill "+proofClass(x.maturity)}>{x.maturity}</span>
      {data.admin&&<button disabled={busy}
       onClick={()=>{f("catalog_key",x.key);show("Add connector");
         document.querySelector("main")?.scrollTo(0,0);}}>Use</button>}</div>
     <small>{x.description}</small>
     <details><summary>Capabilities</summary><small>{x.capabilities.map(c=>
      `${c.label} (${c.mode})`).join(" · ")}</small></details>
    </div>)}
   </div>
   {catalog.length>limit&&<button onClick={()=>setLimit(limit+8)}>Show more</button>}
  </article>
  </>}
  {data.admin&&current==="Add connector"&&<FormCard title={<>Add connector{spec?` — ${spec.label}`:""}</>}>
   
   <div className="fields">
    <label className="field"><span>Connector type</span><select value={form.catalog_key} onChange={e=>f("catalog_key",e.target.value)}>
     {(data.catalog||[]).map(x=><option key={x.key} value={x.key}>
      {x.label} · {x.category} · {x.maturity}</option>)}
    </select></label>
    <label className="field"><span>Connector name</span><input value={form.name} placeholder="Name e.g. core-switch-01" onChange={e=>f("name",e.target.value)}/></label>
    <label className="field"><span>Owner</span><input value={form.owner} placeholder="Owner" onChange={e=>f("owner",e.target.value)}/></label>
    <label className="field"><span>Environment</span><input value={form.environment} placeholder="Environment" onChange={e=>f("environment",e.target.value)}/></label>
   </div>
   {(spec?.protocol==="rest"||spec?.protocol==="openapi")&&<div className="fields">
    <label className="field"><span>Endpoint</span><input value={form.endpoint} placeholder="https://tool.example.com" style={{flex:1}}
     onChange={e=>f("endpoint",e.target.value)}/></label>
    <label className="field"><span>Asset path</span><input value={form.asset_path} placeholder="Asset JSON path e.g. data.items" onChange={e=>f("asset_path",e.target.value)}/></label>
    <label className="field"><span>Event path</span><input value={form.event_path} placeholder="Event JSON path e.g. data.events" onChange={e=>f("event_path",e.target.value)}/></label>
    <label className="field"><span>Auth type</span><select value={form.auth_type} onChange={e=>f("auth_type",e.target.value)}>
     <option value="none">No auth</option><option value="bearer">Bearer token</option>
     <option value="api-key">API key header</option><option value="basic">Basic</option>
    </select></label>
    <label className="field"><span>Token</span><input type="password" value={form.token} placeholder="Token / API key (sealed)" onChange={e=>f("token",e.target.value)}/></label>
    {spec?.protocol==="rest"&&<>
     <label className="field"><span>Device username</span><input value={form.username} placeholder="Username (basic-auth tools)" onChange={e=>f("username",e.target.value)}/></label>
     <label className="field"><span>Device password</span><input type="password" value={form.password}
      placeholder="Device password / secret (sealed)" onChange={e=>f("password",e.target.value)}/></label></>}
    {form.catalog_key==="cloudflare-waf"&&
     <label className="field"><span>Cloudflare zone ID</span><input value={form.zone_id} placeholder="Cloudflare zone ID" onChange={e=>f("zone_id",e.target.value)}/></label>}
    {["suricata","zeek","falco","trivy","grype"].includes(form.catalog_key)&&
     <label className="field"><span>Feed path</span><input value={form.feed_path} placeholder="Feed/report path e.g. /eve.json" onChange={e=>f("feed_path",e.target.value)}/></label>}
    {(data.devops_apps_adapters||[]).some(a=>a.id===form.catalog_key&&a.scope)&&
     <label className="field"><span>Scope ref</span><input value={form.scope_ref}
      placeholder={`Scope ref: ${(data.devops_apps_adapters||[])
       .find(a=>a.id===form.catalog_key)?.scope}`} onChange={e=>f("scope_ref",e.target.value)}/></label>}
    {["postgres-health","mysql-health","redis-health","kafka-health"]
     .includes(form.catalog_key)&&
     <label className="field"><span>Health path</span><input value={form.feed_path}
      placeholder="Health metadata path e.g. /health" onChange={e=>f("feed_path",e.target.value)}/></label>}
    {form.catalog_key==="unifi"&&<>
     <label className="field"><span>UniFi site</span><input value={form.site} placeholder="UniFi site" onChange={e=>f("site",e.target.value)}/></label>
     <label className="field"><span>UniFi controller type</span><select value={form.controller_type} onChange={e=>f("controller_type",e.target.value)}>
      <option value="network-controller">Network controller</option>
      <option value="unifi-os">UniFi OS</option></select></label></>}
   </div>}
   {(spec?.protocol==="snmp"||spec?.protocol==="ssh"||spec?.protocol==="netconf"||spec?.protocol==="winrm")&&<div className="fields">
    <label className="field"><span>Host</span><input value={form.host} placeholder="Host or IP" onChange={e=>f("host",e.target.value)}/></label>
    {spec.protocol==="snmp"
     ?<label className="field"><span>SNMP community</span><input type="password" value={form.community}
       placeholder="SNMP community (sealed)" onChange={e=>f("community",e.target.value)}/></label>
     :<><label className="field"><span>Device username</span><input value={form.username}
       placeholder={spec.protocol==="netconf"?"NETCONF username":spec.protocol==="winrm"?"WinRM username":"SSH username"} onChange={e=>f("username",e.target.value)}/></label>
      <label className="field"><span>Fixed read profile</span><select value={form.profile} onChange={e=>f("profile",e.target.value)}>
       {(spec.protocol==="netconf"?(data.netconf_profiles||[]):
        spec.protocol==="winrm"?(data.winrm_profiles||[]):
        (data.ssh_profiles||[])).map(p=><option key={p.id} value={p.id}>
        {p.label}{p.commands?`: ${p.commands.join("; ")}`:""}</option>)}
      </select></label>
      {(spec.protocol==="ssh"||spec.protocol==="winrm")&&<>
       <label className="field"><span>Executor credential env ref</span><input value={form.credential_ref}
        placeholder="Executor credential env ref e.g. SSH_APP_SERVER_KEY" onChange={e=>f("credential_ref",e.target.value)}/></label>
       {spec.protocol==="ssh"
        ?<label className="field"><span>SSH host key fingerprint</span><input value={form.host_key_fingerprint}
          placeholder="SSH host key fingerprint SHA256:..." style={{flex:1,minWidth:260}}
          onChange={e=>f("host_key_fingerprint",e.target.value)}/></label>
        :<label className="field"><span>WinRM auth</span><select value={form.winrm_auth} onChange={e=>f("winrm_auth",e.target.value)}>
          <option value="ntlm">WinRM HTTPS · NTLM</option>
          <option value="basic">WinRM HTTPS · Basic</option>
         </select></label>}
      </>}</>}
   </div>}
   <div className="row wrap">
    <label><input type="checkbox" checked={form.allow_private}
     onChange={e=>f("allow_private",e.target.checked)}/>
     Explicit private-network / LAN opt-in</label>
    <label><input type="checkbox" checked={form.allow_self_signed}
     onChange={e=>f("allow_self_signed",e.target.checked)}/>
     Allow self-signed device TLS</label>
    <label>Sync every <input type="number" min="5" max="1440"
     value={form.interval_minutes} aria-label="Sync interval minutes"
     onChange={e=>f("interval_minutes",Number(e.target.value))}/> min</label>
    <button disabled={busy||!form.name}
     onClick={async()=>{const r=await act({action:"create",...form},
      "Connector created read-only.");if(r){show("Tools");setForm({...form,name:"",
      token:"",community:"",password:""});}}}>
     <PlugZap size={15}/> Create connector</button>
   </div>
   <small>Private addresses are refused unless you opt in per connector.
    Metadata/link-local addresses are always refused. SSH/WinRM/NETCONF
    arbitrary commands are never accepted; SSH/WinRM credentials live only
    in the isolated executor environment (credential_ref). Self-signed TLS
    is explicit per connector.</small>
  </FormCard>}
  {current==="Inventory"&&!!(data.engagements||[]).length&&<div className="fields">
   <ShieldCheck size={15}/><span>ARTEX engagement:</span>
   <label className="field"><span>ARTEX engagement</span><select value={engagement} onChange={e=>setEngagement(e.target.value)}>
    <option value="">Choose engagement for explicit scope/finding actions</option>
    {data.engagements.map(e=><option key={e.id} value={e.id}>
     {e.name} · {e.status}</option>)}
   </select></label>
  </div>}
  {current==="Tools"&&<article className="card stack cn-card">
   <strong>Connected tools</strong>
   {!instances.length&&<small>No connectors yet. Browse the catalog to get started.</small>}
   <div className="cn-list">{instances.map(x=><div className="cn-row" key={x.id}>
    <div className="row wrap"><strong>{x.name}</strong>
     <span className="cn-pill">{x.category}</span>
     <span className="cn-pill">{x.protocol}</span>
     <span className={"cn-pill "+proofClass(x.detail?.proof||x.detail?.maturity)}>
      {x.detail?.proof||x.detail?.maturity}</span>
     <span className={"cn-pill "+(x.last_status==="ok"?"cn-ok":
      x.last_status==="error"?"cn-bad":"cn-off")}>{x.last_status||"not synced"}</span>
     <span className="cn-pill">{words(x.status)}</span>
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
  </article>}
  {current==="Inventory"&&<>
  <small>Topology hints {s.topology_hints||0}</small>
  <article className="card stack cn-card cn-network">
   <div className="row wrap"><Network size={18}/><strong>Network topology hints</strong>
    <span className="cn-pill">interfaces · VLANs · ARP · routes</span></div>
   <small>Hints are evidence from device tables, not proof of physical cabling.
    Add a device asset to ARTEX only by explicit action and only inside scope.</small>
   <div className="cn-grid">
    {(data.assets||[]).filter(a=>a.detail?.network).slice(0,12).map(a=>{
     const n=a.detail.network||{},c=n.counts||{};
     return <div className="cn-row" key={"net-"+a.id}>
      <div className="row wrap"><strong>{a.name}</strong>
       <span className="cn-pill">{a.detail.adapter||a.kind}</span>
       <span className={"cn-pill "+(a.status==="up"?"cn-ok":"cn-warn")}>{words(a.status)}</span></div>
      <small>{c.interfaces||0} interfaces · {c.vlans||0} VLANs · {c.arp||0} ARP · {c.routes||0} routes</small>
      <div className="cn-topology">{(n.topology||[]).slice(0,6).map((h,i)=>
       <span key={i} className="cn-link">{h.from} → {h.to}<em>{h.type}</em></span>)}
       {!(n.topology||[]).length&&<small>No topology hints yet.</small>}</div>
      {!!(n.interfaces||[]).length&&<small>Interfaces: {(n.interfaces||[])
       .slice(0,8).map(i=>`${i.name} ${i.status}`).join(" · ")}</small>}
     </div>;})}
   </div>
   {!(data.assets||[]).some(a=>a.detail?.network)&&
    <small>No network inventory yet. Load network sample or sync a device.</small>}
  </article>
  <article className="card stack cn-card cn-network">
   <div className="row wrap"><ShieldCheck size={18}/>
    <strong>Server &amp; security inventory</strong>
    <span className="cn-pill">hypervisors · storage · BMC · containers · SIEM · IDS · scanners</span></div>
   <small>Read-only vendor inventory. Security events carry attacker IP,
    user and asset into Observe → Log anomaly correlation and can be
    imported to ARTEX findings only by your explicit action.</small>
   <div className="cn-grid">
    {(data.assets||[]).filter(a=>a.detail?.server||a.detail?.security)
     .slice(0,12).map(a=>{
      const g=a.detail.server||a.detail.security||{},c=g.counts||{};
      return <div className="cn-row" key={"ss-"+a.id}>
       <div className="row wrap"><strong>{a.name}</strong>
        <span className="cn-pill">{a.detail.adapter||a.kind}</span>
        <span className={"cn-pill "+(["up","running","protected"].includes(a.status)?"cn-ok":"cn-warn")}>{words(a.status)}</span></div>
       <small>{a.kind} · {a.address}
        {Object.keys(c).length?` · ${Object.entries(c).map(([k,v])=>`${v} ${k}`).join(" · ")}`:""}</small>
      </div>;})}
   </div>
   {!(data.assets||[]).some(a=>a.detail?.server||a.detail?.security)&&
    <small>No server/security inventory yet. Load the sample or sync a tool.</small>}
  </article>
  <article className="card stack cn-card cn-network">
   <div className="row wrap"><Wrench size={18}/>
    <strong>DevOps &amp; applications inventory</strong>
    <span className="cn-pill">CI · GitOps · IaC · registry · quality · incidents · data health</span></div>
   <small>Read-only pipelines, deployments, registries, incident tools
    and database/queue health metadata. Virgo never deploys, syncs,
    applies, acknowledges or reads data rows, keys or messages.</small>
   <div className="cn-grid">
    {(data.assets||[]).filter(a=>a.detail?.devops||a.detail?.application)
     .slice(0,12).map(a=>{
      const g=a.detail.devops||a.detail.application||{},c=g.counts||{};
      return <div className="cn-row" key={"da-"+a.id}>
       <div className="row wrap"><strong>{a.name}</strong>
        <span className="cn-pill">{a.detail.adapter||a.kind}</span>
        <span className={"cn-pill "+(["up","active","ready","running","operational"].includes(a.status)?"cn-ok":"cn-warn")}>{words(a.status)}</span></div>
       <small>{a.kind} · {a.address}
        {Object.keys(c).length?` · ${Object.entries(c).map(([k,v])=>`${v} ${k}`).join(" · ")}`:""}</small>
      </div>;})}
   </div>
   {!(data.assets||[]).some(a=>a.detail?.devops||a.detail?.application)&&
    <small>No DevOps/application inventory yet. Load the sample or sync a tool.</small>}
  </article>
  <div className="cn-grid">
   <article className="card stack cn-card"><strong>Normalized assets</strong>
    <div className="cn-list">{(data.assets||[]).slice(0,20).map(a=>
     <div className="cn-row" key={a.id}>
      <div className="row wrap"><strong>{a.name}</strong>
       <span className="cn-pill">{words(a.kind)}</span>
       <span className="cn-pill">{words(a.status)}</span></div>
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
  </>}
  {current==="Tools"&&!!(data.actions||[]).length&&<article className="card stack cn-card">
   <strong>Write approval queue</strong>
   <div className="cn-list">{data.actions.map(a=><div className="cn-row" key={a.id}>
    <div className="row wrap"><strong>{a.title}</strong>
     <span className="cn-pill">{instanceName(a.instance_id)}</span>
     <span className={"cn-pill "+(a.status==="pending"?"cn-warn":"cn-off")}>
      {words(a.status)}</span></div>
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
