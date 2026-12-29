// Real Chromium browser executor (CDP, no dependencies).
// One isolated browser/page per executor process, jobs serialized.
// Egress is enforced per request via CDP Fetch interception: only
// credential-free https hosts on the job egress allowlist (intersected
// with COMPUTER_ALLOWED_HOSTS when set) may load; everything else is
// failed before it leaves the browser. Allowlisted hostnames are
// resolved and validated by the executor first (any private/reserved
// answer refuses the job) and pinned into Chromium with
// --host-resolver-rules, so a rebinding answer cannot redirect the
// browser to loopback/metadata. WebSockets are blocked outright
// (Fetch cannot intercept them reliably). http is refused except
// explicit loopback test mode (COMPUTER_ALLOW_LOOPBACK_HTTP=1,
// 127.0.0.1/localhost only, still allowlist-bound). Sessions are keyed
// by team+target: a different key closes the browser and wipes its
// profile/storage. Observe never returns form-field values. No
// credentials, no shell, no arbitrary script from callers: click/type
// resolve a bounded selector/element id from the approved exact call,
// password fields are refused.
import { spawn } from "node:child_process";
import { lookup } from "node:dns/promises";
import net from "node:net";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SECRET_RE = /(sk-[a-z0-9]{16,}|ghp_[a-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN|password\s*[:=]\s*\S+|api[_-]?key\s*[:=]\s*\S+)/gi;
export const redact = (v, max = 4096) => String(v ?? "").slice(0, max)
  .replace(SECRET_RE, "[redacted]")
  .replace(/\b(token|secret|cookie|authorization)\s*[:=]\s*\S+/gi, "$1=[redacted]")
  .replace(/([?&](?:token|key|secret|password|auth)=)[^&\s]+/gi, "$1[redacted]");

export function findChromium() {
  const candidates = [process.env.CHROMIUM_PATH, process.env.CHROME_PATH,
    "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable",
    "/usr/bin/chrome-headless-shell"].filter(Boolean);
  return candidates.find((p) => { try { fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; } }) || null;
}
const loopbackHttp = () => process.env.COMPUTER_ALLOW_LOOPBACK_HTTP === "1";
const isLoopback = (h) => ["127.0.0.1", "localhost", "::1"].includes(h);

export function effectiveAllowlist(body) {
  const egress = (body?.target?.egress_allowlist || [])
    .map((h) => String(h).toLowerCase()).filter(Boolean);
  const env = (process.env.COMPUTER_ALLOWED_HOSTS || "")
    .split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (env.length) return egress.filter((h) => env.includes(h));
  // Fail closed: job-defined egress only in an explicitly isolated lab.
  return process.env.COMPUTER_ALLOW_JOB_EGRESS === "1" ? egress : [];
}
function ipv6Groups(host) {
  let v = String(host).toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const dotted = v.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) { const p = dotted[2].split(".").map(Number);
    v = dotted[1] + ((p[0] << 8) | p[1]).toString(16) + ":" +
      ((p[2] << 8) | p[3]).toString(16); }
  const [left, right] = v.split("::");
  const l = left ? left.split(":").filter(Boolean) : [];
  const r = right ? right.split(":").filter(Boolean) : [];
  if (!v.includes("::")) return l.length === 8 ? l.map((x) => parseInt(x, 16)) : null;
  const fill = 8 - l.length - r.length; if (fill < 0) return null;
  return [...l, ...Array(fill).fill("0"), ...r].map((x) => parseInt(x, 16));
}
function privateIpv4(a, b, c = 0) {
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 0 || b === 168 || (b === 88 && c === 99))) ||
    (a === 198 && [18, 19, 51].includes(b)) || (a === 203 && b === 0) || a >= 224;
}
export function isPrivateIp(ip) {
  const host = String(ip || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (net.isIPv4(host)) { const [a, b, c] = host.split(".").map(Number);
    return privateIpv4(a, b, c); }
  if (net.isIP(host) === 6) {
    const g = ipv6Groups(host); if (!g || g.some(Number.isNaN)) return true;
    const mapped = g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff;
    const nat64 = g[0] === 0x64 && g[1] === 0xff9b &&
      g.slice(2, 6).every((x) => x === 0);
    if (mapped || nat64)
      return privateIpv4(g[6] >> 8, g[6] & 255, g[7] >> 8);
    if (g[0] === 0x2002) return privateIpv4(g[1] >> 8, g[1] & 255, g[2] >> 8);
    return g.every((x) => x === 0) ||
      (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) ||
      (g[0] >= 0xfe80 && g[0] <= 0xfebf) || (g[0] & 0xfe00) === 0xfc00 ||
      (g[0] & 0xff00) === 0xff00 || g[0] === 0x2002 ||
      (g[0] === 0x64 && g[1] === 0xff9b) ||
      (g[0] === 0x100 && g[1] === 0 && g[2] === 0 && g[3] === 0) ||
      (g[0] === 0x2001 && (g[1] === 0 || g[1] === 0xdb8 ||
        (g[1] >= 0x10 && g[1] <= 0x2f)));
  }
  return false;
}
export function urlAllowed(raw, allowlist) {
  let url; try { url = new URL(raw); } catch { return false; }
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!allowlist.includes(host)) return false;
  // Literal private/reserved/metadata IPs never load (ws:/wss: fall
  // through the protocol check below and are refused too).
  if (net.isIP(host) && isPrivateIp(host) &&
      !(loopbackHttp() && isLoopback(host))) return false;
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && loopbackHttp() && isLoopback(host);
}
// Resolve every allowlisted hostname in the executor, refuse the job
// if ANY answer is private/reserved (rebinding), and return the
// hostname -> IP pins handed to Chromium as --host-resolver-rules.
// IP literals need no pin (urlAllowed already judged them); the
// loopback test host pins to 127.0.0.1. An operator-set lab
// COMPUTER_CHROMIUM_HOST_RESOLVER_RULES replaces pinning entirely and
// must never be set in production.
export async function resolvePinnedHosts(allowlist, resolve = lookup) {
  if (process.env.COMPUTER_CHROMIUM_HOST_RESOLVER_RULES) return {};
  const pins = {};
  for (const host of allowlist) {
    if (loopbackHttp() && host === "localhost") {
      pins[host] = "127.0.0.1"; continue;
    }
    if (net.isIP(host)) {
      if (isPrivateIp(host) && !(loopbackHttp() && isLoopback(host)))
        throw Error(`Allowlisted host ${host} is a private/reserved address; refusing`);
      continue;
    }
    let addresses;
    try {
      const records = await Promise.race([
        resolve(host, { all: true, verbatim: true }),
        new Promise((_, reject) => setTimeout(() =>
          reject(Object.assign(Error("DNS lookup timed out"),
            { code: "ETIMEOUT" })), 10000).unref()),
      ]);
      addresses = [...new Set(records.map((r) => r.address))];
    } catch (e) {
      throw Error(`DNS lookup for allowlisted host ${host} failed: ${e.code || e.message}`);
    }
    if (!addresses.length)
      throw Error(`DNS lookup for allowlisted host ${host} returned no address`);
    for (const ip of addresses)
      if (isPrivateIp(ip))
        throw Error(`Allowlisted host ${host} resolves to private/reserved ${ip}; refusing (possible DNS rebinding)`);
    pins[host] = addresses.find((a) => net.isIPv4(a)) || addresses[0];
  }
  return pins;
}
// Session identity: team + target (id, endpoint, name) + allowlist +
// DNS pins. Any change closes the browser and wipes the profile, so
// cookies/localStorage never bleed across tenants or targets.
export function sessionKey(body, allowlist, pins = {}) {
  const team = body?.team ?? body?.target?.team ?? "";
  const targetId = body?.target?.id ?? body?.target_id ?? "";
  return JSON.stringify([String(team), String(targetId),
    String(body?.target?.endpoint_host || "").toLowerCase(),
    String(body?.target?.name || ""),
    [...allowlist].sort(), Object.entries(pins).sort()]);
}

