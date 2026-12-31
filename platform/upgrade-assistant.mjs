// Upgrade assistant (Admin -> Upgrade assistant). Read-only pre-upgrade
// check: compares the deployment Virgo can see — process environment
// presence (never values), workspace rows and executor URLs — against
// the breaking changes recorded for each release, so an operator sees
// what will stop working before upgrading, not after. It changes
// nothing, probes nothing and sends no credential. Executor-side and
// sender-side settings Virgo cannot see are reported as manual checks,
// never as passes.
import { parseTrustProxy, sessionIdleMinutes,
 validateStartupSecrets } from "./access.mjs";
import { parseVersion } from "./release-automation.mjs";

export const UPGRADE_VERSIONS = ["0.9.0-alpha", "0.10.0-alpha",
 "0.11.0-alpha", "0.12.0-alpha", "0.13.0-alpha", "unreleased"];
export const CHECK_STATUSES = ["pass", "warn", "block", "manual"];
const STATUS_LABEL = { pass: "Ready", warn: "Warning",
 block: "Blocked", manual: "Manual check" };

function bad(m) { throw Object.assign(Error(m),
 { status: 400, public: true }); }

// Compare dotted versions; "unreleased" sorts after every release and
// a prerelease sorts before the same stable version.
export function compareVersions(a, b) {
 if (a === b) return 0;
 if (a === "unreleased") return 1;
 if (b === "unreleased") return -1;
 const x = parseVersion(a), y = parseVersion(b);
 if (!x || !y) bad("version must look like 0.12.0-alpha or unreleased");
 for (const k of ["major", "minor", "patch"])
  if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1;
 if (!x.pre && y.pre) return 1;
 if (x.pre && !y.pre) return -1;
 return x.pre < y.pre ? -1 : x.pre > y.pre ? 1 : 0;
}
export function normalizeUpgradeRange(input = {}) {
 const from = String(input.from || "0.12.0-alpha").trim()
  .replace(/^v/, "");
 const to = String(input.to || "0.13.0-alpha").trim().replace(/^v/, "");
 for (const v of [from, to])
  if (!UPGRADE_VERSIONS.includes(v))
   bad(`version must be one of ${UPGRADE_VERSIONS.join(", ")}`);
 if (compareVersions(from, to) >= 0)
  bad("target version must be newer than the current version");
 return { from, to };
}

const check = (key, since, title, status, detail, action, href) =>
 ({ key, since, title, status, status_label: STATUS_LABEL[status],
    detail, action, href: href || "#Admin/upgrade" });
const present = (env, name) => Boolean(String(env?.[name] || "").trim());
function urlOf(raw) {
 try { return new URL(String(raw || "")); } catch { return null; }
}
const isLoopback = (host) => ["localhost", "127.0.0.1", "::1", "[::1]"]
 .includes(String(host || "").toLowerCase());
const isPrivateHost = (host) => {
 const h = String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
 if (isLoopback(h) || h.endsWith(".local") || h.endsWith(".internal") ||
     !h.includes(".")) return true;
 const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
 if (!m) return false;
 const [a, b] = [+m[1], +m[2]];
 return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) ||
  (a === 192 && b === 168) || (a === 169 && b === 254) || a === 0;
};

const EXECUTORS = [
 ["CODER_EXECUTOR_URL", "CODER_EXECUTOR_ALLOW_INSECURE_HTTP", "Coder"],
 ["COMPUTER_EXECUTOR_URL", "COMPUTER_EXECUTOR_ALLOW_INSECURE_HTTP",
  "Computer"],
 ["PENTEST_TOOL_EXECUTOR_URL", "PENTEST_TOOL_EXECUTOR_ALLOW_INSECURE_HTTP",
  "Pentest tool"],
 ["SSH_WINRM_EXECUTOR_URL", "SSH_WINRM_EXECUTOR_ALLOW_INSECURE_HTTP",
  "SSH/WinRM"]];

