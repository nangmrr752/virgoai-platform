// Enterprise SSO + SCIM: database-configured OIDC providers (discovery,
// authorization code + PKCE S256, JWKS ID-token verification) and SAML
// 2.0 providers (metadata import, AuthnRequest redirect, ACS with signed
// assertion validation), SCIM 2.0 Users/Groups provisioning and
// deprovisioning, group-to-role mapping, and a local break-glass admin
// that keeps working when the IdP is down. Client secrets are sealed
// under SETTINGS_KEY or referenced by environment-variable name; SCIM
// bearer tokens are stored hashed and shown once. See
// docs/enterprise-sso.md.
import {createHash,createPublicKey,createVerify,randomBytes} from "node:crypto";
import {rateLimiter,readCappedJson} from "./rate-limit.mjs";
import express from "express";
import {loadKey,seal,open} from "./settings.mjs";
import {pinnedFetch} from "./outbound-fetch.mjs";
function bad(m,s=400){throw Object.assign(Error(m),{status:s,public:true});}
const str=(v,max=500)=>String(v??"").trim().slice(0,max);
export const SSO_ROLES=["admin","developer","analyst","builder",
 "reviewer","member"];
const sha=v=>createHash("sha256").update(v).digest("hex");
const b64url=b=>Buffer.from(b).toString("base64url");
export function pkcePair(){
 const verifier=b64url(randomBytes(48));
 return {verifier,challenge:b64url(createHash("sha256")
  .update(verifier).digest())};}
function httpsUrl(v,label){
 let u;try{u=new URL(str(v,500));}catch{bad(`${label} must be a URL`);}
 const local=["localhost","127.0.0.1","::1"].includes(u.hostname);
 if(u.protocol!=="https:"&&!(local&&u.protocol==="http:"))
  bad(`${label} must be https (http only for localhost fixtures)`);
 if(u.username||u.password)bad(`${label} must not carry credentials`);
 return u.href.replace(/\/$/,"");}
export function validateProvider(input={}){
 const kind=input.kind==="saml"?"saml":"oidc";
 const slug=str(input.slug,61).toLowerCase();
 if(!/^[a-z0-9][a-z0-9-]{1,60}$/.test(slug))
  bad("Provider slug must be lowercase letters, digits and dashes");
 const name=str(input.name,120)||slug;
 const secret_ref=str(input.secret_ref,120);
 if(secret_ref&&!/^env:SSO_CLIENT_SECRET_[A-Z0-9_]+$/.test(secret_ref))
  bad("secret_ref must look like env:SSO_CLIENT_SECRET_MAIN (dedicated prefix, name only)");
 const p={kind,slug,name,secret_ref,
  groups_claim:str(input.groups_claim,80)||"groups",
  jit:input.jit===true,enabled:input.enabled===true,
  issuer:"",client_id:"",saml_entity_id:"",saml_sso_url:"",
  saml_cert_pem:""};
 if(kind==="oidc"){
  p.issuer=httpsUrl(input.issuer,"OIDC issuer");
  p.client_id=str(input.client_id,200);
  if(!p.client_id)bad("OIDC client_id is required");
 }else{
  p.saml_entity_id=str(input.saml_entity_id,500);
  if(!p.saml_entity_id)bad("SAML entity ID is required");
  p.saml_sso_url=httpsUrl(input.saml_sso_url,"SAML SSO URL");
  p.saml_cert_pem=str(input.saml_cert_pem,8000);
  if(p.saml_cert_pem.includes("PRIVATE KEY"))
   bad("Paste the IdP signing certificate, never a private key");
  if(p.saml_cert_pem)certFingerprint(p.saml_cert_pem);
 }
 return p;}
export function certFingerprint(pem){
 try{const key=createPublicKey(pem);
  return "sha256:"+sha(key.export({type:"spki",format:"der"}));}
 catch{bad("SAML certificate is not a valid PEM certificate/public key");}}
export function validateDiscovery(doc,issuer){
 if(!doc||typeof doc!=="object")bad("Discovery document is not JSON");
 if(str(doc.issuer,500).replace(/\/$/,"")!==issuer.replace(/\/$/,""))
  bad("Discovery issuer does not match the configured issuer");
 for(const key of ["authorization_endpoint","token_endpoint","jwks_uri"])
  if(new URL(httpsUrl(doc[key],key)).origin!==new URL(issuer).origin)
   bad(`Discovery ${key} must share the issuer origin`);
 const out={issuer,
  authorization_endpoint:httpsUrl(doc.authorization_endpoint,
   "authorization_endpoint"),
  token_endpoint:httpsUrl(doc.token_endpoint,"token_endpoint"),
  jwks_uri:httpsUrl(doc.jwks_uri,"jwks_uri"),
  userinfo_endpoint:doc.userinfo_endpoint?
   httpsUrl(doc.userinfo_endpoint,"userinfo_endpoint"):"",
  scopes_supported:Array.isArray(doc.scopes_supported)?
   doc.scopes_supported.slice(0,50):[],
  id_token_signing_alg_values_supported:
   Array.isArray(doc.id_token_signing_alg_values_supported)?
   doc.id_token_signing_alg_values_supported.slice(0,20):[]};
 const grants=doc.grant_types_supported;
 if(Array.isArray(grants)&&!grants.includes("authorization_code"))
  bad("IdP does not advertise the authorization_code grant");
 const methods=doc.code_challenge_methods_supported;
 if(Array.isArray(methods)&&!methods.includes("S256"))
  bad("IdP does not advertise PKCE S256");
 return out;}
export async function fetchDiscovery(issuer,fetchImpl=null){
 const url=issuer.replace(/\/$/,"")+"/.well-known/openid-configuration";
 const res=fetchImpl?await fetchImpl(url,{headers:{accept:"application/json"},
  redirect:"error",signal:AbortSignal.timeout(10000)}):
  await pinnedFetch(url,{headers:{accept:"application/json"},
   redirect:"error",timeoutMs:10000,maxBodyBytes:262144,
   label:"SSO discovery"});
 if(!res.ok)bad(`Discovery fetch failed (${res.status})`,502);
 return validateDiscovery(await readCappedJson(res),issuer);}
export function authorizationUrl(discovery,{clientId,redirectUri,state,
 nonce,challenge,scope="openid email profile groups"}){
 const u=new URL(discovery.authorization_endpoint);
 u.search=new URLSearchParams({response_type:"code",client_id:clientId,
  redirect_uri:redirectUri,scope,state,nonce,
  code_challenge:challenge,code_challenge_method:"S256"}).toString();
 return u.href;}
