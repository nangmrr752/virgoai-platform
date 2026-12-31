// Live-proof center (Connect -> Live-proof center). Read-only rollup of
// proof records Virgo already holds — vendor validation, connector
// instances, LAN relay, computer agents, executor provenance, uptime
// checks and backup restore drills — classified honestly so fixture,
// simulated, attested and live evidence are never blurred together.
// This page probes nothing, sends no credential and exposes no endpoint
// or credential ref; it only reads existing rows for the caller's team.
import { proofState } from "./vendor-validation.mjs";

export const PROOF_CLASSES = ["live_verified", "live_reachable",
 "attested", "simulated", "unvalidated", "attention"];
const CLASS_LABEL = {
 live_verified: "Live-verified", live_reachable: "Live-reachable",
 attested: "Attested (manifest)", simulated: "Simulated / fixture",
 unvalidated: "Unvalidated", attention: "Needs attention"};

export function freshness(at, now = new Date()) {
 if (!at) return "none";
 const ms = now - new Date(at);
 if (!Number.isFinite(ms) || ms < 0) return "fresh";
 const days = ms / 86400000;
 return days <= 7 ? "fresh" : days <= 30 ? "aging" : "stale";
}

const item = (source, name, cls, detail, at, href, next) => ({
 source, name: String(name || "Unnamed"), class: cls,
 class_label: CLASS_LABEL[cls], detail, evidence_at: at || null,
 freshness: freshness(at), href, next_action: next});

export function classifyVendor(t, now = new Date()) {
 const state = proofState(t, now);
 const pending = t.approval_status === "pending";
 const base = `${t.vendor_key} · ${t.category}`;
 if (state === "live-verified")
  return item("Vendor validation", t.name, "live_verified",
   `${base} — endpoint answered 2xx with the expected shape`,
   t.last_checked_at, "#Connect/vendor-validation",
   "Revalidate before proof expires");
 if (state === "live-reachable")
  return item("Vendor validation", t.name, "live_reachable",
   `${base} — endpoint answered, shape not confirmed`,
   t.last_checked_at, "#Connect/vendor-validation",
   "Check the probe shape / scope, then revalidate");
 if (state === "simulated")
  return item("Vendor validation", t.name, "simulated",
   `${base} — simulated proof, no endpoint contacted`,
   t.last_checked_at, "#Connect/vendor-validation",
   "Add a credential ref and run the live probe");
 if (state === "unvalidated")
  return item("Vendor validation", t.name, "unvalidated",
   pending ? `${base} — endpoint approval pending, credential not sent`
    : `${base} — never probed`,
   t.last_checked_at, "#Connect/vendor-validation",
   pending ? "A different administrator approves the endpoint"
    : "Run the live probe");
 return item("Vendor validation", t.name, "attention",
  `${base} — proof ${state}`, t.last_checked_at,
  "#Connect/vendor-validation",
  state === "expired" ? "Revalidate now" : "Fix credential/endpoint, then revalidate");
}

export function classifyConnector(x) {
 const d = x.detail || {};
 const base = `${x.catalog_key} · ${x.category}`;
 if (d.proof === "stub" || d.status === "sample" || x.status === "sample")
  return item("Connectors", x.name, "simulated",
   `${base} — stub/sample sync, not a live tool`, x.last_sync_at,
   "#Connect/connectors", "Configure a real endpoint and sync");
 if (x.last_status === "error")
  return item("Connectors", x.name, "attention",
   `${base} — last sync failed`, x.last_sync_at,
   "#Connect/connectors", "Fix the connection, then sync again");
 if (x.last_status === "ok" && x.last_sync_at)
  return item("Connectors", x.name, "live_reachable",
   `${base} — sync answered (${d.maturity || "adapter"} maturity; ` +
   "reachability only, not full coverage)", x.last_sync_at,
   "#Connect/connectors", "Keep syncing; vendor-validate for verified proof");
 return item("Connectors", x.name, "unvalidated",
  `${base} — never synced`, null, "#Connect/connectors",
  "Run the first sync");
}

