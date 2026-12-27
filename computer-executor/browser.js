// Real Chromium browser executor (CDP, no dependencies).
// One isolated browser/page per executor process, jobs serialized.
// Egress is enforced per request via CDP Fetch interception: only
// credential-free https hosts on the job egress allowlist (intersected
// with COMPUTER_ALLOWED_HOSTS when set) may load; everything else is
// failed before it leaves the browser. http is refused except explicit
// loopback test mode (COMPUTER_ALLOW_LOOPBACK_HTTP=1, 127.0.0.1/localhost
// only, still allowlist-bound). No credentials, no shell, no arbitrary
// script from callers: click/type resolve a bounded selector/element id
// from the approved exact call, password fields are refused.
import { spawn } from "node:child_process";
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
export function urlAllowed(raw, allowlist) {
  let url; try { url = new URL(raw); } catch { return false; }
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!allowlist.includes(host)) return false;
  if (/^(?:\d+\.\d+\.\d+\.\d+|::ffff:|64:ff9b:|fe[89ab]|f[cd]|169\.254\.|10\.|127\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host) &&
      !(loopbackHttp() && isLoopback(host))) return false;
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && loopbackHttp() && isLoopback(host);
}

class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.handlers = new Map();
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

async function launch() {
  const bin = findChromium();
  if (!bin) throw Object.assign(
    Error("No Chromium binary found; set CHROMIUM_PATH"), { status: 503 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "virgo-browser-"));
  const args = ["--headless=new", "--remote-debugging-port=0",
    `--user-data-dir=${dir}`, "--no-first-run", "--disable-extensions",
    "--disable-gpu", "--disable-dev-shm-usage", "--mute-audio",
    "--disable-features=WebRTC,WebRtcHideLocalIpsWithMdns",
    "--no-proxy-server",
    "--window-size=1280,800", "about:blank"];
  if (process.env.COMPUTER_CHROMIUM_NO_SANDBOX === "1") args.unshift("--no-sandbox");
  // Lab/test only, operator-env explicit: map a lab hostname to a local
  // fixture and/or accept its self-signed cert. Never set in production.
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
    const ok = url === "about:blank" || urlAllowed(url, s.allowlist);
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
  await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  await cdp.send("Emulation.setDeviceMetricsOverride",
    { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  return s;
}
async function ensureSession() {
  if (session && session.proc.exitCode === null) return session;
  session = await launch();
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
      .slice(0, 30).map(e => ({ tag: e.tagName.toLowerCase(), id: e.id || '',
        type: e.getAttribute('type') || '',
        text: (e.innerText || e.value || e.getAttribute('aria-label') || '')
          .trim().slice(0, 80) }));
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
    const targetKey = `${body.target?.name || ""}|${allowlist.join(",")}`;
    if (session && session.targetKey && session.targetKey !== targetKey)
      await closeBrowser();
    const s = await ensureSession();
    s.targetKey = targetKey;
    s.allowlist = allowlist;
    s.blocked = [];
    armIdle(s);
    if (!s.allowlist.length)
      throw Error("Egress allowlist is empty after executor intersection");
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
  let timer;
  try {
    return await Promise.race([work, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(
        Error("Browser job timed out"), { status: 504 })), timeoutMs);
    })]);
  } finally { clearTimeout(timer); }
}
export function runBrowserJob(body) {
  const run = queue.then(() => runJob(body), () => runJob(body));
  queue = run.catch(() => null);
  return run;
}
export const browserAvailable = () => Boolean(findChromium());
