// Virgo computer executor (isolated sidecar).
// The platform NEVER drives desktop/browser/terminal itself; it dispatches
// one approval-bound exact call here. Default mode is REAL for browser
// tools: an isolated Chromium driven over CDP (browser.js) with per-request
// egress-allowlist interception, bounded click/type, screenshot-hashed
// observations and proof "live-browser". Desktop tools run on an
// isolated Xvnc over RFB (desktop.js, proof "live-desktop") and terminal
// tools run fixed argv profiles with no shell (terminal.js, proof
// "live-terminal").
// Simulation happens only with explicit COMPUTER_EXECUTOR_MODE=stub and is
// labelled stub/simulated. No shell strings, argv, arbitrary commands or
// credentials are accepted.
import http from "node:http";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { runBrowserJob, browserAvailable, urlAllowed, effectiveAllowlist, closeBrowser } from "./browser.js";
import { runDesktopJob, desktopAvailable, closeDesktop } from "./desktop.js";
import { runTerminalJob } from "./terminal.js";
import { createExecutorGuard, createAdmission, contentLengthExceeds,
  sendAuthFailure } from "./guard.js";

const PORT = Number(process.env.PORT || 8792);
// Token/scope/expiry read per request so rotation needs no code
// change and tests can set env after import.
const guard = createExecutorGuard({
  getToken: () => process.env.COMPUTER_EXECUTOR_TOKEN || "",
  getScope: () => process.env.COMPUTER_EXECUTOR_TOKEN_SCOPE || "",
  getExpiresAt: () =>
    process.env.COMPUTER_EXECUTOR_TOKEN_EXPIRES_AT || "",
  defaultVersion: "computer-executor-0.2.0" });
// Bounded queue: browser/desktop jobs serialize internally, so cap
// running+waiting jobs here and refuse excess with 429 BEFORE the
// signed approval nonce is consumed (the platform may retry the
// same approved job). Terminal jobs share the same bound.
const admission = createAdmission(() => Math.max(1, Math.min(16,
  Number.parseInt(process.env.COMPUTER_EXECUTOR_MAX_QUEUE || "4", 10)
    || 4)));
const ENABLED = process.env.COMPUTER_ACTIONS_ENABLED === "1";
export const MODE = process.env.COMPUTER_EXECUTOR_MODE === "stub" ? "stub" : "real";
const ALLOW_HOSTS = (process.env.COMPUTER_ALLOWED_HOSTS || "")
  .split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
export const TOOLS = ["desktop.observe", "browser.observe", "terminal.observe",
  "browser.navigate", "browser.click", "browser.type",
  "desktop.click", "desktop.type", "desktop.key", "terminal.run_profile"];
export const TERMINAL_PROFILES = ["system_info", "disk_usage", "memory",
  "network_interfaces", "listening_ports", "process_list", "service_status"];
