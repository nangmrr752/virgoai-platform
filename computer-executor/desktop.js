// Real desktop executor: isolated Xvnc (Xvfb+VNC) driven over the RFB
// protocol in pure Node — screenshot (framebuffer hash), pointer click,
// keyboard type/key from the fixed catalog only. No shell, no credentials,
// VNC bound to localhost with SecurityTypes None inside the isolated
// sidecar (container + egress firewall are the boundary; never expose
// the RFB port). An operator may instead point COMPUTER_VNC_HOST/PORT at
// an already-isolated desktop; then no X server is spawned here.
import net from "node:net";
import crypto from "node:crypto";
import fs from "node:fs";
import { spawn } from "node:child_process";

const WIDTH = Math.max(640, Math.min(1920,
  Number(process.env.COMPUTER_DESKTOP_WIDTH) || 1280));
const HEIGHT = Math.max(480, Math.min(1200,
  Number(process.env.COMPUTER_DESKTOP_HEIGHT) || 800));
const DISPLAY = Math.max(90, Math.min(120,
  Number(process.env.COMPUTER_DESKTOP_DISPLAY) || 99));
export const KEYSYMS = { Enter: 0xff0d, Tab: 0xff09, Escape: 0xff1b,
  Space: 0x0020, Backspace: 0xff08, ArrowUp: 0xff52, ArrowDown: 0xff54,
  ArrowLeft: 0xff51, ArrowRight: 0xff53, Home: 0xff50, End: 0xff57,
  PageUp: 0xff55, PageDown: 0xff56,
  ...Object.fromEntries(Array.from({ length: 12 },
    (_, i) => [`F${i + 1}`, 0xffbe + i])) };
const SHIFTED = { "!": "1", "@": "2", "#": "3", "$": "4", "%": "5",
  "^": "6", "&": "7", "*": "8", "(": "9", ")": "0", "_": "-", "+": "=",
  "{": "[", "}": "]", "|": "\\", ":": ";", '"': "'", "<": ",", ">": ".",
  "?": "/", "~": "`" };
export function findXvnc() {
  const cands = [process.env.COMPUTER_XVNC_PATH, "/usr/bin/Xvnc",
    "/usr/bin/Xtigervnc", "Xvnc"].filter(Boolean);
  for (const c of cands)
    if (c === "Xvnc" || fs.existsSync(c)) return c;
  return null;
}
export const desktopAvailable = () =>
  Boolean(process.env.COMPUTER_VNC_HOST) || Boolean(findXvnc());

let child = null, starting = null;
const vncTarget = () => ({
  host: process.env.COMPUTER_VNC_HOST || "127.0.0.1",
  port: Number(process.env.COMPUTER_VNC_PORT) || 5900 + DISPLAY });
async function ensureDesktop(timeoutMs) {
  if (process.env.COMPUTER_VNC_HOST) return vncTarget();
  if (child && child.exitCode === null) return vncTarget();
  if (starting) return starting;
  starting = (async () => {
    const bin = findXvnc();
    if (!bin) throw Object.assign(
      Error("No Xvnc binary available for desktop executor"), { status: 501 });
    const { port } = vncTarget();
    child = spawn(bin, [`:${DISPLAY}`, "-geometry", `${WIDTH}x${HEIGHT}`,
      "-depth", "24", "-SecurityTypes", "None", "-rfbport", String(port),
      "-localhost", "-AlwaysShared", "-nolisten", "tcp", "-br"],
      { stdio: ["ignore", "ignore", "ignore"],
        env: { PATH: process.env.PATH || "/usr/bin:/bin", HOME: "/tmp" } });
    child.unref?.();
    const deadline = Date.now() + Math.min(timeoutMs, 15000);
    while (Date.now() < deadline) {
      if (child.exitCode !== null)
        throw Error("Xvnc exited before becoming ready");
      try {
        await new Promise((res, rej) => {
          const s = net.connect(port, "127.0.0.1");
          s.once("connect", () => { s.destroy(); res(); });
          s.once("error", rej);
        });
        return vncTarget();
      } catch { await new Promise((r) => setTimeout(r, 200)); }
    }
    throw Error("Xvnc did not become ready in time");
  })().finally(() => { starting = null; });
  return starting;
}
export async function closeDesktop() {
  if (child && child.exitCode === null) child.kill("SIGTERM");
  child = null;
}