// Each entry: the release that introduced the break, and an evaluator
// over {env, facts}. facts are counts only (see upgradeFacts); a null
// fact means the table could not be read, which is a manual check.
export const UPGRADE_CHECKS = [
 { key: "secret-refs", since: "0.10.0-alpha",
   title: "Secret references use the dedicated prefixes",
   run({ facts }) {
    const badRefs = facts.bad_secret_refs;
    if (badRefs === null) return ["manual",
     "Vendor, SSO and backup secret references could not be read.",
     "Check refs use VENDOR_CREDENTIAL_*, env:SSO_CLIENT_SECRET_* and env:BACKUP_*."];
    return badRefs ? ["block",
     `${badRefs} stored secret reference(s) do not use the dedicated prefix and will be refused.`,
     "Rename the env vars and update the stored references before upgrading.",
     "#Connect/vendor-validation"]
     : ["pass", "All stored secret references use the dedicated prefixes.",
        "No action.", "#Connect/vendor-validation"]; } },
 { key: "sso-slugs", since: "0.10.0-alpha",
   title: "SSO provider slugs are globally unique",
   run({ facts }) {
    if (facts.duplicate_sso_slugs === null) return ["manual",
     "SSO providers could not be read.",
     "Check no two workspaces share an SSO slug.", "#Admin/sso"];
    return facts.duplicate_sso_slugs ? ["block",
     `${facts.duplicate_sso_slugs} SSO slug(s) are used by more than one workspace.`,
     "Rename duplicate slugs before upgrading.", "#Admin/sso"]
     : ["pass", "No duplicate SSO slugs.", "No action.", "#Admin/sso"]; } },
 { key: "platform-admin", since: "0.13.0-alpha",
   title: "A platform administrator exists",
   run({ facts }) {
    if (facts.platform_admins === null) return ["manual",
     "People could not be read.",
     "Confirm a global admin will hold the platform_admin flag.",
     "#Admin/people"];
    return facts.platform_admins ? ["pass",
     `${facts.platform_admins} platform administrator(s); workspace admins stay workspace-scoped.`,
     "Confirm the right people hold it in Admin → People.", "#Admin/people"]
     : ["block",
       "No platform administrator: global settings, runtime, models and workspace creation would have no owner (migration backfills the earliest admin).",
       "After upgrading, verify the backfilled admin in Admin → People.",
       "#Admin/people"]; } },
 { key: "vendor-approval", since: "0.13.0-alpha",
   title: "Vendor endpoints are host-bound or approved",
   run({ facts }) {
    if (facts.vendor_pending === null) return ["manual",
     "Vendor targets could not be read.",
     "Check unbound endpoints are approved by a different administrator.",
     "#Connect/vendor-validation"];
    return facts.vendor_pending ? ["warn",
     `${facts.vendor_pending} vendor target(s) are approval-pending; no credential is sent until a different administrator approves.`,
     "Approve the endpoints you trust, or leave them pending on purpose.",
     "#Connect/vendor-validation"]
     : ["pass", "No vendor target is waiting for endpoint approval.",
        "No action.", "#Connect/vendor-validation"]; } },
 { key: "outbound-private", since: "0.13.0-alpha",
   title: "Private/local outbound endpoints are opted in",
   run({ env }) {
    const model = urlOf(env.MODEL_URL);
    const opted = present(env, "OUTBOUND_ALLOW_PRIVATE_CIDRS");
    if (model && isPrivateHost(model.hostname) && !opted)
     return ["block",
      "MODEL_URL points at a private/local host but OUTBOUND_ALLOW_PRIVATE_CIDRS is not set; private endpoints are refused by the SSRF guard.",
      "Set OUTBOUND_ALLOW_PRIVATE_CIDRS to the private CIDR(s) you deliberately use, e.g. 127.0.0.0/8,::1/128,172.16.0.0/12."];
    return ["pass", opted
     ? "OUTBOUND_ALLOW_PRIVATE_CIDRS is set for deliberate local endpoints."
     : "No private model endpoint needs the opt-in.",
     "Keep the CIDR list as narrow as your local endpoints allow."]; } },
 { key: "http-webhooks", since: "0.13.0-alpha",
   title: "Public webhooks use HTTPS",
   run({ facts }) {
    if (facts.http_webhooks === null) return ["manual",
     "Brief delivery channels could not be read.",
     "Move public plain-http webhooks to HTTPS.",
     "#Observe/brief"];
    return facts.http_webhooks ? ["block",
     `${facts.http_webhooks} enabled brief webhook channel(s) use plain http to a public host and will be refused.`,
     "Move those destinations to HTTPS (private http needs the CIDR opt-in).",
     "#Observe/brief"]
     : ["pass", "No enabled brief webhook uses public plain http.",
        "No action.", "#Observe/brief"]; } },
 { key: "executor-transport", since: "0.13.0-alpha",
   title: "Executor URLs are HTTPS or loopback",
   run({ env }) {
    const risky = EXECUTORS.filter(([url, optIn]) => {
     const u = urlOf(env[url]);
     return u && u.protocol === "http:" && !isLoopback(u.hostname) &&
      env[optIn] !== "1"; }).map(([, , label]) => label);
    return risky.length ? ["block",
     `${risky.join(", ")} executor URL(s) use plain http to a non-loopback host; bearer tokens will not be sent.`,
     "Serve executors over HTTPS, or set the per-executor *_ALLOW_INSECURE_HTTP=1 opt-in knowingly."]
     : ["pass",
       "Configured executor URLs are HTTPS, loopback, or explicitly opted in.",
       "No action."]; } },
 { key: "computer-signing", since: "0.13.0-alpha",
   title: "Computer executor signing key is set",
   run({ env }) {
    if (!present(env, "COMPUTER_EXECUTOR_URL"))
     return ["pass", "No computer executor is configured.",
      "Set COMPUTER_EXECUTOR_SIGNING_KEY (32+ chars, both sides) when you add one.",
      "#Connect/computer"];
    const len = String(env.COMPUTER_EXECUTOR_SIGNING_KEY || "").length;
    return len >= 32 ? ["pass",
     "COMPUTER_EXECUTOR_SIGNING_KEY is set (32+ characters; value not shown).",
     "Confirm the same key is set on the executor.", "#Connect/computer"]
     : ["block",
       "A computer executor is configured but COMPUTER_EXECUTOR_SIGNING_KEY is missing or under 32 characters; signed approval will refuse dispatch.",
       "Set the same 32+ character key on the platform and the executor.",
       "#Connect/computer"]; } },
 { key: "startup-secrets", since: "0.13.0-alpha",
   title: "Startup secrets are real and distinct",
   run({ env }) {
    const errors = validateStartupSecrets(env);
    return errors.length ? ["block",
     `Boot would fail: ${errors.join("; ")}.`,
     "Replace placeholder/equal secrets with unique random values before upgrading."]
     : ["pass",
       "SETUP_KEY, SETTINGS_KEY and the database password pass placeholder/equality checks (values not shown).",
       "No action."]; } },
 { key: "proxy-session", since: "0.13.0-alpha",
   title: "TRUST_PROXY and session idle settings are valid",
   run({ env }) {
    try {
     const proxy = parseTrustProxy(env.TRUST_PROXY);
     const idle = sessionIdleMinutes(env);
     return ["pass",
      `TRUST_PROXY ${proxy.hops ? `trusts ${proxy.hops} hop(s)` : "is off"}; idle sessions expire after ${idle ? `${idle} minutes` : "the 12h absolute cap only"}.`,
      proxy.warning || "No action."];
    } catch (e) {
     return ["block", `Boot would fail: ${e.message}.`,
      "Fix TRUST_PROXY (false, true, or 1-5) and SESSION_IDLE_MINUTES (0 or 5-720)."]; } } },
 { key: "sender-side", since: "0.13.0-alpha",
   title: "Webhook senders use the new signatures",
   run() { return ["manual",
    "Virgo cannot see your senders: Jira webhook secrets are header-only (?secret= is refused) and brief webhook HMAC now covers <timestamp>.<body> with x-virgo-timestamp; SMTP plaintext needs explicit opt-in.",
    "Update Jira/webhook senders and SMTP settings before upgrading."]; } },
 { key: "executor-side", since: "0.13.0-alpha",
   title: "Executor-side operator policy is set",
   run() { return ["manual",
    "Executor hosts are not visible from here: SSH/WinRM needs operator credential bindings, relay real mode needs RELAY_ALLOWED_PORTS, coder needs its registry allowlist with pre-pulled digest-pinned bases, and Chromium needs user namespaces or the explicit no-sandbox opt-in.",
    "Set those on each executor host before upgrading."]; } },
 { key: "origin-https", since: "0.13.0-alpha",
   title: "Public origin uses HTTPS",
   run({ env }) {
    const origin = urlOf(env.ORIGIN);
    if (origin && origin.protocol === "http:" &&
        !isLoopback(origin.hostname))
     return ["warn",
      "ORIGIN is plain http on a non-loopback host; sessions and webhooks should sit behind HTTPS.",
      "Put Virgo behind an HTTPS reverse proxy and set ORIGIN to the external URL."];
    return ["pass", "ORIGIN is HTTPS or loopback.", "No action."]; } },
];

