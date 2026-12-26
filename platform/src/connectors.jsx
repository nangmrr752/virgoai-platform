import React,{useEffect,useState} from "react";
import {PlugZap,RefreshCw,Play,Pause,Archive,RotateCcw,ShieldCheck,
 Search,Webhook,Network,Server,AppWindow,Wrench,MonitorSmartphone} from "lucide-react";
import "./connectors.css";
const icons={device:MonitorSmartphone,network:Network,security:ShieldCheck,
 server:Server,devops:Wrench,application:AppWindow};
const proofClass=p=>["live","live-read","generic-live","vendor-read-stub-proven"].includes(p)?"cn-ok":
 ["stub","generic-stub","profile-stub","executor-read"].includes(p)?"cn-warn":"cn-off";
export function Connectors({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
  [note,say]=useState(""),[busy,lock]=useState(false),
  [query,setQuery]=useState(""),[category,setCategory]=useState("all"),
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
 const spec=(data.catalog||[]).find(x=>x.key===form.catalog_key);
 const f=(k,v)=>setForm({...form,[k]:v});
 const instanceName=id=>instances.find(x=>x.id===id)?.name||`#${id}`;
 return <section className="stack connectors">
  <div className="row wrap"><PlugZap/><h2>Connector Hub</h2>
   <span className="cn-badge">Device · Network · Security · Server · DevOps · Application</span></div>
  <small>One registry for every tool. Network adapters (MikroTik, UniFi,
   Cisco, Arista, pfSense, OPNsense), server adapters (Proxmox, VMware,
   TrueNAS, Redfish/iDRAC/iLO, Docker, Podman) and security adapters
   (Wazuh, CrowdSec, Suricata, Zeek, Falco, Trivy, Grype, Vault metadata,
   Cloudflare WAF), DevOps adapters (GitHub Actions, GitLab, Jenkins,
   Argo CD, Flux, Terraform Cloud, AWX, Harbor/OCI registry, SonarQube)
   and application adapters (Teams, PagerDuty, Opsgenie, Statuspage,
   PostgreSQL/MySQL/Redis/RabbitMQ/Kafka health metadata only — no
   rows, keys or messages) are read-only and stub-proven, not claimed
   live yet. Events feed log-anomaly correlation. NETCONF is a fixed
   read profile with transport honestly labelled stub. SSH/WinRM fixed
   read profiles run only through the isolated SSH/WinRM executor
   (host-key pinning, HTTPS WinRM, credential env refs) and stay
   stub-labelled until it is configured. Credentials
   are sealed and never shown; writes need a different administrator and
   nothing executes writes. Security assets enter ARTEX scope only by
   your explicit action.</small>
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
   <span className={"cn-pill "+(data.ssh_winrm_executor_configured?"cn-ok":"cn-warn")}>
    SSH/WinRM executor {data.ssh_winrm_executor_configured?"configured":"not configured (stub)"}</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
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
   <span className="cn-pill">{s.network||0} network connector(s)</span>
   <span className="cn-pill">{s.server||0} server connector(s)</span>
   <span className="cn-pill">{s.security||0} security connector(s)</span>
   <span className="cn-pill">{s.devops||0} DevOps connector(s)</span>
   <span className="cn-pill">{s.application||0} application connector(s)</span>
   <span className="cn-pill">{s.topology_hints||0} topology hint(s)</span>
   <span className={"cn-pill "+(s.security_events?"cn-warn":"cn-ok")}>
    {s.security_events||0} critical/high security event(s)</span>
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
    {catalog.slice(0,40).map(x=><div className="cn-row" key={x.key}>
     <div className="row wrap"><strong>{x.label}</strong>
      <span className="cn-pill">{x.category}</span>
      <span className="cn-pill">{x.protocol}</span>
      <span className={"cn-pill "+proofClass(x.maturity)}>{x.maturity}</span>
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
    {spec?.protocol==="rest"&&<>
     <input value={form.username} placeholder="Username (basic-auth tools)"
      aria-label="Device username" onChange={e=>f("username",e.target.value)}/>
     <input type="password" value={form.password}
      placeholder="Device password / secret (sealed)" aria-label="Device password"
      onChange={e=>f("password",e.target.value)}/></>}
    {form.catalog_key==="cloudflare-waf"&&
     <input value={form.zone_id} placeholder="Cloudflare zone ID"
      aria-label="Cloudflare zone ID" onChange={e=>f("zone_id",e.target.value)}/>}
    {["suricata","zeek","falco","trivy","grype"].includes(form.catalog_key)&&
     <input value={form.feed_path} placeholder="Feed/report path e.g. /eve.json"
      aria-label="Feed path" onChange={e=>f("feed_path",e.target.value)}/>}
    {(data.devops_apps_adapters||[]).some(a=>a.id===form.catalog_key&&a.scope)&&
     <input value={form.scope_ref}
      placeholder={`Scope ref: ${(data.devops_apps_adapters||[])
       .find(a=>a.id===form.catalog_key)?.scope}`}
      aria-label="Scope ref" onChange={e=>f("scope_ref",e.target.value)}/>}
    {["postgres-health","mysql-health","redis-health","kafka-health"]
     .includes(form.catalog_key)&&
     <input value={form.feed_path}
      placeholder="Health metadata path e.g. /health"
      aria-label="Health path" onChange={e=>f("feed_path",e.target.value)}/>}
    {form.catalog_key==="unifi"&&<>
     <input value={form.site} placeholder="UniFi site" aria-label="UniFi site"
      onChange={e=>f("site",e.target.value)}/>
     <select value={form.controller_type} aria-label="UniFi controller type"
      onChange={e=>f("controller_type",e.target.value)}>
      <option value="network-controller">Network controller</option>
      <option value="unifi-os">UniFi OS</option></select></>}
   </div>}
   {(spec?.protocol==="snmp"||spec?.protocol==="ssh"||spec?.protocol==="netconf"||spec?.protocol==="winrm")&&<div className="row wrap">
    <input value={form.host} placeholder="Host or IP" aria-label="Host"
     onChange={e=>f("host",e.target.value)}/>
    {spec.protocol==="snmp"
     ?<input type="password" value={form.community}
       placeholder="SNMP community (sealed)" aria-label="SNMP community"
       onChange={e=>f("community",e.target.value)}/>
     :<><input value={form.username}
       placeholder={spec.protocol==="netconf"?"NETCONF username":spec.protocol==="winrm"?"WinRM username":"SSH username"}
       aria-label="Device username" onChange={e=>f("username",e.target.value)}/>
      <select value={form.profile} aria-label="Fixed read profile"
       onChange={e=>f("profile",e.target.value)}>
       {(spec.protocol==="netconf"?(data.netconf_profiles||[]):
        spec.protocol==="winrm"?(data.winrm_profiles||[]):
        (data.ssh_profiles||[])).map(p=><option key={p.id} value={p.id}>
        {p.label}{p.commands?`: ${p.commands.join("; ")}`:""}</option>)}
      </select>
      {(spec.protocol==="ssh"||spec.protocol==="winrm")&&<>
       <input value={form.credential_ref}
        placeholder="Executor credential env ref e.g. SSH_APP_SERVER_KEY"
        aria-label="Executor credential env ref"
        onChange={e=>f("credential_ref",e.target.value)}/>
       {spec.protocol==="ssh"
        ?<input value={form.host_key_fingerprint}
          placeholder="SSH host key fingerprint SHA256:..."
          aria-label="SSH host key fingerprint" style={{flex:1,minWidth:260}}
          onChange={e=>f("host_key_fingerprint",e.target.value)}/>
        :<select value={form.winrm_auth} aria-label="WinRM auth"
          onChange={e=>f("winrm_auth",e.target.value)}>
          <option value="ntlm">WinRM HTTPS · NTLM</option>
          <option value="basic">WinRM HTTPS · Basic</option>
         </select>}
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
      "Connector created read-only.");if(r)setForm({...form,name:"",
      token:"",community:"",password:""});}}>
     <PlugZap size={15}/> Create connector</button>
   </div>
   <small>Private addresses are refused unless you opt in per connector.
    Metadata/link-local addresses are always refused. SSH/WinRM/NETCONF
    arbitrary commands are never accepted; SSH/WinRM credentials live only
    in the isolated executor environment (credential_ref). Self-signed TLS
    is explicit per connector.</small>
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
       <span className={"cn-pill "+(a.status==="up"?"cn-ok":"cn-warn")}>{a.status}</span></div>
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
        <span className={"cn-pill "+(["up","running","protected"].includes(a.status)?"cn-ok":"cn-warn")}>{a.status}</span></div>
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
        <span className={"cn-pill "+(["up","active","ready","running","operational"].includes(a.status)?"cn-ok":"cn-warn")}>{a.status}</span></div>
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