const jwtPart=s=>JSON.parse(Buffer.from(s,"base64url").toString("utf8"));
export async function verifyIdToken(token,{discovery,clientId,nonce,
 fetchImpl=null,now=Date.now()}){
 const parts=str(token,20000).split(".");
 if(parts.length!==3)bad("ID token is not a JWT",401);
 let head,claims;
 try{head=jwtPart(parts[0]);claims=jwtPart(parts[1]);}
 catch{bad("ID token cannot be decoded",401);}
 if(!["RS256","ES256"].includes(head.alg))
  bad(`ID token alg ${head.alg} is not accepted (RS256/ES256 only)`,401);
 const res=fetchImpl?await fetchImpl(discovery.jwks_uri,
  {headers:{accept:"application/json"},redirect:"error",
   signal:AbortSignal.timeout(10000)}):
  await pinnedFetch(discovery.jwks_uri,
   {headers:{accept:"application/json"},redirect:"error",
    timeoutMs:10000,maxBodyBytes:262144,label:"SSO JWKS"});
 if(!res.ok)bad(`JWKS fetch failed (${res.status})`,502);
 const jwks=await readCappedJson(res);
 const jwk=(jwks.keys||[]).find(k=>k.kid===head.kid)||
  (jwks.keys||[])[0];
 if(!jwk)bad("JWKS has no signing key",401);
 const key=createPublicKey({key:jwk,format:"jwk"});
 const data=Buffer.from(parts[0]+"."+parts[1]);
 const sig=Buffer.from(parts[2],"base64url");
 const ok=head.alg==="RS256"?
  createVerify("RSA-SHA256").update(data).verify(key,sig):
  createVerify("SHA256").update(data)
   .verify({key,dsaEncoding:"ieee-p1363"},sig);
 if(!ok)bad("ID token signature does not verify",401);
 if(claims.iss!==discovery.issuer)bad("ID token issuer mismatch",401);
 const aud=Array.isArray(claims.aud)?claims.aud:[claims.aud];
 if(!aud.includes(clientId))bad("ID token audience mismatch",401);
 if(!claims.exp||claims.exp*1000<now)bad("ID token expired",401);
 if(nonce&&claims.nonce!==nonce)bad("ID token nonce mismatch",401);
 if(claims.email_verified!==true)
  bad("IdP must report email_verified=true",401);
 if(!claims.sub||!claims.email)
  bad("ID token needs sub and email claims",401);
 return claims;}
// --- SAML ---
const xmlText=(xml,tag)=>{
 const m=xml.match(new RegExp(
  `<(?:[\\w-]+:)?${tag}(?:\\s[^>]*)?>([^<]*)</(?:[\\w-]+:)?${tag}>`));
 return m?m[1].trim():"";};
const xmlAttr=(xml,tag,attr)=>{
 const m=xml.match(new RegExp(
  `<(?:[\\w-]+:)?${tag}\\b[^>]*\\b${attr}="([^"]*)"`));
 return m?m[1]:"";};
export function parseSamlMetadata(xml){
 const s=str(xml,200000);
 if(!s.includes("EntityDescriptor"))bad("Not SAML metadata XML");
 const entity=xmlAttr(s,"EntityDescriptor","entityID");
 const sso=(s.match(/<[^>]*SingleSignOnService[^>]*>/)||[""])[0];
 const location=(sso.match(/Location="([^"]*)"/)||[])[1]||"";
 const cert=(s.match(/<(?:[\w-]+:)?X509Certificate>([\s\S]*?)<\/(?:[\w-]+:)?X509Certificate>/)||[])[1]||"";
 const pem=cert?"-----BEGIN CERTIFICATE-----\n"+
  cert.replace(/\s+/g,"").replace(/(.{64})/g,"$1\n")+
  "\n-----END CERTIFICATE-----":"";
 if(!entity||!location)bad("Metadata needs entityID and SSO Location");
 if(pem)certFingerprint(pem);
 return {saml_entity_id:entity,
  saml_sso_url:httpsUrl(location,"SAML SSO URL"),
  saml_cert_pem:pem};}
export function samlAuthnRequest({id,issuer,acsUrl,destination,now}){
 const esc=v=>String(v).replace(/&/g,"&amp;").replace(/"/g,"&quot;");
 return `<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${esc(id)}" Version="2.0" IssueInstant="${now||new Date().toISOString()}" Destination="${esc(destination)}" AssertionConsumerServiceURL="${esc(acsUrl)}" ProtocolBinding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST"><saml:Issuer>${esc(issuer)}</saml:Issuer><samlp:NameIDPolicy Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress" AllowCreate="true"/></samlp:AuthnRequest>`;}
export function spMetadata({entityId,acsUrl}){
 const esc=v=>String(v).replace(/&/g,"&amp;").replace(/"/g,"&quot;");
 return `<?xml version="1.0" encoding="UTF-8"?>\n<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${esc(entityId)}"><md:SPSSODescriptor AuthnRequestsSigned="false" WantAssertionsSigned="true" protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol"><md:NameIDFormat>urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress</md:NameIDFormat><md:AssertionConsumerService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${esc(acsUrl)}" index="0" isDefault="true"/></md:SPSSODescriptor></md:EntityDescriptor>`;}
// Strict XML parsing for SAML assertions. The previous regex
// extraction was vulnerable to signature wrapping: claims inserted
// inside a moved Signature element were read while the digest (which
// strips Signature) still verified. Claims are now read only from the
// parsed, signed Assertion subtree outside the Signature element;
// duplicate claim elements, extra assertions/signatures, unknown
// Signature children and Reference-URI mismatches all fail closed.
// Canonicalization remains an exclusive-c14n subset (sorted
// attributes, whitespace-only inter-tag text dropped): IdPs whose
// exc-c14n output differs are refused, never accepted unsigned.
const XML_ENTITIES={amp:"&",lt:"<",gt:">",quot:'"',apos:"'"};
function xmlDecode(value){
 return String(value).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);|&/g,
  (m,body)=>{
   if(!body)bad("SAML XML has a bare ampersand",401);
   if(body[0]==="#"){
    const code=body[1]==="x"?parseInt(body.slice(2),16):
     parseInt(body.slice(1),10);
    if(!Number.isSafeInteger(code)||code<1||code>0x10ffff||
     (code>=0xd800&&code<=0xdfff))
     bad("SAML XML has an invalid character reference",401);
    return String.fromCodePoint(code);}
   if(!(body in XML_ENTITIES))
    bad("SAML XML uses an undefined entity",401);
   return XML_ENTITIES[body];});}
