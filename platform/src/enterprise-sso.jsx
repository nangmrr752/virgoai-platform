import React,{useEffect,useState} from "react";
import {KeyRound,Play,RefreshCw,ShieldCheck,Users} from "lucide-react";
import "./alert-noise.css";import "./log-anomaly.css";import "./ai-defense.css";
import "./enterprise-sso.css";
export function EnterpriseSso({api}){
 const [data,setData]=useState(null),[error,warn]=useState(""),
 [note,say]=useState(""),[busy,lock]=useState(false),
 [form,setForm]=useState({kind:"oidc",slug:"",name:"",issuer:"",
  client_id:"",secret_ref:"env:SSO_CLIENT_SECRET_MAIN",client_secret:"",
  groups_claim:"groups",jit:true,enabled:false,saml_entity_id:"",
  saml_sso_url:"",saml_cert_pem:""}),
 [mapForm,setMapForm]=useState({provider_id:"",group_name:"",
  role:"member"}),
 [policy,setPolicy]=useState({break_glass_email:"",require_sso:false});
 const kf=(k,v)=>setForm(f=>({...f,[k]:v}));
 async function load(){try{const d=await api("operations/sso");
   setData(d);setPolicy(d.policy||policy);}
  catch(e){warn(e.message);setData({providers:[],summary:{}});}}
 useEffect(()=>{load();},[]);
 async function act(body,msg){lock(true);warn("");say("");
  try{const r=await api("operations/sso",body);
   if(r.providers)setData(r);
   say(msg+(r.scim_token?
    " Token shown once — copy it into your IdP now: "+r.scim_token:"")+
    (r.discovery?" Discovery OK: "+r.discovery.issuer:"")+
    (r.metadata?" Metadata parsed: "+r.metadata.saml_entity_id:""));
   return r;}
  catch(e){warn(e.message);}finally{lock(false);}}
 if(!data)return <p>Loading enterprise SSO…</p>;
 const s=data.summary||{};
 return <section className="stack alert-noise log-anomaly ai-defense sso">
  <div className="row wrap"><KeyRound/><h2>Enterprise SSO</h2>
   <span className="an-badge">OIDC · SAML · SCIM</span></div>
  <small>Connect Entra ID, Okta, Google Workspace or any OIDC/SAML
   identity provider. OIDC uses discovery, authorization code + PKCE
   and JWKS ID-token verification; SAML assertions must be signed.
   SCIM provisions and deprovisions users and groups, group mappings
   set Virgo roles, and a local break-glass admin always keeps
   password sign-in. Client secrets are sealed or referenced by
   environment-variable name — never shown again.</small>
  {error&&<p role="alert">{error}</p>}{note&&<p role="status">{note}</p>}
  <div className="row wrap">
   <span className="an-pill">{s.providers||0} provider(s)</span>
   <span className={"an-pill "+(s.enabled?"an-ok":"an-bad")}>
    {s.enabled||0} enabled</span>
   <span className="an-pill">{s.mappings||0} group mapping(s)</span>
   <span className="an-pill">{s.scim_active||0}/{s.scim_users||0} SCIM users active</span>
   <span className="an-pill">{s.scim_groups||0} SCIM group(s)</span>
   <span className={"an-pill "+(data.break_glass?.ready?"an-ok":"an-bad")}>
    break-glass {data.break_glass?.ready?"ready":"missing"}</span>
   <button disabled={busy} onClick={load}><RefreshCw size={15}/> Refresh</button>
   {data.admin&&<button disabled={busy}
    onClick={()=>act({action:"sample"},
     "Sample provider registered (disabled).")}>
    <Play size={15}/> Sample provider</button>}
  </div>
  {(data.providers||[]).map(p=><article key={p.id}
   className={"card stack an-card ad-actor ai-"+(p.enabled?"low":"high")}>
   <div className="row wrap"><ShieldCheck size={16}/>
    <strong>{p.name}</strong>
    <span className="an-pill">{p.kind.toUpperCase()}</span>
    <span className={"an-pill "+(p.enabled?"an-ok":"an-bad")}>
     {p.enabled?"enabled":"disabled"}</span>
    <span className="an-pill">JIT {p.jit?"on":"off"}</span>
    <span className="an-pill">secret {p.has_secret?
     (p.secret_ref||"sealed"):"missing"}</span>
    <small>{p.kind==="oidc"?p.issuer+" · "+p.client_id:
     p.saml_entity_id+" · "+p.saml_sso_url}</small>
   </div>
   <div className="row wrap">
    <span className="an-pill">start {p.start_url}</span>
    {p.callback_url&&<span className="an-pill">callback {p.callback_url}</span>}
    {p.acs_url&&<span className="an-pill">ACS {p.acs_url}</span>}
    {p.metadata_url&&<span className="an-pill">metadata {p.metadata_url}</span>}
    {p.saml_cert_fingerprint&&<span className="an-pill">
     cert {p.saml_cert_fingerprint.slice(0,26)}…</span>}
    {p.discovery?.error&&<span className="an-pill an-bad">
     discovery: {p.discovery.error}</span>}
   </div>
   <div className="row wrap">
    {p.mappings.map(m=><span key={m.group_name} className="an-pill">
     {m.group_name} → {m.role}</span>)}
    {!p.mappings.length&&<small>No group mappings yet — SSO users
     keep their current role (member when JIT-created).</small>}
   </div>
   {data.admin&&<div className="row wrap">
    <button disabled={busy} onClick={()=>act(
     {action:"create-scim-token",provider_id:p.id,name:p.name+" SCIM"},
     "SCIM token created for "+p.name+".")}>
     <Users size={15}/> New SCIM token</button>
    <small>SCIM base: /scim/v2 (Users, Groups, ServiceProviderConfig)</small>
   </div>}
  </article>)}
  {data.admin&&<article className="card stack an-card">
   <strong>Add / update provider</strong>
   <div className="sso-grid">
    <label>Kind<select value={form.kind}
     onChange={e=>kf("kind",e.target.value)}>
     <option value="oidc">OIDC</option>
     <option value="saml">SAML 2.0</option></select></label>
    <label>Slug<input value={form.slug} placeholder="entra"
     onChange={e=>kf("slug",e.target.value)}/></label>
    <label>Name<input value={form.name} placeholder="Microsoft Entra ID"
     onChange={e=>kf("name",e.target.value)}/></label>
    {form.kind==="oidc"?<>
     <label>Issuer<input value={form.issuer}
      placeholder="https://login.microsoftonline.com/…/v2.0"
      onChange={e=>kf("issuer",e.target.value)}/></label>
     <label>Client ID<input value={form.client_id}
      onChange={e=>kf("client_id",e.target.value)}/></label>
     <label>Secret reference<input value={form.secret_ref}
      onChange={e=>kf("secret_ref",e.target.value)}/></label>
     <label>Client secret (sealed, optional)<input type="password"
      value={form.client_secret}
      onChange={e=>kf("client_secret",e.target.value)}/></label>
     <label>Groups claim<input value={form.groups_claim}
      onChange={e=>kf("groups_claim",e.target.value)}/></label>
    </>:<>
     <label>Entity ID<input value={form.saml_entity_id}
      onChange={e=>kf("saml_entity_id",e.target.value)}/></label>
     <label>SSO URL<input value={form.saml_sso_url}
      onChange={e=>kf("saml_sso_url",e.target.value)}/></label>
     <label>Signing certificate PEM<textarea rows={4}
      value={form.saml_cert_pem}
      onChange={e=>kf("saml_cert_pem",e.target.value)}/></label>
    </>}
    <label>JIT provisioning<input type="checkbox" checked={form.jit}
     onChange={e=>kf("jit",e.target.checked)}/></label>
    <label>Enabled<input type="checkbox" checked={form.enabled}
     onChange={e=>kf("enabled",e.target.checked)}/></label>
   </div>
   <div className="row wrap">
    <button disabled={busy||!form.slug}
     onClick={()=>act({action:"save-provider",provider:form},
      "Provider saved.")}>Save provider</button>
    <small>OIDC discovery is fetched and validated on save.
     Redirect URI to register at the IdP:
     /api/sso/&lt;slug&gt;/callback (OIDC) or /acs (SAML).</small>
   </div>
  </article>}
  {data.admin&&<article className="card stack an-card">
   <strong>Group → role mapping</strong>
   <div className="sso-grid">
    <label>Provider<select value={mapForm.provider_id}
     onChange={e=>setMapForm(f=>({...f,provider_id:e.target.value}))}>
     <option value="">Choose…</option>
     {(data.providers||[]).map(p=><option key={p.id} value={p.id}>
      {p.name}</option>)}</select></label>
    <label>IdP group<input value={mapForm.group_name}
     placeholder="virgo-developers"
     onChange={e=>setMapForm(f=>({...f,group_name:e.target.value}))}/></label>
    <label>Virgo role<select value={mapForm.role}
     onChange={e=>setMapForm(f=>({...f,role:e.target.value}))}>
     {["admin","developer","analyst","builder","reviewer","member"]
      .map(r=><option key={r} value={r}>{r}</option>)}</select></label>
   </div>
   <button disabled={busy||!mapForm.provider_id||!mapForm.group_name}
    onClick={()=>act({action:"save-mapping",
     provider_id:Number(mapForm.provider_id),
     group_name:mapForm.group_name,role:mapForm.role},
     "Mapping saved.")}>Save mapping</button>
  </article>}
  {data.admin&&<article className="card stack an-card">
   <strong>Break-glass &amp; sign-in policy</strong>
   <small>Local password admins: {(data.break_glass?.local_admins||[])
    .join(", ")||"none — create one before requiring SSO"}.
    The break-glass admin keeps password sign-in even when SSO is
    required, and SCIM cannot deprovision it.</small>
   <div className="sso-grid">
    <label>Break-glass email<input value={policy.break_glass_email}
     onChange={e=>setPolicy(p=>({...p,
      break_glass_email:e.target.value}))}/></label>
    <label>Require SSO (passwords off except break-glass)
     <input type="checkbox" checked={policy.require_sso}
      onChange={e=>setPolicy(p=>({...p,
       require_sso:e.target.checked}))}/></label>
   </div>
   <button disabled={busy} onClick={()=>act(
    {action:"save-policy",...policy},"Policy saved.")}>
    Save policy</button>
  </article>}
  {(data.scim_users||[]).length>0&&<article className="card stack an-card">
   <strong>SCIM users</strong>
   {data.scim_users.map(u=><div key={u.id} className="row wrap">
    <span className={"an-pill "+(u.active?"an-ok":"an-bad")}>
     {u.active?"active":"deprovisioned"}</span>
    <span>{u.email}</span><small>{u.role} · {u.external_id}</small>
   </div>)}
  </article>}
  {!(data.providers||[]).length&&<p>No provider yet. Register the
   sample to see the shape, then add your real IdP.</p>}
 </section>;}