// Minimal RFB 3.8 client: security None, Raw encoding only.
// Parser caps (security batch 4): the VNC server is inside the
// isolated sidecar, but a compromised/misconfigured desktop must
// not be able to exhaust executor memory with a giant framebuffer,
// desktop name, cut-text or rectangle flood. Every length the
// server declares is checked against these bounds before it is
// read, and the receive buffer itself is capped.
export const RFB_LIMITS = {
  maxWidth: 3840, maxHeight: 2160,
  maxPixels: 3840 * 2160,
  maxNameBytes: 1024,
  maxSecurityTypes: 32,
  maxCutTextBytes: 1048576,
  maxRects: 1024,
  // One update may repaint at most twice the framebuffer (overlap
  // margin); pixel data is hashed in chunks, never buffered whole.
  maxUpdatePixelFactor: 2,
  maxNonFrameMessages: 1000,
  maxBufferedBytes: 8388608,
  maxReadBytes: 8388608,
};
export class Rfb {
  constructor(sock) { this.sock = sock; this.buf = Buffer.alloc(0);
    this.waiters = []; this.failed = null;
    sock.on("data", (d) => {
      if (this.failed) return;
      if (this.buf.length + d.length > RFB_LIMITS.maxBufferedBytes) {
        const e = Error("RFB receive buffer cap exceeded; refusing");
        this.fail(e); this.sock.destroy?.(e); return;
      }
      this.buf = Buffer.concat([this.buf, d]);
      this.pump(); });
    sock.on("error", (e) => this.fail(e));
    sock.on("close", () => this.fail(Error("VNC connection closed"))); }
  fail(e) { if (!this.failed) this.failed = e;
    for (const w of this.waiters.splice(0)) w.rej(this.failed); }
  pump() { while (this.waiters.length &&
      this.buf.length >= this.waiters[0].n) {
      const w = this.waiters.shift();
      const out = this.buf.subarray(0, w.n);
      this.buf = this.buf.subarray(w.n); w.res(out); } }
  read(n) { return new Promise((res, rej) => {
    if (!Number.isInteger(n) || n < 0 ||
        n > RFB_LIMITS.maxReadBytes)
      return rej(Error(`RFB read length ${n} exceeds parser cap`));
    if (this.failed) return rej(this.failed);
    this.waiters.push({ n, res, rej }); this.pump(); }); }
  write(b) { this.sock.write(b); }
  async connect() {
    const ver = (await this.read(12)).toString("latin1");
    if (!ver.startsWith("RFB ")) throw Error("Not an RFB server");
    this.write(Buffer.from("RFB 003.008\n"));
    const n = (await this.read(1))[0];
    if (!n) throw Error("VNC server refused connection");
    if (n > RFB_LIMITS.maxSecurityTypes)
      throw Error("RFB security-type count exceeds parser cap");
    const types = [...await this.read(n)];
    if (!types.includes(1))
      throw Error("VNC server requires authentication; " +
        "credentials are never sent by this executor");
    this.write(Buffer.from([1])); // security: None
    const sec = await this.read(4);
    if (sec.readUInt32BE(0) !== 0) throw Error("VNC security handshake failed");
    this.write(Buffer.from([1])); // ClientInit: shared
    const init = await this.read(24);
    this.width = init.readUInt16BE(0); this.height = init.readUInt16BE(2);
    if (!this.width || !this.height ||
        this.width > RFB_LIMITS.maxWidth ||
        this.height > RFB_LIMITS.maxHeight ||
        this.width * this.height > RFB_LIMITS.maxPixels)
      throw Error(`RFB framebuffer ${this.width}x${this.height} ` +
        "exceeds parser cap");
    const nameLen = init.readUInt32BE(20);
    if (nameLen > RFB_LIMITS.maxNameBytes)
      throw Error("RFB desktop name length exceeds parser cap");
    this.name = (await this.read(nameLen)).toString("utf8").slice(0, 120);
    // SetPixelFormat: 32bpp, depth 24, little-endian, true-colour.
    const pf = Buffer.alloc(20); pf[0] = 0;
    pf[4] = 32; pf[5] = 24; pf[6] = 0; pf[7] = 1;
    pf.writeUInt16BE(255, 8); pf.writeUInt16BE(255, 10);
    pf.writeUInt16BE(255, 12); pf[14] = 16; pf[15] = 8; pf[16] = 0;
    this.write(pf);
    const enc = Buffer.alloc(8); enc[0] = 2;
    enc.writeUInt16BE(1, 2); enc.writeInt32BE(0, 4); // Raw only
    this.write(enc);
    return this;
  }
  pointer(x, y, mask) { const b = Buffer.alloc(6); b[0] = 5; b[1] = mask;
    b.writeUInt16BE(Math.max(0, Math.min(this.width - 1, x)), 2);
    b.writeUInt16BE(Math.max(0, Math.min(this.height - 1, y)), 4);
    this.write(b); }
  key(keysym, down) { const b = Buffer.alloc(8); b[0] = 4;
    b[1] = down ? 1 : 0; b.writeUInt32BE(keysym >>> 0, 4); this.write(b); }
  async screenshot() {
    const req = Buffer.alloc(10); req[0] = 3; req[1] = 0;
    req.writeUInt16BE(this.width, 6); req.writeUInt16BE(this.height, 8);
    this.write(req);
    let nonFrame = 0;
    for (;;) {
      const type = (await this.read(1))[0];
      if (type === 2 || type === 3) {
        if (++nonFrame > RFB_LIMITS.maxNonFrameMessages)
          throw Error("RFB non-frame message flood refused");
        if (type === 2) continue; // Bell
        const h = await this.read(7);
        const cutLen = h.readUInt32BE(3);
        if (cutLen > RFB_LIMITS.maxCutTextBytes)
          throw Error("RFB ServerCutText length exceeds parser cap");
        await this.read(cutLen); continue;
      }
      if (type !== 0) throw Error(`Unexpected RFB message ${type}`);
      const head = await this.read(3);
      const rects = head.readUInt16BE(1);
      if (rects > RFB_LIMITS.maxRects)
        throw Error("RFB rectangle count exceeds parser cap");
      const hash = crypto.createHash("sha256"); let bytes = 0;
      const maxPixels = this.width * this.height *
        RFB_LIMITS.maxUpdatePixelFactor;
      let pixels = 0;
      for (let i = 0; i < rects; i++) {
        const r = await this.read(12);
        const x = r.readUInt16BE(0), y = r.readUInt16BE(2);
        const w = r.readUInt16BE(4), h = r.readUInt16BE(6);
        const encoding = r.readInt32BE(8);
        if (encoding !== 0) throw Error("Non-raw RFB encoding refused");
        if (x + w > this.width || y + h > this.height)
          throw Error("RFB rectangle outside framebuffer refused");
        pixels += w * h;
        if (pixels > maxPixels)
          throw Error("RFB framebuffer update size exceeds parser cap");
        let left = w * h * 4;
        while (left > 0) {
          const chunk = await this.read(Math.min(left, 262144));
          hash.update(chunk); bytes += chunk.length; left -= chunk.length;
        }
      }
      return { sha256: hash.digest("hex"), bytes,
        width: this.width, height: this.height };
    }
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let queue = Promise.resolve();
export function runDesktopJob(body) {
  const run = queue.then(() => runDesktop(body));
  queue = run.catch(() => {});
  return run;
}
async function runDesktop(body) {
  const started = Date.now();
  const timeoutMs = (body.timeout_seconds || 30) * 1000;
  const { host, port } = await ensureDesktop(timeoutMs);
  const sock = net.connect(port, host);
  sock.setTimeout(timeoutMs, () => sock.destroy(
    Error("Desktop job timed out")));
  try {
    await new Promise((res, rej) => {
      sock.once("connect", res); sock.once("error", rej); });
    const rfb = await new Rfb(sock).connect();
    const { tool, args } = body;
    let action = "observed desktop";
    if (tool === "desktop.click") {
      const mask = { left: 1, middle: 2, right: 4 }[args.button] || 1;
      rfb.pointer(args.x, args.y, 0); await sleep(60);
      rfb.pointer(args.x, args.y, mask); await sleep(60);
      rfb.pointer(args.x, args.y, 0);
      action = `clicked ${args.button || "left"} at ${args.x},${args.y}`;
    } else if (tool === "desktop.type") {
      for (const ch of String(args.text || "")) {
        if (ch === "\n") { rfb.key(KEYSYMS.Enter, true);
          rfb.key(KEYSYMS.Enter, false); continue; }
        if (ch === "\t") { rfb.key(KEYSYMS.Tab, true);
          rfb.key(KEYSYMS.Tab, false); continue; }
        const code = ch.codePointAt(0);
        if (code < 0x20 || code > 0x7e)
          throw Error("Desktop type accepts printable ASCII only");
        const shifted = /[A-Z]/.test(ch) || ch in SHIFTED;
        const base = SHIFTED[ch] || ch.toLowerCase();
        if (shifted) rfb.key(0xffe1, true);
        rfb.key(base.codePointAt(0), true);
        rfb.key(base.codePointAt(0), false);
        if (shifted) rfb.key(0xffe1, false);
      }
      action = `typed ${String(args.text || "").length} chars`;
    } else if (tool === "desktop.key") {
      const ks = KEYSYMS[args.key];
      if (!ks) throw Error("Desktop key is not in the fixed catalog");
      rfb.key(ks, true); await sleep(40); rfb.key(ks, false);
      action = `pressed ${args.key}`;
    } else if (tool !== "desktop.observe") {
      throw Object.assign(Error(`${tool} is not a desktop tool`),
        { status: 501 });
    }
    await sleep(150);
    const shot = await rfb.screenshot();
    const summary = `Desktop ${action} on isolated Xvnc ` +
      `${shot.width}x${shot.height} (proof: live-desktop)`;
    return { ok: true, executed: true, stub: false, proof: "live-desktop",
      exact_hash: body.exact_hash, tool, duration_ms: Date.now() - started,
      output: summary,
      observation: { surface: "desktop", summary,
        screenshot_sha256: shot.sha256, screenshot_bytes: shot.bytes,
        screenshot_width: shot.width, screenshot_height: shot.height,
        blocked_egress: 0 } };
  } finally { sock.destroy(); }
}