const SECRET_RE = /(sk-[a-z0-9]{16,}|ghp_[a-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN|password\s*[:=]\s*\S+|api[_-]?key\s*[:=]\s*\S+)/i;
export const canonical = (v) => Array.isArray(v) ? v.map(canonical)
  : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v;
const signingKey = () => process.env.COMPUTER_EXECUTOR_SIGNING_KEY || "";
export function signJob(body, key = signingKey()) {
  const { approval, ...job } = body || {};
  const { signature, ...approvalFields } = approval || {};
  return crypto.createHmac("sha256", key)
    .update(JSON.stringify(canonical({ ...job, approval: approvalFields }))).digest("hex");
}
const seenNonces = new Map();
export function verifyApproval(body, now = Date.now()) {
  const key = signingKey();
  if (key.length < 32) throw Object.assign(
    Error("COMPUTER_EXECUTOR_SIGNING_KEY (32+ chars) is required"), { status: 503 });
  const a = body?.approval || {};
  const exp = Date.parse(a.expires_at || "");
  if (!Number.isInteger(a.call_id) || a.call_id !== body.call_id ||
      !Number.isInteger(a.approved_by) || a.approved_by <= 0 ||
      !/^[0-9a-f]{32,64}$/.test(a.nonce || "") ||
      !Number.isFinite(exp) || exp <= now || exp > now + 10 * 60 * 1000)
    throw Object.assign(Error("Signed approval is missing, expired or out of window"), { status: 403 });
  if (!equalSecret(a.signature, signJob(body, key)))
    throw Object.assign(Error("Signed approval verification failed"), { status: 403 });
  for (const [n, e] of seenNonces) if (e <= now) seenNonces.delete(n);
  if (seenNonces.has(a.nonce))
    throw Object.assign(Error("Signed approval replay refused"), { status: 409 });
  seenNonces.set(a.nonce, exp);
  return true;
}
export const redact = (v, max = 4096) => String(v ?? "").slice(0, max)
  .replace(SECRET_RE, "[redacted]")
  .replace(/\b(token|secret|cookie|authorization)\s*[:=]\s*\S+/gi, "$1=[redacted]");

export function assertJob(body) {
  const { tool, args, exact_hash, observation_hash, target,
    timeout_seconds, max_output_bytes } = body || {};
  if (!TOOLS.includes(tool)) throw Error("Tool is not in the fixed catalog");
  if (!/^[0-9a-f]{64}$/.test(exact_hash || "") ||
      !/^[0-9a-f]{64}$/.test(observation_hash || ""))
    throw Error("Exact-call and observation hashes are required");
  const timeout = Number(timeout_seconds), cap = Number(max_output_bytes);
  if (!Number.isInteger(timeout) || timeout < 5 || timeout > 120)
    throw Error("Invalid timeout cap");
  if (!Number.isInteger(cap) || cap < 1024 || cap > 65536)
    throw Error("Invalid output cap");
  if (!args || typeof args !== "object" || Array.isArray(args))
    throw Error("Args must be an object");
  for (const k of Object.keys(args))
    if (/shell|command|argv|script|exec/i.test(k))
      throw Error("Arbitrary shell/command fields are refused");
  if (SECRET_RE.test(JSON.stringify(args)))
    throw Error("Secret-bearing args are refused; credentials stay host-side");
  const endpoint = String(target?.endpoint_host || "").toLowerCase();
  const egress = (target?.egress_allowlist || []).map((h) => String(h).toLowerCase());
  if (ALLOW_HOSTS.length && endpoint && !ALLOW_HOSTS.includes(endpoint))
    throw Error("Target endpoint is not on the executor allowlist");
  if (endpoint && egress.length && !egress.includes(endpoint))
    throw Error("Single-target rule: endpoint outside egress allowlist");
  if (tool.startsWith("browser.")) {
    // The browser session is keyed by team+target and wiped on any
    // change; both identities must ride inside the signed job so a
    // session can never be reused across tenants by omission.
    const team = body.team ?? target?.team;
    const targetId = target?.id ?? body.target_id;
    if (team === undefined || team === null || String(team).trim() === "" ||
        targetId === undefined || targetId === null ||
        String(targetId).trim() === "")
      throw Error("Browser jobs require team and target id (session isolation)");
  }
  if (tool === "browser.navigate") {
    let url; try { url = new URL(args.url); } catch { throw Error("Invalid navigate URL"); }
    if (url.username || url.password)
      throw Error("Navigate requires a credential-free URL");
    if (!urlAllowed(args.url, effectiveAllowlist(body)))
      throw Error("Navigate requires https inside the egress allowlist");
  }
  if (tool === "terminal.run_profile" &&
      !TERMINAL_PROFILES.includes(args.profile))
    throw Error("Terminal profile is not allowlisted; no arbitrary shell");
  if (tool === "desktop.click" &&
      (!Number.isInteger(args.x) || !Number.isInteger(args.y) ||
       args.x < 0 || args.y < 0 || args.x > 10000 || args.y > 10000))
    throw Error("Desktop click coordinates out of bounds");
  if ((tool === "browser.type" || tool === "desktop.type") &&
      String(args.text || "").length > 500)
    throw Error("Typed text exceeds 500 chars");
  if ((tool === "browser.type" || tool === "desktop.type") &&
      /[\u0000-\u001f\u007f]/.test(String(args.text || "")))
    throw Error("Typed text control characters (including Enter) are refused; use desktop.key");
  if (tool === "browser.click" || tool === "browser.type") {
    if (!args.selector && !args.element_id)
      throw Error("Browser action needs a selector or element_id");
    if (String(args.selector || "").length > 200 ||
        String(args.element_id || "").length > 120)
      throw Error("Selector/element_id exceeds bounds");
    if (tool === "browser.type" && !String(args.text || ""))
      throw Error("Typed text is required");
  }
  return true;
}
export function simulate(body) {
  assertJob(body);
  const surface = body.tool.split(".")[0];
  const label = body.tool === "terminal.run_profile"
    ? `${body.tool} (${body.args.profile})` : body.tool;
  const output = redact(`[stub executor] ${label} simulated on ` +
    `${body.target?.name || "target"}; no real desktop/browser/terminal ` +
    `was controlled. args=${JSON.stringify(body.args)}`,
    body.max_output_bytes);
  return { ok: true, executed: true, stub: true, proof: "simulated", exact_hash: body.exact_hash,
    tool: body.tool, output, duration_ms: 1,
    observation: { surface,
      summary: `${surface} after ${label} (stub executor, simulated)` } };
}
const equalSecret = (a, b) => {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};
async function readBody(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) throw Object.assign(Error("Request body too large"), { status: 413 });
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
export const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/health") {
      // Unauthenticated health is minimal; config detail needs the
      // bearer token.
      if (guard.authenticate(req, { countFailure: false }))
        return send(res, 200, { ok: true });
      return send(res, 200, { ok: true, enabled: ENABLED, mode: MODE,
        stub: MODE === "stub", browser_available: browserAvailable(), desktop_available: desktopAvailable(),
        tools: TOOLS, allowlist_hosts: ALLOW_HOSTS.length,
        signing_configured: signingKey().length >= 32,
        chromium_sandbox: process.env.COMPUTER_CHROMIUM_NO_SANDBOX !== "1",
        executor: guard.provenance() });
    }
    if (req.method !== "POST" || req.url !== "/v1/run")
      return send(res, 404, { error: "not found" });
    const authFailure = guard.authenticate(req);
    if (authFailure) return sendAuthFailure(res, send, authFailure);
    if (!ENABLED)
      return send(res, 503, { error: "COMPUTER_ACTIONS_ENABLED is not 1" });
    if (contentLengthExceeds(req, 65536))
      return send(res, 413, { error: "Request body too large" });
    const body = await readBody(req);
    assertJob(body);
    const scopeFailure = guard.authorizeScope(body.tool);
    if (scopeFailure) return sendAuthFailure(res, send, scopeFailure);
    if (!admission.tryAcquire())
      return send(res, 429, { error: "executor queue full; retry later" });
    try {
      verifyApproval(body);
      const result = MODE === "stub" ? simulate(body)
        : body.tool.startsWith("browser.") ? await runBrowserJob(body)
        : body.tool.startsWith("desktop.") ? await runDesktopJob(body)
        : body.tool.startsWith("terminal.") ? await runTerminalJob(body)
        : null;
      if (!result)
        return send(res, 501, { error: `${body.tool} is not implemented` });
      return send(res, 200, { ...result, executor: guard.provenance() });
    } finally { admission.release(); }
  } catch (e) {
    return send(res, e.status || 400, { error: redact(e.message, 300) });
  }
});
server.headersTimeout = 10000;
server.requestTimeout = 300000;
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const sig of ["SIGTERM", "SIGINT"])
    process.on(sig, async () => { await closeBrowser(); await closeDesktop(); process.exit(0); });
  server.listen(PORT, "127.0.0.1", () =>
    console.log(`computer-executor mode=${MODE} on 127.0.0.1:${PORT} enabled=${ENABLED}`));
}