export function classifyRelay(r, job) {
 const proof = job?.detail?.proof;
 if (r.agent_version === "simulated-1.0" || proof === "simulated")
  return item("LAN relay", r.name, "simulated",
   "Simulated relay job — no real device read",
   job?.completed_at || r.last_heartbeat_at, "#Connect/lan-relay",
   "Enroll the real relay agent on site");
 if (r.killed || r.status !== "active")
  return item("LAN relay", r.name, "attention",
   `Relay ${r.killed ? "killed" : r.status}`, r.last_heartbeat_at,
   "#Connect/lan-relay", "Reactivate or archive the relay");
 if (proof === "live-read" && job?.status === "completed")
  return item("LAN relay", r.name, "live_verified",
   `Real relay read (${job.profile}) returned device data`,
   job.completed_at, "#Connect/lan-relay",
   "Re-run reads on schedule to keep proof fresh");
 if (r.last_heartbeat_at)
  return item("LAN relay", r.name, "live_reachable",
   "Relay agent heartbeat received; no completed live read yet",
   r.last_heartbeat_at, "#Connect/lan-relay",
   "Queue a fixed read profile against an allowlisted target");
 return item("LAN relay", r.name, "unvalidated",
  "Enrolled, agent never checked in", null, "#Connect/lan-relay",
  "Start the relay agent with its enrollment token");
}

export function classifyComputer(t, call) {
 const proof = call?.result?.proof;
 if (proof === "simulated" || call?.result?.stub ||
     t.executor_kind === "stub" && !proof)
  return item("Computer agents", t.name, "simulated",
   "Stub executor — no real desktop/browser/terminal controlled",
   call?.executed_at || call?.updated_at, "#Connect/computer",
   "Configure the bundled or an external executor");
 if (["live-browser", "live-desktop", "live-terminal", "live-read"]
     .includes(proof))
  return item("Computer agents", t.name, "live_verified",
   `Executor reported ${proof} proof for an approved call`,
   call.executed_at || call.updated_at, "#Connect/computer",
   "Keep approvals exact-call and evidence-gated");
 if (proof === "external-executor")
  return item("Computer agents", t.name, "live_reachable",
   "External executor answered; surface proof not distinguished",
   call.executed_at || call.updated_at, "#Connect/computer",
   "Prefer bundled executor proof labels where possible");
 return item("Computer agents", t.name, "unvalidated",
  "No executed call recorded yet", null, "#Connect/computer",
  "Run an approved read-only call");
}

export function classifyProvenance(m, now = new Date()) {
 if (m.status !== "active" || new Date(m.expires_at) <= now)
  return item("Executor provenance", `${m.name} ${m.version}`,
   "attention", `${m.executor_kind} manifest ${m.status}` +
   (new Date(m.expires_at) <= now ? " / expired" : ""),
   m.issued_at, "#Security/provenance",
   "Register a fresh signed manifest");
 return item("Executor provenance", `${m.name} ${m.version}`,
  "attested",
  `${m.executor_kind} signed manifest verified — proves the ` +
  "registered manifest, not the running image bits",
  m.issued_at, "#Security/provenance",
  "Pin the deployed digest to this manifest");
}

export function classifyUptime(m, check) {
 if (!check)
  return item("Uptime", m.name, "unvalidated", "No check recorded yet",
   null, "#Observe/uptime", "Run the first check");
 if (check.source === "manual")
  return item("Uptime", m.name, "simulated",
   "Operator-entered result, not a live probe", check.checked_at,
   "#Observe/uptime", "Enable scheduled live checks");
 if (check.status === "down")
  return item("Uptime", m.name, "attention",
   "Latest live check is down", check.checked_at, "#Observe/uptime",
   "Investigate the endpoint");
 return item("Uptime", m.name, "live_reachable",
  "Live check answered from the Virgo server (region is a label)",
  check.checked_at, "#Observe/uptime", "Keep the schedule running");
}

export function classifyRestore(run) {
 if (!run) return null;
 if (run.artifact_source === "sample")
  return item("Backup & DR", "Restore drill (sample artifact)",
   "simulated", "Sample artifact drill — not a real backup restore",
   run.created_at, "#Admin/backup",
   "Drill a real encrypted backup artifact");
 if (run.status === "passed")
  return item("Backup & DR", "Restore drill", "live_verified",
   "Isolated restore dry-run passed with measured RPO/RTO",
   run.created_at, "#Admin/backup",
   "Repeat drills on schedule; production is never overwritten");
 return item("Backup & DR", "Restore drill", "attention",
  "Latest restore drill failed", run.created_at, "#Admin/backup",
  "Fix the artifact/target, then drill again");
}

export function summarizeProof(items) {
 const counts = Object.fromEntries(PROOF_CLASSES.map(c => [c, 0]));
 for (const i of items) counts[i.class] = (counts[i.class] || 0) + 1;
 const live = counts.live_verified + counts.live_reachable;
 const staleLive = items.filter(i =>
  ["live_verified", "live_reachable"].includes(i.class) &&
  i.freshness === "stale").length;
 return { total: items.length, ...counts, live,
  live_pct: items.length ? Math.round(live / items.length * 100) : 0,
  stale_live: staleLive,
  gaps: counts.simulated + counts.unvalidated + counts.attention};
}