export function evaluateUpgrade(input = {}, env = {}, facts = {}) {
 const { from, to } = normalizeUpgradeRange(input);
 const checks = UPGRADE_CHECKS
  .filter(c => compareVersions(from, c.since) < 0 &&
   compareVersions(c.since, to) <= 0)
  .map(c => {
   const [status, detail, action, href] = c.run({ env, facts });
   return check(c.key, c.since, c.title, status, detail, action, href);
  });
 // Always-on upgrade hygiene, independent of the version range.
 const drill = facts.restore_drill_passed;
 checks.push(check("backup-first", to, "Backup and restore drill first",
  drill ? "pass" : "warn",
  drill ? "A restore drill has passed in this workspace."
   : "No passed restore drill is recorded in this workspace; migrations are forward-only.",
  "Take a backup and run a restore drill before upgrading; rollback means restoring it.",
  "#Admin/backup"));
 const summary = { total: checks.length,
  pass: checks.filter(c => c.status === "pass").length,
  warn: checks.filter(c => c.status === "warn").length,
  block: checks.filter(c => c.status === "block").length,
  manual: checks.filter(c => c.status === "manual").length };
 summary.ready = summary.block === 0;
 return { from, to, versions: UPGRADE_VERSIONS, checks, summary };
}

export function upgradeReportMarkdown(state) {
 const s = state.summary;
 const lines = ["# Upgrade assistant", "",
  `Upgrade ${state.from} → ${state.to} for workspace ${state.team}, ` +
  `checked ${state.generated_at}. Read-only: nothing was changed, ` +
  "probed or sent, and no secret value is shown.", "",
  `- Ready: ${s.ready ? "yes (no blockers)" : "NO — blockers below"}`,
  `- Ready checks: ${s.pass} · Warnings: ${s.warn} · ` +
  `Blocked: ${s.block} · Manual: ${s.manual}`, "",
  "| Since | Check | Status | Detail | Action |",
  "|---|---|---|---|---|"];
 for (const c of state.checks)
  lines.push(`| ${c.since} | ${c.title} | ${c.status_label} | ` +
   `${c.detail.replaceAll("|", "\\|")} | ${c.action.replaceAll("|", "\\|")} |`);
 lines.push("", "Honest limits: this checks only what the running " +
  "platform can see (environment presence, workspace rows, executor " +
  "URLs). Executor-host policy, webhook senders, reverse proxies and " +
  "the database server version are manual checks. A green report is " +
  "not a guarantee the upgrade succeeds; back up first.");
 return lines.join("\n");
}

