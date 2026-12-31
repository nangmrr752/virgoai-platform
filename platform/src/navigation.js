// Workflow-first information architecture. Features stay in their existing
// page components; this registry only decides where each feature lives, which
// module permission reveals it, and its canonical deep link.
export const WORKFLOWS = [
  ["Overview", "Health, my work and the daily picture"],
  ["Connect", "Devices, network, servers and application tools"],
  ["Observe", "Health, monitoring, SLOs and synthetic checks"],
  ["Respond", "Incidents, tickets and approvals"],
  ["Deliver", "Builds, changes, GitOps and resilience"],
  ["Govern", "Risk, cost, compliance and supply chain"],
  ["Security", "ARTEX-style pentest, evidence and findings"],
  ["AI Workspace", "Chat, code, agents, bots and knowledge"],
  ["Admin", "People, models, access and integrations"],
];

const ops = (workflow, tab, label, keywords = "") => ({
  id: `ops-${tab}`,
  workflow,
  page: "Operations",
  tab,
  label,
  module: "Operations",
  keywords,
});
const admin = (tab, workflow = "Admin", id = null, label = tab, keywords = "") => ({
  id: id || `admin-${slug(tab)}`,
  workflow,
  page: "Admin",
  tab,
  label,
  module: "Admin",
  keywords,
});
const page = (workflow, name, label = name, keywords = "") => ({
  id: slug(name),
  workflow,
  page: name,
  tab: null,
  label,
  module: name === "Overview" ? null : name,
  keywords,
});
export function slug(value) {
  return String(value).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export const FEATURES = [
  page("Overview", "Overview", "Overview", "home health my work daily"),
  ops("Connect", "connectors", "Connectors", "device network security server devops application snmp ssh syslog rest webhook catalog"),
  ops("Connect", "lan-relay", "LAN relay", "lan relay agent branch office outbound enrollment heartbeat job queue snmp https dns target cidr allowlist kill switch connector"),
  ops("Connect", "computer", "Computer agents", "noca computer use desktop browser terminal target observation exact call approval evidence ai workspace"),
  ops("Connect", "vendor-validation", "Vendor validation", "live vendor validation slack jira servicenow splunk cloud network security credential ref proof expiry revalidation evidence connector health auto-revalidation schedule alerts trend live connector onboarding wizard guided setup credential ref probe proof"),
  ops("Connect", "live-proof", "Live-proof center", "live proof center fixture simulated live verified reachable attested unvalidated evidence freshness gap vendor connector relay computer provenance uptime backup drill"),
  ops("Connect", "plugins", "Plugin SDK", "plugin sdk marketplace signed manifest publisher permissions sandbox connector runbook widget install approve update revoke declarative external"),
  admin("Infrastructure", "Connect", "connect-infrastructure", "Infrastructure", "connections kubernetes prometheus grafana jenkins gitlab elasticsearch loki"),
  admin("Marketplace", "Connect", "connect-marketplace", "Marketplace", "integrations catalog install"),
  admin("MCP tools", "Connect", "connect-mcp", "MCP tools", "model context protocol tools gateway"),
  admin("Connectors", "Connect", "connect-knowledge-sources", "Sources", "knowledge telemetry security tool connectors sources"),

  ops("Observe", "health", "Health", "kubernetes workloads clusters server"),
  ops("Observe", "ai", "AI services", "models agents workflows cost failures"),
  ops("Observe", "monitoring", "Monitoring", "alertmanager slo on-call notifications slack jira status page"),
  ops("Observe", "uptime", "Uptime", "synthetic http tcp dns checks"),
  ops("Observe", "journeys", "Journeys", "browser synthetic multi-step assertions"),
  ops("Observe", "brief", "Daily brief", "ai operations daily weekly summary health report connectors security spend schedule unread"),
  ops("Observe", "search", "Log search", "elasticsearch opensearch loki splunk"),
  ops("Observe", "logs", "Log analysis", "pod build logs ai review"),
  ops("Observe", "capacity", "Capacity", "forecast exhaustion hpa vpa headroom"),
  ops("Observe", "database", "Database", "postgres slow query health index"),
  ops("Observe", "noise", "Alert noise", "flapping dedupe grouping inhibition silence alertmanager noise reducer"),
  ops("Observe", "anomaly", "Log anomaly", "log anomaly attack correlation exploit brute force sqli xss rce exfiltration c2 mitre scheduled scan application network security"),

  { id: "incidents", workflow: "Respond", page: "Security", tab: "incidents", label: "Incidents", module: "Security", keywords: "commander root cause remediation postmortem on-call queue" },
  page("Respond", "Service Desk", "Service Desk", "tickets support requests"),
  page("Respond", "Approvals", "Approvals", "review decisions waiting"),
  ops("Respond", "mobile", "Mobile approvals", "mobile pwa install push notifications vapid passkey webauthn biometric step up approval inbox incidents remediation pentest computer retention phone"),

  ops("Deliver", "ci", "Builds", "jenkins pipelines"),
  ops("Deliver", "gitlab", "GitLab", "pipelines merge requests ci"),
  ops("Deliver", "changes", "Changes", "deploy risk calendar freeze"),
  ops("Deliver", "iac", "IaC", "terraform ansible drift plan"),
  ops("Deliver", "flags", "Flags", "feature flags kill switch rollout"),
  ops("Deliver", "gitops", "GitOps", "argocd flux drift rollback"),
  ops("Deliver", "dr", "DR", "backup disaster recovery drills rpo rto"),
  ops("Deliver", "chaos", "Chaos", "game days resilience experiments"),

  ops("Govern", "cost", "Cost", "cloud spend waste budgets"),
  ops("Govern", "vendors", "Vendors", "contracts sla credits renewal"),
  ops("Govern", "compliance", "Compliance", "soc2 iso evidence controls"),
  ops("Govern", "secrets", "Secrets", "rotation credentials expiry"),
  ops("Govern", "shield", "Shield", "api rate limit abuse blocklist"),
  ops("Govern", "sbom", "SBOM", "dependencies vulnerabilities licenses"),
  ops("Govern", "assets", "Assets", "cloud inventory exposure owner"),
  ops("Govern", "intel", "Intel", "threat cve kev epss patch"),
  ops("Govern", "certs", "Certs", "certificate domain expiry tls"),
  ops("Govern", "retention", "Retention & legal hold", "retention legal hold purge deletion dry run evidence gdpr data class keep days schedule approval custodian matter"),
  ops("Govern", "msp", "MSP console", "msp multi tenant client workspace delegated access sla report health incidents findings slo connectors"),

  { id: "attack-correlation", workflow: "Security", page: "Operations", tab: "anomaly", label: "Attack correlation", module: "Operations", keywords: "log anomaly exploit attacker correlation mitre scheduled scan" },
  { id: "ai-defense", workflow: "Security", page: "Operations", tab: "ai-defense", label: "AI defense", module: "Operations", keywords: "ai agent attacker detection prompt injection tool probing mcp api enumeration credential testing owasp llm mitre scheduled scan" },
  { id: "prompt-firewall", workflow: "Security", page: "Operations", tab: "prompt-firewall", label: "Prompt firewall", module: "Operations", keywords: "prompt injection tool abuse firewall rag poisoning memory poisoning secret extraction exfiltration exact call approval owasp llm guardrail" },
  { id: "agent-identity", workflow: "Security", page: "Operations", tab: "agent-identity", label: "Agent identity", module: "Operations", keywords: "agent identity least privilege token rotate revoke kill switch budget tool data scope owner expiry risk approval owasp llm" },
  { id: "ai-honeypot", workflow: "Security", page: "Operations", tab: "ai-honeypot", label: "AI honeypot", module: "Operations", keywords: "ai honeypot deception decoy canary token fake api admin tool credential marker attacker tactic timeline owasp llm" },
  { id: "ai-response", workflow: "Security", page: "Operations", tab: "ai-response", label: "AI response", module: "Operations", keywords: "autonomous response playbook ai attacker honeypot firewall log anomaly red team block rate limit challenge isolate revoke waf rollback approval" },
  { id: "mcp-gateway", workflow: "Security", page: "Operations", tab: "mcp-gateway", label: "MCP gateway", module: "Operations", keywords: "mcp model context protocol tool security gateway server registry schema allowlist agent identity approval rate budget output redaction sdk" },
  { id: "output-guard", workflow: "Security", page: "Operations", tab: "output-guard", label: "Output guard", module: "Operations", keywords: "ai output data leak guard dlp secret pii payment health source code internal docs canary system prompt classification destination redact block approval sdk" },
  { id: "provenance", workflow: "Security", page: "Operations", tab: "provenance", label: "Provenance", module: "Operations", keywords: "signed executor provenance ed25519 manifest image digest sbom signer registry revocation expiry transparency log supply chain pentest computer ssh winrm relay" },
  { id: "ai-red-team", workflow: "Security", page: "Operations", tab: "ai-red-team", label: "AI red team", module: "Operations", keywords: "ai red team continuous campaign prompt injection tool abuse memory rag poisoning privilege escalation exfiltration findings sla retest owasp llm" },
  { id: "pentest", workflow: "Security", page: "Security", tab: "pentest", label: "Pentest · ARTEX", module: "Security", keywords: "artex engagements scope planner evidence tools proxy recurring attack chain findings sla" },

  page("AI Workspace", "Chat", "Chat", "ask documents voice tools"),
  page("AI Workspace", "Coder", "Coder", "code repository review tests"),
  page("AI Workspace", "Agents", "Agents", "specialist scoped tools memory"),
  page("AI Workspace", "Bots", "Bots", "published assistants"),
  page("AI Workspace", "Studio", "Studio", "workflows automations prompts"),
  page("AI Workspace", "Knowledge", "Knowledge", "documents shared search"),

  admin("People", "Admin", null, "People", "users members teams"),
  admin("Roles & groups", "Admin", null, "Roles & groups", "permissions access rbac"),
  admin("Usage", "Admin", null, "Usage", "cost tokens reports"),
  admin("Audit", "Admin", null, "Audit", "history log export"),
  admin("Models", "Admin", null, "Models", "routing allowlist discovery"),
  admin("Governance", "Admin", null, "Governance", "policies approvals spending"),
  admin("AI secrets", "Admin", null, "AI secrets", "encrypted keys"),
  admin("Providers", "Admin", null, "Providers", "ollama vllm openai routes"),
  admin("Routing", "Admin", null, "Routing", "model pools failover workload"),
  admin("Sessions", "Admin", null, "Sessions", "devices sign-in revoke"),
  admin("Sign-in", "Admin", null, "Sign-in", "oidc sso entra ldap"),
  admin("Two-step", "Admin", null, "Two-step", "mfa totp authenticator"),
  admin("Notifications", "Admin", null, "Notifications", "webhook teams telegram email"),
  admin("Source control", "Admin", null, "Source control", "repositories git"),
  admin("Marketplace", "Admin", "admin-marketplace", "Marketplace", "integrations catalog"),
  admin("Infrastructure", "Admin", "admin-infrastructure", "Infrastructure", "connections clusters"),
  admin("Connectors", "Admin", "admin-connectors", "Connectors", "knowledge telemetry sources"),
  admin("MCP tools", "Admin", "admin-mcp-tools", "MCP tools", "gateway tools"),
  ops("Admin", "airgap", "Air-gap bundle", "air gap offline bundle signed manifest image digest checksum compose helm model placeholder update import export readiness disconnected"),
  ops("Admin", "ha", "HA workers", "ha high availability scale out workers replicas leader election lease fencing job queue retries dead letter heartbeat autoscaling hpa drain"),
  ops("Admin", "backup", "Backup & DR", "backup restore disaster recovery dr encrypted export import s3 pitr wal rpo rto schedule dry run isolated verify passphrase"),
  ops("Admin", "sso", "Enterprise SSO", "enterprise sso oidc saml scim entra okta google workspace identity provider provisioning deprovision group role mapping break glass jit pkce jwks"),
  ops("Admin", "demo", "Demo data", "demo data studio seed reset synthetic scenario sample cleanup tour explore onboarding"),
  ops("Admin", "release", "Release", "release automation version bump changelog notes qa checklist screenshot poster prompt tag dry run validation rollback publish gate"),
  ops("Admin", "load-test", "Load test", "load test harness performance capacity rps latency p95 thresholds bounded local benchmark report"),
  ops("Admin", "upgrade", "Upgrade assistant", "upgrade assistant breaking changes settings check version migrate platform admin secrets webhook executor transport backup drill readiness"),
];

export const featureById = (id) => FEATURES.find((f) => f.id === id) || null;
// Keep previous URLs and saved shortcuts valid, with one menu entry per screen.
const aliases = new Map([
  ["admin-infrastructure", "connect-infrastructure"],
  ["admin-marketplace", "connect-marketplace"],
  ["admin-mcp-tools", "connect-mcp"],
  ["admin-connectors", "connect-knowledge-sources"],
  ["attack-correlation", "ops-anomaly"],
]);
export const primaryFeature = (item) =>
  aliases.has(item?.id) ? featureById(aliases.get(item.id)) : item;
export const visibleFeatures = (modules = []) =>
  FEATURES.filter((f) => !aliases.has(f.id) && (!f.module || modules.includes(f.module)));
export const workflowFeatures = (workflow, modules = []) =>
  visibleFeatures(modules).filter((f) => f.workflow === workflow);
export const defaultFeature = (workflow, modules = []) =>
  workflowFeatures(workflow, modules)[0] || null;

export function featureHash(feature) {
  if (!feature || feature.id === "overview") return "#Overview";
  const workflow = feature.workflow === "AI Workspace" ? "AI" : feature.workflow;
  const part = feature.id === "connect-knowledge-sources"
    ? "sources"
    : feature.page === "Operations" || feature.page === "Security"
    ? feature.tab
    : feature.page === "Admin"
      ? slug(feature.tab)
      : slug(feature.label.replace(" · ARTEX", ""));
  return `#${encodeURIComponent(workflow)}/${encodeURIComponent(part)}`;
}

const legacyPageFeature = {
  Overview: "overview",
  Operations: "ops-health",
  "Service Desk": "service-desk",
  Security: "incidents",
  Approvals: "approvals",
  Chat: "chat",
  Coder: "coder",
  Agents: "agents",
  Bots: "bots",
  Studio: "studio",
  Knowledge: "knowledge",
  Admin: "admin-people",
};
export const featureForPage = (name) => featureById(legacyPageFeature[name]);

// Notification links use the original numeric ticket URL. The queue uses
// the workflow URL so it stays consistent with sidebar and palette links.
export function deskRoute(hash) {
  if (resolveHash(hash)?.id !== "service-desk") return null;
  const match = /^#Service(?:%20| )Desk\/([1-9]\d{0,9})$/.exec(hash);
  return { ticket: match && Number(match[1]) <= 2147483647 ? Number(match[1]) : null };
}

export function deskHash(id) {
  return id ? "#Service%20Desk/" + id : featureHash(featureById("service-desk"));
}

export function resolveHash(hash = "") {
  let raw;
  try { raw = decodeURIComponent(String(hash).replace(/^#/, "")); }
  catch { return featureById("overview"); }
  if (!raw) return featureById("overview");
  const [head, tail] = raw.split("/");
  // Service Desk ticket links keep their numeric id for that page to consume.
  if (head === "Service Desk") return featureById("service-desk");
  if (!tail) return featureForPage(head) || featureById("overview");
  const workflow = head === "AI" ? "AI Workspace" : head;
  if (head === "Operations") return FEATURES.find((f) => f.page === "Operations" && f.tab === tail) || featureById("ops-health");
  if (head === "Admin") return FEATURES.find((f) => f.workflow === "Admin" && slug(f.tab) === tail) || featureById("admin-people");
  if (head === "Security") return featureById(tail === "pentest" ? "pentest" : tail === "ai-defense" ? "ai-defense" : tail === "prompt-firewall" ? "prompt-firewall" : tail === "agent-identity" ? "agent-identity" : tail === "ai-honeypot" ? "ai-honeypot" : tail === "ai-red-team" ? "ai-red-team" : tail === "ai-response" ? "ai-response" : tail === "mcp-gateway" ? "mcp-gateway" : tail === "output-guard" ? "output-guard" : tail === "provenance" ? "provenance" : tail === "anomaly" || tail === "attack-correlation" ? "attack-correlation" : "incidents");
  return FEATURES.find((f) =>
    f.workflow === workflow &&
    (f.tab === tail || slug(f.tab || "") === tail || slug(f.label.replace(" · ARTEX", "")) === tail || f.id === tail)
  ) || defaultFeature(workflow, FEATURES.map((f) => f.module).filter(Boolean)) || featureById("overview");
}

export function featureForTab(pageName, tab, workflow = null) {
  return FEATURES.find((f) =>
    f.page === pageName && f.tab === tab && (!workflow || f.workflow === workflow)
  ) || FEATURES.find((f) => f.page === pageName && f.tab === tab) || null;
}

export function cleanNavIds(ids, modules = []) {
  const visible = new Set(visibleFeatures(modules).map((f) => f.id));
  return [...new Set(Array.isArray(ids) ? ids.map((id) => aliases.get(id) || id).filter((id) => visible.has(id)) : [])].slice(0, 8);
}