const RANK = { attention: 0, unvalidated: 1, simulated: 2,
 attested: 3, live_reachable: 4, live_verified: 5};
export function sortProof(items) {
 return [...items].sort((a, b) =>
  RANK[a.class] - RANK[b.class] ||
  String(a.evidence_at || "").localeCompare(String(b.evidence_at || "")) ||
  a.name.localeCompare(b.name));
}

export function proofReportMarkdown(state) {
 const s = state.summary;
 const lines = ["# Live-proof center", "",
  `Generated ${state.generated_at} for workspace ${state.team}. ` +
  "Read-only rollup of existing proof records; nothing was probed.",
  "",
  `- Total tracked: ${s.total}`,
  `- Live-verified: ${s.live_verified} · Live-reachable: ${s.live_reachable} ` +
  `(${s.live_pct}% live)`,
  `- Attested (signed manifest, not running bits): ${s.attested}`,
  `- Simulated / fixture: ${s.simulated} · Unvalidated: ${s.unvalidated} · ` +
  `Needs attention: ${s.attention}`,
  `- Live but stale (>30 days): ${s.stale_live}`, "",
  "| Source | Item | Class | Freshness | Evidence | Next action |",
  "|---|---|---|---|---|---|"];
 for (const i of state.items)
  lines.push(`| ${i.source} | ${i.name.replaceAll("|", "\\|")} | ` +
   `${i.class_label} | ${i.freshness} | ${i.evidence_at || "—"} | ` +
   `${i.next_action} |`);
 lines.push("", "Honest limits: live-verified proves the fixed read or " +
  "drill named in the detail at that moment only — not full connector " +
  "coverage, write access, or a live vendor tenant beyond that probe. " +
  "Simulated/fixture evidence never counts as live proof.");
 return lines.join("\n");
}

export async function liveProofState({ rows }, user, now = new Date()) {
 const team = user.team;
 const q = (sql) => rows(sql, team).catch(() => []);
 const [vendors, connectors, relays, relayJobs, computers, calls,
  manifests, monitors, checks, restores] = await Promise.all([
  q(`select * from vendor_validation_targets where team=$1
     order by id desc limit 200`),
  q(`select * from connector_instances where team=$1
     and status<>'archived' order by id desc limit 200`),
  q(`select * from lan_relays where team=$1 and status<>'archived'
     order by id desc limit 100`),
  q(`select distinct on (relay_id) * from lan_relay_jobs
     where team=$1 order by relay_id, id desc`),
  q(`select * from computer_targets where team=$1
     order by id desc limit 100`),
  q(`select distinct on (t.target_id) t.target_id, c.result,
       c.executed_at, c.updated_at
     from computer_calls c join computer_tasks t on t.id=c.task_id
     where c.team=$1 and c.result is not null
     order by t.target_id, c.id desc`),
  q(`select * from provenance_manifests where team=$1
     order by id desc limit 100`),
  q(`select * from uptime_monitors where team=$1
     and status<>'archived' order by id desc limit 100`),
  q(`select distinct on (monitor_id) * from uptime_checks
     where team=$1 order by monitor_id, checked_at desc`),
  q(`select r.*, a.source as artifact_source
     from backup_restore_runs r
     left join backup_artifacts a on a.id=r.artifact_id
     where r.team=$1 order by r.id desc limit 1`)]);
 const jobByRelay = new Map(relayJobs.map(j => [String(j.relay_id), j]));
 const callByTarget = new Map(calls.map(c => [String(c.target_id), c]));
 const checkByMonitor = new Map(checks.map(c => [String(c.monitor_id), c]));
 const items = sortProof([
  ...vendors.map(t => classifyVendor(t, now)),
  ...connectors.map(classifyConnector),
  ...relays.map(r => classifyRelay(r, jobByRelay.get(String(r.id)))),
  ...computers.map(t => classifyComputer(t, callByTarget.get(String(t.id)))),
  ...manifests.map(m => classifyProvenance(m, now)),
  ...monitors.map(m => classifyUptime(m, checkByMonitor.get(String(m.id)))),
  ...(restores.map(classifyRestore).filter(Boolean))]);
 const state = { team, generated_at: now.toISOString(), items,
  summary: summarizeProof(items),
  sources: ["Vendor validation", "Connectors", "LAN relay",
   "Computer agents", "Executor provenance", "Uptime", "Backup & DR"]};
 state.report = proofReportMarkdown(state);
 return state;
}

export function installLiveProof(app, { rows, allow }) {
 app.get("/api/operations/live-proof", allow("Operations"),
  async (req, res) => {
   res.json(await liveProofState({ rows }, req.user));
  });
}