// Counts only — no endpoint, destination or credential ref leaves here.
export async function upgradeFacts({ rows }, user) {
 const team = user.team;
 const count = async (sql, arg) => {
  const found = await (arg === undefined ? rows(sql) : rows(sql, arg))
   .catch(() => null);
  return found === null ? null : Number(found[0]?.n || 0);
 };
 const [platformAdmins, vendorPending, badRefs, dupSlugs, httpHooks,
  drills] = await Promise.all([
  count("select count(*)::int n from people where platform_admin"),
  count(`select count(*)::int n from vendor_validation_targets
   where team=$1 and approval_status='pending'`, team),
  count(`select (
    (select count(*) from vendor_validation_targets where team=$1
      and credential_ref<>'' and credential_ref !~ '^VENDOR_CREDENTIAL_')
    + (select count(*) from sso_providers where team=$1
      and secret_ref<>'' and secret_ref !~ '^env:SSO_CLIENT_SECRET_')
    + (select count(*) from backup_targets where team=$1
      and credential_ref<>'' and credential_ref !~ '^env:BACKUP_')
   )::int n`, team),
  count(`select count(*)::int n from (
    select slug from sso_providers group by slug
    having count(distinct team)>1) d`),
  count(`select count(*)::int n from brief_delivery_channels
   where team=$1 and kind='webhook' and enabled
   and destination like 'http://%'
   and destination !~ '^http://(localhost|127\\.|10\\.|192\\.168\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.)'`, team),
  count(`select count(*)::int n from backup_restore_runs
   where team=$1 and status='passed'`, team)]);
 return { platform_admins: platformAdmins, vendor_pending: vendorPending,
  bad_secret_refs: badRefs, duplicate_sso_slugs: dupSlugs,
  http_webhooks: httpHooks,
  restore_drill_passed: drills === null ? null : drills > 0 };
}

export async function upgradeState({ rows }, user, input = {},
 env = process.env, now = new Date()) {
 const facts = await upgradeFacts({ rows }, user);
 const state = { team: user.team, generated_at: now.toISOString(),
  ...evaluateUpgrade(input, env, facts) };
 state.report = upgradeReportMarkdown(state);
 return state;
}

export function installUpgradeAssistant(app, { rows, allow, check }) {
 app.get("/api/operations/upgrade-assistant", allow("Operations"),
  async (req, res) => {
   check(req.user.role === "admin",
    "Administrator required for the upgrade assistant", 403);
   res.json(await upgradeState({ rows }, req.user,
    { from: req.query.from, to: req.query.to }));
  });
}