function parseXml(xml){
 const s=String(xml);
 if(/<!DOCTYPE|<!ENTITY|<!\[CDATA\[|<!--/i.test(s))
  bad("SAML XML with DTD, CDATA or comments refused",401);
 let i=0,nodes=0,root=null;
 const stack=[];
 const addText=(raw)=>{
  if(!raw)return;
  const text=xmlDecode(raw);
  if(!stack.length){
   if(text.trim())bad("SAML XML has text outside the root element",401);
   return;}
  stack.at(-1).text+=text;};
 while(i<s.length){
  const lt=s.indexOf("<",i);
  if(lt<0){addText(s.slice(i));break;}
  addText(s.slice(i,lt));
  if(s.startsWith("<?",lt)){
   const end=s.indexOf("?>",lt+2);
   if(end<0||lt!==0||!/^<\?xml\s/.test(s.slice(lt,lt+8)))
    bad("SAML XML processing instructions refused",401);
   i=end+2;continue;}
  const gt=s.indexOf(">",lt+1);
  if(gt<0)bad("SAML XML is truncated",401);
  let tag=s.slice(lt+1,gt);
  i=gt+1;
  if(tag.startsWith("/")){
   const name=tag.slice(1).trim();
   const node=stack.pop();
   if(!node||node.name!==name)
    bad("SAML XML has mismatched closing tags",401);
   continue;}
  const selfClosing=/\/\s*$/.test(tag);
  if(selfClosing)tag=tag.replace(/\/\s*$/,"");
  const m=tag.match(/^([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)((?:\s+[A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?\s*=\s*"[^"<]*")*)\s*$/);
  if(!m)bad("SAML XML has a malformed element",401);
  if(++nodes>5000||stack.length>64)
   bad("SAML XML is too large or too deep",401);
  const attrs={};
  for(const a of m[2].matchAll(/\s+([A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?)\s*=\s*"([^"<]*)"/g)){
   if(a[1] in attrs)bad("SAML XML has duplicate attributes",401);
   attrs[a[1]]=xmlDecode(a[2]);}
  const [prefix,local]=m[1].includes(":")?m[1].split(":"):[ "",m[1]];
  const node={name:m[1],prefix,local,attrs,children:[],text:"",
   selfClosing,parent:stack.at(-1)||null};
  if(stack.length)stack.at(-1).children.push(node);
  else{
   if(root)bad("SAML XML has multiple root elements",401);
   root=node;}
  if(!selfClosing)stack.push(node);}
 if(stack.length||!root)bad("SAML XML is incomplete",401);
 return root;}
const xmlChildren=(node,local)=>node.children.filter(c=>c.local===local);
function xmlDescendants(node,local,out=[]){
 for(const c of node.children){
  if(c.local===local)out.push(c);
  xmlDescendants(c,local,out);}
 return out;}
const xmlNodeText=node=>node.text.trim();
const xmlEscapeText=v=>v.replace(/&/g,"&amp;").replace(/</g,"&lt;")
 .replace(/>/g,"&gt;").replace(/\r/g,"&#xD;");
const xmlEscapeAttr=v=>xmlEscapeText(v).replace(/"/g,"&quot;")
 .replace(/\t/g,"&#x9;").replace(/\n/g,"&#xA;");
function canonicalNode(node,excludeSignature=false){
 const attrs=Object.keys(node.attrs).sort()
  .map(k=>` ${k}="${xmlEscapeAttr(node.attrs[k])}"`).join("");
 const children=node.children.filter(c=>
  !(excludeSignature&&c.local==="Signature"));
 const text=children.length&&!node.text.trim()?"":node.text;
 if(!children.length&&!text&&node.selfClosing)
  return `<${node.name}${attrs}/>`;
 return `<${node.name}${attrs}>${xmlEscapeText(text)}`+
  children.map(c=>canonicalNode(c)).join("")+`</${node.name}>`;}
export function samlCanonicalize(xml){
 const root=parseXml(xml);
 return canonicalNode(root,root.local==="Assertion");}
function exactlyOne(list,label){
 if(list.length!==1)
  bad(`SAML assertion must carry exactly one ${label}`,401);
 return list[0];}
export function verifySamlAssertion(xml,{entityId,certPem,audience,
 recipient,now=Date.now()}){
 const root=parseXml(str(xml,300000));
 const assertions=root.local==="Assertion"?[root]:
  xmlDescendants(root,"Assertion");
 const assertion=exactlyOne(assertions,"Assertion");
 if(xmlDescendants(assertion,"Assertion").length)
  bad("Nested SAML assertions refused",401);
 const assertionId=assertion.attrs.ID||"";
 if(!assertionId)bad("SAML assertion ID is required",401);
 if(assertion.attrs.Version&&assertion.attrs.Version!=="2.0")
  bad("Only SAML 2.0 assertions are accepted",401);
 // Signature must be a direct child; any other Signature anywhere in
 // the response is a wrapping attempt and fails closed.
 const signatures=xmlDescendants(root,"Signature");
 const sig=exactlyOne(signatures,"Signature");
 if(sig.parent!==assertion)
  bad("SAML Signature must be inside the signed Assertion",401);
 for(const child of sig.children)
  if(!["SignedInfo","SignatureValue","KeyInfo"].includes(child.local))
   bad("Unexpected element inside SAML Signature refused",401);
 const signedInfo=exactlyOne(xmlChildren(sig,"SignedInfo"),"SignedInfo");
 const signatureValue=xmlNodeText(exactlyOne(
  xmlChildren(sig,"SignatureValue"),"SignatureValue"))
  .replace(/\s+/g,"");
 const c14n=exactlyOne(xmlChildren(signedInfo,"CanonicalizationMethod"),
  "CanonicalizationMethod");
 if(c14n.attrs.Algorithm!=="http://www.w3.org/2001/10/xml-exc-c14n#")
  bad("Only exclusive canonicalization SAML signatures",401);
 const sigMethod=exactlyOne(xmlChildren(signedInfo,"SignatureMethod"),
  "SignatureMethod");
 if(sigMethod.attrs.Algorithm!=="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256")
  bad("Only RSA-SHA256 SAML signatures",401);
 const reference=exactlyOne(xmlChildren(signedInfo,"Reference"),
  "Reference");
 if(reference.attrs.URI!=="#"+assertionId)
  bad("SAML Reference URI does not name this Assertion",401);
 const transforms=xmlChildren(reference,"Transforms");
 if(transforms.length>1)bad("Duplicate SAML Transforms refused",401);
 if(transforms.length){
  const algorithms=xmlChildren(transforms[0],"Transform")
   .map(t=>t.attrs.Algorithm);
  const allowed=new Set([
   "http://www.w3.org/2000/09/xmldsig#enveloped-signature",
   "http://www.w3.org/2001/10/xml-exc-c14n#"]);
  if(!algorithms.length||algorithms.some(a=>!allowed.has(a)))
   bad("Unsupported SAML transform refused",401);}
 const digestMethod=exactlyOne(xmlChildren(reference,"DigestMethod"),
  "DigestMethod");
 if(digestMethod.attrs.Algorithm!=="http://www.w3.org/2001/04/xmlenc#sha256")
  bad("Only SHA-256 SAML digests",401);
 const digestValue=xmlNodeText(exactlyOne(
  xmlChildren(reference,"DigestValue"),"DigestValue")).replace(/\s+/g,"");
 if(!digestValue||!signatureValue)
  bad("SAML signature is incomplete",401);
 const digest=createHash("sha256")
  .update(canonicalNode(assertion,true)).digest("base64");
 if(digest!==digestValue)
  bad("SAML assertion digest mismatch (tampered?)",401);
 if(!certPem)bad("No IdP signing certificate configured",401);
 let ok=false;
 try{ok=createVerify("RSA-SHA256")
  .update(canonicalNode(signedInfo))
  .verify(createPublicKey(certPem),
   Buffer.from(signatureValue,"base64"));}
 catch{ok=false;}
 if(!ok)bad("SAML signature does not verify",401);
 // Claims: only from the signed subtree, never from Signature, and
 // duplicates of any claim element are refused outright.
 for(const local of ["Issuer","NameID","Conditions","Audience",
  "SubjectConfirmationData"])
  if(xmlDescendants(assertion,local)
   .filter(n=>n.parent!==sig).length>1)
   bad(`Duplicate SAML ${local} refused`,401);
 const issuer=xmlNodeText(exactlyOne(
  xmlChildren(assertion,"Issuer"),"Issuer"));
 if(issuer!==entityId)bad("SAML issuer mismatch",401);
 const subject=exactlyOne(xmlChildren(assertion,"Subject"),"Subject");
 const nameId=xmlNodeText(exactlyOne(
  xmlChildren(subject,"NameID"),"NameID"));
 if(!/^[^@\s]+@[^@\s]+$/.test(nameId))
  bad("SAML NameID must be an email address",401);
 const confirmation=exactlyOne(
  xmlChildren(subject,"SubjectConfirmation"),"SubjectConfirmation");
 const confirmationData=exactlyOne(
  xmlChildren(confirmation,"SubjectConfirmationData"),
  "SubjectConfirmationData");
 const conditions=exactlyOne(
  xmlChildren(assertion,"Conditions"),"Conditions");
 const notBefore=conditions.attrs.NotBefore||"";
 const notAfter=conditions.attrs.NotOnOrAfter||"";
 if(!notAfter||Number.isNaN(Date.parse(notAfter)))
  bad("SAML assertion must carry Conditions NotOnOrAfter",401);
 if(notBefore&&Date.parse(notBefore)>now+60000)
  bad("SAML assertion not yet valid",401);
 if(Date.parse(notAfter)<now-60000)
  bad("SAML assertion expired",401);
 const restrictions=xmlChildren(conditions,"AudienceRestriction");
 if(restrictions.length>1)
  bad("Duplicate SAML AudienceRestriction refused",401);
 const aud=restrictions.length?xmlNodeText(exactlyOne(
  xmlChildren(restrictions[0],"Audience"),"Audience")):"";
 if(audience&&aud!==audience)bad("SAML audience mismatch",401);
 const recip=confirmationData.attrs.Recipient||"";
 if(recipient&&recip!==recipient)
  bad("SAML recipient mismatch",401);
 const groups=[];
 for(const statement of xmlChildren(assertion,"AttributeStatement"))
  for(const attribute of xmlChildren(statement,"Attribute"))
   if(/group/i.test(attribute.attrs.Name||""))
    for(const value of xmlChildren(attribute,"AttributeValue"))
     groups.push(xmlNodeText(value));
 return {email:nameId.toLowerCase(),sub:nameId,groups,
  assertion_id:assertionId,expires_at:new Date(notAfter).toISOString(),
  in_response_to:confirmationData.attrs.InResponseTo||""};}
// --- mapping / SCIM shapes ---
export function roleForGroups(groups,mappings){
 const have=new Set(groups||[]);
 const roles=(mappings||[]).filter(m=>have.has(m.group_name))
  .map(m=>m.role);
 return SSO_ROLES.find(r=>roles.includes(r))||null;}
export function validateMapping(input={}){
 const group_name=str(input.group_name,200);
 if(!group_name)bad("group_name is required");
 if(!SSO_ROLES.includes(input.role))
  bad("role must be one of "+SSO_ROLES.join(", "));
 return {group_name,role:input.role};}
export function scimUserResource(row){
 return {schemas:["urn:ietf:params:scim:schemas:core:2.0:User"],
  id:String(row.id),externalId:row.external_id,
  userName:row.email,active:row.active!==false&&row.role!=="disabled",
  emails:[{value:row.email,primary:true}],
  meta:{resourceType:"User",
   location:`/scim/v2/Users/${row.id}`}};}
export function parseScimUser(input={}){
 const email=str(input.userName||input.emails?.[0]?.value,254)
  .toLowerCase();
 if(!/^[^@\s]+@[^@\s]+$/.test(email))bad("SCIM userName must be an email");
 return {email,external_id:str(input.externalId,200)||email,
  active:input.active!==false,
  display_name:str(input.displayName,200)};}
export function parseScimGroup(input={}){
 const display_name=str(input.displayName,200);
 if(!display_name)bad("SCIM group displayName is required");
 const members=(Array.isArray(input.members)?input.members:[])
  .map(m=>str(m?.value,200)).filter(Boolean).slice(0,1000);
 return {display_name,external_id:str(input.externalId,200)||display_name,
  members};}
export function sampleSsoData(){
 return {provider:{kind:"oidc",slug:"sample-idp",name:"Sample IdP",
   issuer:"https://idp.example.com",client_id:"virgo-sample",
   secret_ref:"env:SSO_CLIENT_SECRET_SAMPLE",groups_claim:"groups",
   jit:true,enabled:false},
  mappings:[{group_name:"virgo-admins",role:"admin"},
   {group_name:"virgo-developers",role:"developer"},
   {group_name:"virgo-ops",role:"analyst"},
   {group_name:"everyone",role:"member"}]};}
// --- install ---
const aad=(team,slug)=>`sso:${team}:${slug}`;
async function providerRow(one,slug){
 const row=await one(`select *,count(*) over() as slug_count
  from sso_providers where slug=$1 and enabled order by id limit 1`,slug)
  .catch(()=>null);
 if(row&&Number(row.slug_count)>1)
  bad("SSO slug is ambiguous across workspaces; rename one provider",409);
 return row;}
async function mappingsFor(rows,id){
 return rows(`select group_name,role from sso_group_mappings
  where provider_id=$1 order by id`,id).catch(()=>[]);}
async function provisionSso({one,rows},provider,{sub,email,groups}){
 const identity=JSON.stringify([provider.kind,provider.team,
  Number(provider.id),provider.slug,sub]);
 const role=roleForGroups(groups,await mappingsFor(rows,provider.id));
 const existing=await one(
  `select * from people where team=$3 and (identity=$1 or
   (email=$2 and hash is null and identity is null)) order by
   (identity=$1) desc limit 1`,identity,email,provider.team).catch(()=>null);
 if(!existing){
  const other=await one("select team from people where email=$1",email)
   .catch(()=>null);
  if(other)bad("This email belongs to a different workspace",403);}
 if(existing&&existing.hash)
  bad("A local password account owns this email; sign in locally",403);
 if(!existing){
  if(!provider.jit)
   bad("Ask your administrator for an SSO account (JIT is off)",403);
  const created=await one(
   `insert into people(identity,email,role,team,directory_groups,
     directory_synced) values($1,$2,$3,$4,$5,now())
    returning id,email,role,team`,identity,email,role||"member",
   provider.team,groups||[]);
  return created;}
 if(existing.role==="disabled")bad("Account is disabled",403);
 const nextRole=role||existing.role;
 const updated=await one(
  `update people set identity=$1,role=$2,directory_groups=$3,
    directory_synced=now() where id=$4 and team=$5
    returning id,email,role,team`,
  identity,nextRole,groups||[],existing.id,provider.team);
 if(nextRole!==existing.role)
  await rows("delete from sessions where person=$1",existing.id);
 return updated;}
function clientSecret(provider){
 if(provider.secret_ref?.startsWith("env:"))
  return process.env[provider.secret_ref.slice(4)]||"";
 if(provider.secret_sealed){
  const key=loadKey(process.env.SETTINGS_KEY);
  if(!key)bad("SETTINGS_KEY is not configured to unseal the secret",500);
  return open(key,provider.secret_sealed,
   aad(provider.team,provider.slug)).client_secret||"";}
 return "";}
export function installEnterpriseSsoPublic(app,{one,rows,session,origin}){
 const db={one,rows};
 app.use("/api/sso",rateLimiter({limit:300}));
 app.use("/scim/v2",rateLimiter({limit:1200}));
 app.get("/api/sso/:slug/start",async(req,res)=>{
  const provider=await providerRow(one,req.params.slug);
  if(!provider)bad("SSO provider not found or disabled",404);
  const state=b64url(randomBytes(32)),nonce=b64url(randomBytes(24));
  const secure=origin.startsWith("https:");
  res.cookie("virgo_sso_flow",state,{httpOnly:true,path:"/api/sso",
   sameSite:provider.kind==="saml"&&secure?"none":"lax",secure,
   maxAge:600000});
  await rows("delete from sso_flows where expires<now()").catch(()=>{});
  if(provider.kind==="oidc"){
   const discovery=provider.discovery?.authorization_endpoint?
    provider.discovery:await fetchDiscovery(provider.issuer);
   const {verifier,challenge}=pkcePair();
   await rows(`insert into sso_flows(state_hash,provider_id,verifier,
     nonce,expires) values($1,$2,$3,$4,now()+interval '10 minutes')`,
    sha(state),provider.id,verifier,nonce);
   return res.redirect(authorizationUrl(discovery,{
    clientId:provider.client_id,
    redirectUri:`${origin}/api/sso/${provider.slug}/callback`,
    state,nonce,challenge}));}
  const requestId="_"+b64url(randomBytes(16));
  await rows(`insert into sso_flows(state_hash,provider_id,verifier,
    nonce,expires) values($1,$2,$3,$4,now()+interval '10 minutes')`,
   sha(state),provider.id,requestId,nonce);
  const request=samlAuthnRequest({id:requestId,
   issuer:origin,acsUrl:`${origin}/api/sso/${provider.slug}/acs`,
   destination:provider.saml_sso_url});
  const u=new URL(provider.saml_sso_url);
  u.searchParams.set("SAMLRequest",
   Buffer.from(request).toString("base64"));
  u.searchParams.set("RelayState",state);
  return res.redirect(u.href);});
 app.get("/api/sso/:slug/callback",async(req,res)=>{
  const provider=await providerRow(one,req.params.slug);
  if(!provider||provider.kind!=="oidc")bad("OIDC provider not found",404);
  const flow=await one(`delete from sso_flows where state_hash=$1
   and provider_id=$2 and expires>now() returning *`,
   sha(str(req.query.state,200)),provider.id).catch(()=>null);
  if(!flow||req.headers.cookie?.match(/(?:^|; )virgo_sso_flow=([^;]+)/)?.[1]!==req.query.state)
   bad("SSO flow expired or state mismatch",401);
  res.clearCookie("virgo_sso_flow",{path:"/api/sso"});
  if(!req.query.code)bad("IdP returned no authorization code",401);
  const discovery=provider.discovery?.token_endpoint?
   provider.discovery:await fetchDiscovery(provider.issuer);
  const body=new URLSearchParams({grant_type:"authorization_code",
   code:str(req.query.code,2000),client_id:provider.client_id,
   redirect_uri:`${origin}/api/sso/${provider.slug}/callback`,
   code_verifier:flow.verifier});
  const secret=clientSecret(provider);
  if(secret)body.set("client_secret",secret);
  const tokenRes=await pinnedFetch(discovery.token_endpoint,{method:"POST",
   headers:{"content-type":"application/x-www-form-urlencoded",
    accept:"application/json"},body,redirect:"error",
   timeoutMs:10000,maxBodyBytes:262144,label:"SSO token endpoint"});
  if(!tokenRes.ok)bad(`Token exchange failed (${tokenRes.status})`,502);
  const tokens=await readCappedJson(tokenRes);
  const claims=await verifyIdToken(tokens.id_token,{discovery,
   clientId:provider.client_id,nonce:flow.nonce});
  const groups=Array.isArray(claims[provider.groups_claim])?
   claims[provider.groups_claim].filter(g=>typeof g==="string")
    .slice(0,200):[];
  const user=await provisionSso(db,provider,{sub:String(claims.sub),
   email:String(claims.email).toLowerCase(),groups});
  await session(res,user.id,"oidc");
  return res.redirect("/");});
 app.get("/api/sso/:slug/metadata",async(req,res)=>{
  const provider=await providerRow(one,req.params.slug);
  if(!provider||provider.kind!=="saml")bad("SAML provider not found",404);
  res.type("application/samlmetadata+xml").send(spMetadata({
   entityId:origin,acsUrl:`${origin}/api/sso/${provider.slug}/acs`}));});
 app.post("/api/sso/:slug/acs",
  express.urlencoded({extended:false,limit:"512kb"}),
  async(req,res)=>{
   const provider=await providerRow(one,req.params.slug);
   if(!provider||provider.kind!=="saml")bad("SAML provider not found",404);
   const flow=await one(`delete from sso_flows where state_hash=$1
    and provider_id=$2 and expires>now() returning *`,
    sha(str(req.body?.RelayState,200)),provider.id).catch(()=>null);
   if(!flow||req.headers.cookie?.match(/(?:^|; )virgo_sso_flow=([^;]+)/)?.[1]!==req.body?.RelayState)
    bad("SAML flow expired or RelayState mismatch",401);
   res.clearCookie("virgo_sso_flow",{path:"/api/sso"});
   const xml=Buffer.from(str(req.body?.SAMLResponse,400000),
    "base64").toString("utf8");
   const assertion=verifySamlAssertion(xml,{
    entityId:provider.saml_entity_id,certPem:provider.saml_cert_pem,
    audience:origin,
    recipient:`${origin}/api/sso/${provider.slug}/acs`});
   if(!assertion.in_response_to||assertion.in_response_to!==flow.verifier)
    bad("SAML InResponseTo does not match this flow",401);
   await rows("delete from saml_assertion_replay where expires<now()")
    .catch(()=>{});
   const replay=await one(`insert into saml_assertion_replay
     (provider_id,assertion_id,expires) values($1,$2,$3)
     on conflict do nothing returning assertion_id`,
    provider.id,assertion.assertion_id,assertion.expires_at).catch(()=>null);
   if(!replay)bad("SAML assertion replay refused",401);
   const user=await provisionSso(db,provider,assertion);
   await session(res,user.id,"saml");
   return res.redirect("/");});
 // SCIM 2.0 (bearer token, hashed at rest)
 const scimAuth=async(req)=>{
  const token=(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
  if(!token)bad("SCIM bearer token required",401);
  const row=await one(`select * from scim_tokens where token_hash=$1
   and revoked_at is null`,sha(token)).catch(()=>null);
  if(!row)bad("SCIM token not recognized",401);
  await rows("update scim_tokens set last_used_at=now() where id=$1",
   row.id).catch(()=>{});
  return row;};
 const scimJson=express.json({limit:"512kb",
  type:["application/json","application/scim+json"]});
 const userRow=async(team,id)=>one(
  `select su.*,p.email,p.role from scim_users su
   join people p on p.id=su.person_id where su.team=$1 and su.id=$2`,
  team,Number(id)||0).catch(()=>null);
 async function applyScimUser(auth,input,existing){
  const policy=await one("select * from sso_policy where team=$1",
   auth.team).catch(()=>null);
  if(policy?.break_glass_email===input.email&&!input.active)
   bad("Break-glass admin cannot be deprovisioned by SCIM",403);
  let person=existing?await one("select * from people where id=$1",
   existing.person_id):await one(
   "select * from people where email=$1",input.email).catch(()=>null);
  if(person&&person.team!==auth.team)
   bad("SCIM user belongs to a different workspace",403);
  if(person?.hash)bad("Local password account cannot be SCIM-managed",403);
  const role=input.active?(person&&person.role!=="disabled"?
   person.role:"member"):"disabled";
  if(!person)person=await one(
   `insert into people(identity,email,role,team) values($1,$2,$3,$4)
    returning *`,JSON.stringify(["scim",input.external_id]),
   input.email,role,auth.team);
  else person=await one(
   `update people set email=$1,role=$2 where id=$3 and team=$4 returning *`,
   input.email,role,person.id,auth.team);
  if(!input.active)
   await rows("delete from sessions where person=$1",person.id);
  const row=existing?await one(
   `update scim_users set external_id=$1,active=$2,updated_at=now()
    where id=$3 returning *`,input.external_id,input.active,existing.id):
   await one(`insert into scim_users(team,provider_id,external_id,
     person_id,active) values($1,$2,$3,$4,$5)
     on conflict(team,external_id) do update set active=$5,
     updated_at=now() returning *`,auth.team,auth.provider_id,
    input.external_id,person.id,input.active);
  return {...row,email:person.email,role:person.role};}
 async function applyGroupRoles(auth){
  const groups=await rows(
   "select * from scim_groups where team=$1",auth.team).catch(()=>[]);
  const provider=auth.provider_id?await one(
   "select * from sso_providers where id=$1",auth.provider_id)
   .catch(()=>null):null;
  const mappings=provider?await mappingsFor(rows,provider.id):[];
  for(const g of groups){
   const members=typeof g.members==="string"?
    JSON.parse(g.members):g.members||[];
   for(const memberId of members){
    const su=await userRow(auth.team,memberId);
    if(!su||!su.active)continue;
    const memberGroups=groups.filter(x=>{
     const ms=typeof x.members==="string"?JSON.parse(x.members):
      x.members||[];return ms.map(String).includes(String(memberId));})
     .map(x=>x.display_name);
    const role=roleForGroups(memberGroups,mappings);
    if(role&&role!==su.role){
     await one(`update people set role=$1 where id=$2 and team=$3
      returning id`,role,su.person_id,auth.team);
     await rows("delete from sessions where person=$1",su.person_id);}}}}
 app.get("/scim/v2/ServiceProviderConfig",async(req,res)=>{
  await scimAuth(req);
  res.json({schemas:["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
   patch:{supported:true},bulk:{supported:false},
   filter:{supported:true,maxResults:200},
   changePassword:{supported:false},sort:{supported:false},
   etag:{supported:false},
   authenticationSchemes:[{type:"oauthbearertoken",
    name:"Bearer token",description:"Virgo SCIM token (shown once)"}]});});
 app.get("/scim/v2/Users",async(req,res)=>{
  const auth=await scimAuth(req);
  const list=await rows(`select su.*,p.email,p.role from scim_users su
   join people p on p.id=su.person_id where su.team=$1 order by su.id
   limit 200`,auth.team).catch(()=>[]);
  res.json({schemas:["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
   totalResults:list.length,startIndex:1,itemsPerPage:list.length,
   Resources:list.map(scimUserResource)});});
 app.post("/scim/v2/Users",scimJson,async(req,res)=>{
  const auth=await scimAuth(req);
  const row=await applyScimUser(auth,parseScimUser(req.body||{}));
  res.status(201).json(scimUserResource(row));});
 app.get("/scim/v2/Users/:id",async(req,res)=>{
  const auth=await scimAuth(req);
  const row=await userRow(auth.team,req.params.id);
  if(!row)bad("SCIM user not found",404);
  res.json(scimUserResource(row));});
 const putUser=async(req,res)=>{
  const auth=await scimAuth(req);
  const existing=await userRow(auth.team,req.params.id);
  if(!existing)bad("SCIM user not found",404);
  const input=parseScimUser({userName:existing.email,
   externalId:existing.external_id,...(req.body||{})});
  if(req.method==="PATCH"){
   const ops=req.body?.Operations||[];
   for(const op of ops)
    if(/active/i.test(op.path||"")||op.value?.active!=null)
     input.active=(op.value?.active??op.value)!==false;}
  const row=await applyScimUser(auth,input,existing);
  res.json(scimUserResource(row));};
 app.put("/scim/v2/Users/:id",scimJson,putUser);
 app.patch("/scim/v2/Users/:id",scimJson,putUser);
 app.delete("/scim/v2/Users/:id",async(req,res)=>{
  const auth=await scimAuth(req);
  const existing=await userRow(auth.team,req.params.id);
  if(!existing)bad("SCIM user not found",404);
  await applyScimUser(auth,{email:existing.email,
   external_id:existing.external_id,active:false},existing);
  res.status(204).end();});
 const groupResource=g=>({schemas:
  ["urn:ietf:params:scim:schemas:core:2.0:Group"],id:String(g.id),
  externalId:g.external_id,displayName:g.display_name,
  members:(typeof g.members==="string"?JSON.parse(g.members):
   g.members||[]).map(v=>({value:String(v)})),
  meta:{resourceType:"Group",location:`/scim/v2/Groups/${g.id}`}});
 app.get("/scim/v2/Groups",async(req,res)=>{
  const auth=await scimAuth(req);
  const list=await rows("select * from scim_groups where team=$1 "+
   "order by id limit 200",auth.team).catch(()=>[]);
  res.json({schemas:["urn:ietf:params:scim:api:messages:2.0:ListResponse"],
   totalResults:list.length,startIndex:1,itemsPerPage:list.length,
   Resources:list.map(groupResource)});});
 app.post("/scim/v2/Groups",scimJson,async(req,res)=>{
  const auth=await scimAuth(req);
  const input=parseScimGroup(req.body||{});
  const row=await one(`insert into scim_groups(team,provider_id,
    external_id,display_name,members) values($1,$2,$3,$4,$5)
    on conflict(team,external_id) do update set display_name=$4,
    members=$5,updated_at=now() returning *`,auth.team,
   auth.provider_id,input.external_id,input.display_name,
   JSON.stringify(input.members));
  await applyGroupRoles(auth);
  res.status(201).json(groupResource(row));});
 app.put("/scim/v2/Groups/:id",scimJson,async(req,res)=>{
  const auth=await scimAuth(req);
  const input=parseScimGroup(req.body||{});
  const row=await one(`update scim_groups set display_name=$1,
    members=$2,updated_at=now() where team=$3 and id=$4 returning *`,
   input.display_name,JSON.stringify(input.members),auth.team,
   Number(req.params.id)||0).catch(()=>null);
  if(!row)bad("SCIM group not found",404);
  await applyGroupRoles(auth);
  res.json(groupResource(row));});
 app.delete("/scim/v2/Groups/:id",async(req,res)=>{
  const auth=await scimAuth(req);
  await rows("delete from scim_groups where team=$1 and id=$2",
   auth.team,Number(req.params.id)||0);
  res.status(204).end();});}
async function ssoState({one,rows},team){
 const providers=await rows(`select * from sso_providers where team=$1
  order by id`,team).catch(()=>[]);
 const list=[];
 for(const p of providers){
  const mappings=await mappingsFor(rows,p.id);
  list.push({id:Number(p.id),kind:p.kind,slug:p.slug,name:p.name,
   issuer:p.issuer,client_id:p.client_id,secret_ref:p.secret_ref,
   has_secret:Boolean(p.secret_sealed||p.secret_ref),
   discovery:p.discovery||{},saml_entity_id:p.saml_entity_id,
   saml_sso_url:p.saml_sso_url,
   saml_cert_fingerprint:p.saml_cert_pem?
    certFingerprint(p.saml_cert_pem):"",
   groups_claim:p.groups_claim,jit:p.jit,enabled:p.enabled,
   mappings,start_url:`/api/sso/${p.slug}/start`,
   metadata_url:p.kind==="saml"?`/api/sso/${p.slug}/metadata`:"",
   acs_url:p.kind==="saml"?`/api/sso/${p.slug}/acs`:"",
   callback_url:p.kind==="oidc"?`/api/sso/${p.slug}/callback`:""});}
 const tokens=await rows(`select id,name,provider_id,created_at,
   last_used_at,revoked_at from scim_tokens where team=$1
   order by id desc limit 20`,team).catch(()=>[]);
 const users=await rows(`select su.id,su.external_id,su.active,
   p.email,p.role from scim_users su join people p
   on p.id=su.person_id where su.team=$1 order by su.id desc limit 50`,
  team).catch(()=>[]);
 const groups=await rows(`select id,external_id,display_name,members
   from scim_groups where team=$1 order by id desc limit 50`,team)
  .catch(()=>[]);
 const policy=await one("select * from sso_policy where team=$1",team)
  .catch(()=>null);
 const localAdmins=await rows(`select email from people
   where team=$1 and role='admin' and hash is not null order by id`,
  team).catch(()=>[]);
 return {providers:list,
  scim_tokens:tokens.map(t=>({...t,id:Number(t.id)})),
  scim_users:users.map(u=>({...u,id:Number(u.id)})),
  scim_groups:groups.map(g=>({...g,id:Number(g.id),
   members:typeof g.members==="string"?JSON.parse(g.members):
    g.members||[]})),
  policy:{break_glass_email:policy?.break_glass_email||"",
   require_sso:policy?.require_sso===true},
  break_glass:{local_admins:localAdmins.map(a=>a.email),
   ready:localAdmins.length>0},
  summary:{providers:list.length,
   enabled:list.filter(p=>p.enabled).length,
   mappings:list.reduce((n,p)=>n+p.mappings.length,0),
   scim_users:users.length,
   scim_active:users.filter(u=>u.active).length,
   scim_groups:groups.length},
  encryption_available:Boolean(loadKey(process.env.SETTINGS_KEY)),
  admin:false};}
export function installEnterpriseSso(app,{one,rows,allow,check,event,origin}){
 const db={one,rows},base="/api/operations/sso";
 app.get(base,allow("Operations"),async(req,res)=>{
  const s=await ssoState(db,req.user.team);
  s.admin=req.user.role==="admin";res.json(s);});
 app.post(base,allow("Operations"),async(req,res)=>{
  const action=req.body?.action,team=req.user.team;
  const reply=async(extra={},status=200)=>{
   const s=await ssoState(db,team);
   s.admin=req.user.role==="admin";
   return res.status(status).json({...extra,...s});};
  const admin=()=>check(req.user.role==="admin",
   "Administrator required",403);
  if(action==="sample"){admin();
   const sample=sampleSsoData();
   let provider=await one(`select * from sso_providers
     where team=$1 and slug=$2`,team,sample.provider.slug)
    .catch(()=>null);
   if(!provider){
    const p=validateProvider(sample.provider);
    provider=await one(`insert into sso_providers(team,slug,kind,name,
      issuer,client_id,secret_ref,groups_claim,jit,enabled,created_by)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,false,$10) returning *`,
     team,p.slug,p.kind,p.name,p.issuer,p.client_id,p.secret_ref,
     p.groups_claim,p.jit,req.user.id);
    for(const m of sample.mappings)
     await rows(`insert into sso_group_mappings(provider_id,
       group_name,role) values($1,$2,$3)
       on conflict(provider_id,group_name) do nothing`,
      provider.id,m.group_name,m.role);}
   await event(req,"Admin",
    "Enterprise SSO sample provider registered (disabled)");
   return reply({sample:true},201);}
  if(action==="save-provider"){admin();
   const p=validateProvider(req.body?.provider||{});
   const slugOwner=await one(
    "select team from sso_providers where slug=$1 and team<>$2 limit 1",
    p.slug,team).catch(()=>null);
   check(!slugOwner,"SSO slug is already used by another workspace",409);
   let sealed="";
   const secret=str(req.body?.provider?.client_secret,500);
   if(secret){
    const key=loadKey(process.env.SETTINGS_KEY);
    check(key,"SETTINGS_KEY required to seal the client secret",400);
    sealed=seal(key,{client_secret:secret},aad(team,p.slug));}
   let discovery={};
   if(p.kind==="oidc"&&req.body?.discover!==false){
    try{discovery=await fetchDiscovery(p.issuer);}
    catch(e){if(p.enabled)throw e;
     discovery={error:e.message};}}
   const row=await one(`insert into sso_providers(team,slug,kind,name,
     issuer,client_id,secret_ref,secret_sealed,discovery,
     saml_entity_id,saml_sso_url,saml_cert_pem,groups_claim,jit,
     enabled,created_by)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     on conflict(team,slug) do update set kind=$3,name=$4,issuer=$5,
     client_id=$6,secret_ref=$7,
     secret_sealed=case when $8='' then sso_providers.secret_sealed
       else $8 end,discovery=$9,saml_entity_id=$10,saml_sso_url=$11,
     saml_cert_pem=$12,groups_claim=$13,jit=$14,enabled=$15,
     updated_at=now() returning *`,team,p.slug,p.kind,p.name,p.issuer,
    p.client_id,p.secret_ref,sealed,JSON.stringify(discovery),
    p.saml_entity_id,p.saml_sso_url,p.saml_cert_pem,p.groups_claim,
    p.jit,p.enabled,req.user.id);
   await event(req,"Admin",
    `SSO provider ${p.slug} (${p.kind}) saved, enabled=${p.enabled}`);
   return reply({provider_id:Number(row.id)},201);}
  if(action==="import-metadata"){admin();
   const parsed=parseSamlMetadata(req.body?.metadata||"");
   return reply({metadata:parsed});}
  if(action==="discover"){admin();
   const issuer=httpsUrl(req.body?.issuer,"OIDC issuer");
   return reply({discovery:await fetchDiscovery(issuer)});}
  if(action==="save-mapping"){admin();
   const m=validateMapping(req.body||{});
   const provider=await one(`select id from sso_providers
     where team=$1 and id=$2`,team,Number(req.body?.provider_id)||0)
    .catch(()=>null);
   check(provider,"Provider not found",404);
   await rows(`insert into sso_group_mappings(provider_id,group_name,
     role) values($1,$2,$3) on conflict(provider_id,group_name)
     do update set role=$3`,provider.id,m.group_name,m.role);
   await event(req,"Admin",
    `SSO group ${m.group_name} mapped to ${m.role}`);
   return reply({},201);}
  if(action==="delete-mapping"){admin();
   await rows(`delete from sso_group_mappings where id=$1 and
     provider_id in (select id from sso_providers where team=$2)`,
    Number(req.body?.mapping_id)||0,team);
   return reply();}
  if(action==="create-scim-token"){admin();
   const token="virgo_scim_"+b64url(randomBytes(32));
   const providerId=Number(req.body?.provider_id)||null;
   if(providerId)check(await one(`select id from sso_providers
     where team=$1 and id=$2`,team,providerId).catch(()=>null),
    "Provider not found",404);
   const row=await one(`insert into scim_tokens(team,provider_id,name,
     token_hash,created_by) values($1,$2,$3,$4,$5) returning id`,
    team,providerId,str(req.body?.name,120)||"IdP SCIM",sha(token),
    req.user.id);
   await event(req,"Admin","SCIM token created (shown once)");
   return reply({scim_token:token,token_id:Number(row.id)},201);}
  if(action==="revoke-scim-token"){admin();
   await rows(`update scim_tokens set revoked_at=now()
     where team=$1 and id=$2`,team,Number(req.body?.token_id)||0);
   await event(req,"Admin","SCIM token revoked");
   return reply();}
  if(action==="save-policy"){admin();
   const email=str(req.body?.break_glass_email,254).toLowerCase();
   const requireSso=req.body?.require_sso===true;
   if(email){
    const local=await one(`select id from people where team=$1
      and email=$2 and role='admin' and hash is not null`,team,email)
     .catch(()=>null);
    check(local,"Break-glass must be an existing local password admin",
     400);}
   check(!requireSso||email,
    "Set a break-glass admin before requiring SSO",400);
   await rows(`insert into sso_policy(team,break_glass_email,
     require_sso,updated_by) values($1,$2,$3,$4)
     on conflict(team) do update set break_glass_email=$2,
     require_sso=$3,updated_by=$4,updated_at=now()`,
    team,email,requireSso,req.user.id);
   await event(req,"Admin",
    `SSO policy saved (require_sso=${requireSso}, break-glass set)`);
   return reply();}
  bad("Unknown action");});}