class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.handlers = new Map();
    ws.addEventListener("close", () => {
      for (const { reject } of this.pending.values())
        reject(Error("Browser session closed"));
      this.pending.clear();
    });
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(Error(msg.error.message || "CDP error"));
        else resolve(msg.result || {});
      } else if (msg.method && this.handlers.has(msg.method)) {
        for (const fn of this.handlers.get(msg.method)) fn(msg.params || {});
      }
    });
  }
  send(method, params = {}, timeoutMs = 30000) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id); reject(Error(`CDP ${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); } });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
  }
}

let session = null; // {proc, cdp, dir, allowlist, blocked:[], idleTimer}
let queue = Promise.resolve();

async function launch(pins = {}) {
  const bin = findChromium();
  if (!bin) throw Object.assign(
    Error("No Chromium binary found; set CHROMIUM_PATH"), { status: 503 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "virgo-browser-"));
  const args = ["--headless=new", "--remote-debugging-port=0",
    `--user-data-dir=${dir}`, "--no-first-run", "--disable-extensions",
    "--disable-gpu", "--disable-dev-shm-usage", "--mute-audio",
    "--disable-features=WebRTC,WebRtcHideLocalIpsWithMdns,ServiceWorker",
    "--no-proxy-server",
    "--window-size=1280,800", "about:blank"];
  if (process.env.COMPUTER_CHROMIUM_NO_SANDBOX === "1") args.unshift("--no-sandbox");
  // Pin allowlisted hostnames to the executor-validated IPs so
  // Chromium never re-resolves them (DNS-rebinding TOCTOU). TLS SNI
  // and certificate checks still use the URL hostname.
  const pinRules = Object.entries(pins)
    .map(([host, ip]) => `MAP ${host} ${ip}`).join(", ");
  if (pinRules) args.push(`--host-resolver-rules=${pinRules}`);
  // Lab/test only, operator-env explicit: map a lab hostname to a local
  // fixture and/or accept its self-signed cert. Never set in production;
  // when set it replaces pinning (resolvePinnedHosts returns {}).
  if (process.env.COMPUTER_CHROMIUM_HOST_RESOLVER_RULES)
    args.push(`--host-resolver-rules=${process.env.COMPUTER_CHROMIUM_HOST_RESOLVER_RULES}`);
  if (process.env.COMPUTER_CHROMIUM_IGNORE_CERT_ERRORS === "1")
    args.push("--ignore-certificate-errors");
  const env = { PATH: process.env.PATH || "/usr/bin:/bin",
    HOME: dir, LANG: "C.UTF-8", TMPDIR: os.tmpdir() };
  const proc = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"], env });
  let stderr = "";
  proc.stderr.on("data", (d) => { stderr = (stderr + d).slice(-2000); });
  const portFile = path.join(dir, "DevToolsActivePort");
  const deadline = Date.now() + 20000;
  let wsUrl = null;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null)
      throw Error(`Chromium exited early: ${redact(stderr, 300)}`);
    try {
      const [port, wsPath] = fs.readFileSync(portFile, "utf8").trim().split("\n");
      if (port && wsPath) { wsUrl = `ws://127.0.0.1:${port}${wsPath}`; break; }
    } catch { /* not ready */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!wsUrl) { proc.kill("SIGKILL"); throw Error("Chromium DevTools port did not appear"); }
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", () => reject(Error("CDP websocket failed")), { once: true });
  });
  const browser = new Cdp(ws);
  const { targetInfos } = await browser.send("Target.getTargets");
  const page = targetInfos.find((t) => t.type === "page");
  if (!page) throw Error("Chromium page target not found");
  const { sessionId } = await browser.send("Target.attachToTarget",
    { targetId: page.targetId, flatten: true });
  // Flatten mode: session-scoped messages carry sessionId.
  const cdp = new Cdp(ws);
  const rawSend = cdp.send.bind(cdp);
  cdp.send = (method, params = {}, timeoutMs) => {
    const id = ++cdp.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cdp.pending.delete(id); reject(Error(`CDP ${method} timed out`));
      }, timeoutMs || 30000);
      cdp.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); } });
      ws.send(JSON.stringify({ id, sessionId, method, params }));
    });
  };
  void rawSend;
  const s = { proc, cdp, ws, dir, allowlist: [], blocked: [], idleTimer: null };
  cdp.on("Fetch.requestPaused", async (p) => {
    const url = p.request?.url || "";
    const ok = p.resourceType !== "WebSocket" &&
      (url === "about:blank" || urlAllowed(url, s.allowlist));
    try {
      if (ok) await cdp.send("Fetch.continueRequest", { requestId: p.requestId }, 10000);
      else {
        s.blocked.push(redact(url, 200));
        await cdp.send("Fetch.failRequest",
          { requestId: p.requestId, errorReason: "BlockedByClient" }, 10000);
      }
    } catch { /* request already gone */ }
  });
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Network.enable");
  // WebSockets bypass Fetch interception in Chromium, so block them
  // at the network layer and neuter the constructor in every new
  // document. The executor's fixed catalog never needs a socket.
  await cdp.send("Network.setBlockedURLs",
    { urls: ["ws://*", "wss://*"] }).catch(() => null);
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source:
    "Object.defineProperty(window, 'WebSocket', { value: class {" +
    " constructor() { throw new Error('WebSocket blocked by executor'); } } });" })
    .catch(() => null);
  await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  await cdp.send("Emulation.setDeviceMetricsOverride",
    { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  return s;
}
async function ensureSession(pins = {}) {
  if (session && session.proc.exitCode === null) return session;
  session = await launch(pins);
  return session;
}
export async function closeBrowser() {
  if (!session) return;
  const s = session; session = null;
  clearTimeout(s.idleTimer);
  try { s.ws.close(); } catch { /* gone */ }
  try { s.proc.kill("SIGTERM"); } catch { /* gone */ }
  setTimeout(() => { try { s.proc.kill("SIGKILL"); } catch { /* gone */ } }, 2000).unref();
  try { fs.rmSync(s.dir, { recursive: true, force: true }); } catch { /* tmp */ }
}
function armIdle(s) {
  clearTimeout(s.idleTimer);
  const idleMs = Math.max(30000,
    Number(process.env.COMPUTER_BROWSER_IDLE_MS || 300000));
  s.idleTimer = setTimeout(() => { void closeBrowser(); }, idleMs);
  s.idleTimer.unref();
}
async function evaluate(s, expression, timeoutMs) {
  const r = await s.cdp.send("Runtime.evaluate",
    { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
  if (r.exceptionDetails)
    throw Error(redact(r.exceptionDetails.exception?.description ||
      r.exceptionDetails.text || "page evaluation failed", 300));
  return r.result?.value;
}
const selectorExpr = (args) => args.element_id
  ? `document.getElementById(${JSON.stringify(String(args.element_id))})`
  : `document.querySelector(${JSON.stringify(String(args.selector || ""))})`;
async function settle(s, ms = 400) {
  await new Promise((r) => setTimeout(r, ms));
  await evaluate(s, "document.readyState", 5000).catch(() => null);
}
async function observe(s, body, started) {
  const cap = body.max_output_bytes;
  const info = await evaluate(s, `(() => {
    const els = [...document.querySelectorAll('a,button,input,select,textarea,[role=button]')]
      .slice(0, 30).map(e => {
        // Form-field VALUES are never returned: hidden CSRF tokens,
        // prefilled passwords and typed text stay in the page. Fields
        // are described by tag/id/type/aria-label only.
        const field = ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.tagName);
        return { tag: e.tagName.toLowerCase(), id: e.id || '',
          type: e.getAttribute('type') || '',
          text: (field ? (e.getAttribute('aria-label') || '')
            : (e.innerText || e.getAttribute('aria-label') || ''))
            .trim().slice(0, 80) };
      });
    return { url: location.href, title: document.title,
      text: (document.body?.innerText || '').trim().slice(0, 2000),
      elements: els };
  })()`, 10000);
  const shot = await s.cdp.send("Page.captureScreenshot",
    { format: "png", fromSurface: true }, 15000);
  const png = Buffer.from(shot.data || "", "base64");
  const isPng = png.length > 24 && png.subarray(0, 8)
    .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const screenshot = isPng ? {
    sha256: crypto.createHash("sha256").update(png).digest("hex"),
    bytes: png.length,
    width: png.readUInt32BE(16), height: png.readUInt32BE(20) } : null;
  const url = redact(info.url, 300), title = redact(info.title, 200);
  const summary = redact(
    `Browser ${body.tool} on ${body.target?.name || "target"}: ` +
    `${title || "(untitled)"} at ${url}` +
    (screenshot ? `; screenshot sha256 ${screenshot.sha256.slice(0, 16)}… ` +
      `${screenshot.width}x${screenshot.height} ${screenshot.bytes} bytes` : "") +
    (s.blocked.length ? `; ${s.blocked.length} egress-blocked request(s)` : ""),
    500);
  const output = redact(JSON.stringify({ url, title,
    text: redact(info.text, 2000),
    elements: info.elements.map((e) => ({ ...e, text: redact(e.text, 80) })),
    blocked_egress: s.blocked.slice(0, 10) }), cap);
  return { ok: true, executed: true, stub: false, proof: "live-browser",
    exact_hash: body.exact_hash, tool: body.tool, output,
    duration_ms: Date.now() - started,
    observation: { surface: "browser", summary, url, title,
      screenshot_sha256: screenshot?.sha256 || null,
      screenshot_bytes: screenshot?.bytes || 0,
      screenshot_width: screenshot?.width || 0,
      screenshot_height: screenshot?.height || 0,
      blocked_egress: s.blocked.length } };
}

async function runJob(body) {
  const started = Date.now();
  const timeoutMs = body.timeout_seconds * 1000;
  const work = (async () => {
    const allowlist = effectiveAllowlist(body);
    if (!allowlist.length)
      throw Error("Egress allowlist is empty after executor intersection");
    // Validate + pin DNS before any browser exists for this job. A
    // live session for the same team+target+allowlist keeps its pins
    // (CDN rotation must not wipe the page mid-flow; the idle timer
    // bounds pin lifetime), anything else re-resolves and re-pins.
    const identityKey = sessionKey(body, allowlist, {});
    const reuse = session && session.proc.exitCode === null &&
      session.identityKey === identityKey;
    const pins = reuse ? session.pins
      : await resolvePinnedHosts(allowlist);
    const targetKey = sessionKey(body, allowlist, pins);
    if (session && session.targetKey && session.targetKey !== targetKey)
      await closeBrowser(); // wipes profile: cookies/storage cleared
    const s = await ensureSession(pins);
    s.targetKey = targetKey;
    s.identityKey = identityKey;
    s.pins = pins;
    s.allowlist = allowlist;
    s.blocked = [];
    armIdle(s);
    if (body.tool === "browser.navigate") {
      if (!urlAllowed(body.args.url, s.allowlist))
        throw Error("Navigate URL is outside the egress allowlist or not https");
      const loaded = new Promise((resolve) => {
        const timer = setTimeout(resolve, Math.min(timeoutMs, 20000)); timer.unref();
        s.cdp.on("Page.loadEventFired", () => { clearTimeout(timer); resolve(); });
      });
      const nav = await s.cdp.send("Page.navigate",
        { url: body.args.url }, timeoutMs);
      if (nav.errorText && !/ERR_BLOCKED_BY_CLIENT/.test(nav.errorText))
        throw Error(`Navigation failed: ${redact(nav.errorText, 200)}`);
      await loaded; await settle(s);
      const href = await evaluate(s, "location.href", 5000);
      if (!urlAllowed(href, s.allowlist) && href !== "about:blank")
        throw Error("Navigation landed outside the egress allowlist");
    } else if (body.tool === "browser.click" || body.tool === "browser.type") {
      const href = await evaluate(s, "location.href", 5000);
      if (!urlAllowed(href, s.allowlist))
        throw Error("Current page is outside the egress allowlist; navigate first");
      const found = await evaluate(s, `(() => {
        const e = ${selectorExpr(body.args)};
        if (!e) return null;
        e.scrollIntoView({ block: 'center' });
        const r = e.getBoundingClientRect();
        return { tag: e.tagName.toLowerCase(),
          type: (e.getAttribute('type') || '').toLowerCase(),
          x: Math.round(r.left + r.width / 2),
          y: Math.round(r.top + r.height / 2),
          visible: r.width > 0 && r.height > 0 };
      })()`, 10000);
      if (!found) throw Error("Element not found for approved selector/id");
      if (!found.visible) throw Error("Element is not visible");
      if (body.tool === "browser.type" && found.type === "password")
        throw Error("Typing into password fields is refused; credentials stay host-side");
      await s.cdp.send("Input.dispatchMouseEvent",
        { type: "mousePressed", x: found.x, y: found.y, button: "left", clickCount: 1 });
      await s.cdp.send("Input.dispatchMouseEvent",
        { type: "mouseReleased", x: found.x, y: found.y, button: "left", clickCount: 1 });
      if (body.tool === "browser.type") {
        const focused = await evaluate(s, `(() => { const e = ${selectorExpr(body.args)};
          if (!e) return false; e.focus();
          return document.activeElement === e &&
            (e.getAttribute('type') || '').toLowerCase() !== 'password'; })()`, 5000);
        if (!focused)
          throw Error("Approved element lost focus or became a password field; refusing to type");
        await s.cdp.send("Input.insertText", { text: String(body.args.text) });
        if (body.args.submit) {
          await s.cdp.send("Input.dispatchKeyEvent",
            { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
          await s.cdp.send("Input.dispatchKeyEvent",
            { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
        }
      }
      await settle(s, 600);
    } else if (body.tool === "browser.observe") {
      const href = await evaluate(s, "location.href", 5000);
      if (!urlAllowed(href, s.allowlist))
        throw Error("Current page is outside this job egress allowlist; navigate first");
    } else if (body.tool !== "browser.observe") {
      throw Object.assign(Error(
        `${body.tool} is not implemented in the bundled browser executor; ` +
        "use an external desktop/terminal executor or explicit stub mode"),
        { status: 501 });
    }
    return observe(s, body, started);
  })();
  let timer, timedOut = false;
  const deadlineHit = new Promise((resolve) => {
    timer = setTimeout(() => { timedOut = true; resolve(true); },
      timeoutMs);
  });
  try {
    const outcome = await Promise.race([
      work.then((value) => ({ value }), (error) => ({ error })),
      deadlineHit.then(() => null),
    ]);
    if (outcome === null || timedOut) {
      // Cancel for real: closing the browser kills Chromium, rejects
      // every pending CDP call and wipes the profile. Only report the
      // timeout once the job has actually unwound, so the serial
      // queue never overlaps the next job with this one.
      await closeBrowser();
      await work.catch(() => null);
      throw Object.assign(Error("Browser job timed out"), { status: 504 });
    }
    if (outcome.error) throw outcome.error;
    return outcome.value;
  } finally { clearTimeout(timer); }
}
export function runBrowserJob(body) {
  // Serial queue: each job (including a timed-out job's cancellation
  // above) fully settles before the next one starts.
  const run = queue.then(() => runJob(body), () => runJob(body));
  queue = run.catch(() => null);
  return run;
}
export const browserAvailable = () => Boolean(findChromium());
