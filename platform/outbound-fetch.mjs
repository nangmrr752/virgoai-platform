// Shared SSRF-safe outbound fetch for admin-configured URLs (knowledge
// sources, MCP servers, notification webhooks, AI providers, SSO
// discovery/token/JWKS, backup S3, red-team targets, brief webhooks).
//
// Policy (fail closed):
// - The hostname is resolved once and EVERY answer is validated; the
//   TCP/TLS connection is then pinned to a validated IP with the Host
//   header and TLS SNI set to the original hostname, so a second DNS
//   answer cannot rebind the request between check and connect.
// - Cloud metadata / link-local addresses are always refused, even
//   inside an opt-in CIDR: 169.254.0.0/16, fe80::/10,
//   100.100.100.200, fd00:ec2::254, metadata.google.internal.
// - Private/reserved answers are refused unless they fall inside an
//   explicit operator CIDR opt-in: OUTBOUND_ALLOW_PRIVATE_CIDRS
//   (comma-separated; each CIDR must lie wholly inside private space —
//   10/8, 172.16/12, 192.168/16, 127/8, 100.64/10, ::1/128, fc00::/7 —
//   broader or public CIDRs are rejected). This is how a local
//   Ollama/vLLM/MCP/webhook endpoint is preserved, e.g.
//   OUTBOUND_ALLOW_PRIVATE_CIDRS=127.0.0.0/8,::1/128,172.16.0.0/12
//   (172.16/12 covers Docker bridge gateways such as
//   host.docker.internal / the bundled `ollama` service).
// - Plain http: is allowed only when the target resolves into the
//   opt-in CIDRs; public targets must use https:.
// - Redirects are refused by default. Callers may opt into "manual"
//   (return the 3xx) or "follow" (re-validate every hop, strip
//   credential headers on cross-origin hops).
// - A timeout and an optional response-body cap bound every call.
//   Callers that stream (gateway chat) pass no cap and rely on their
//   own signal; the signal also aborts the body stream.
//
// Injected transports in callers (fetchImpl/request test seams) bypass
// this helper by design, matching the vendor-validation pattern;
// production callers pass none.
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { lookup } from "node:dns/promises";
import { Readable } from "node:stream";
import { createGunzip, createInflate, createBrotliDecompress } from "node:zlib";

export const LOOPBACK_CIDRS = ["127.0.0.0/8", "::1/128"];
const SENSITIVE_HEADERS = new Set([
  "authorization", "cookie", "proxy-authorization", "private-token",
  "x-api-key", "api-key",
]);

function deny(message) {
  throw Object.assign(Error(message), { status: 400, public: true, code: "SSRF_GUARD" });
}

// --- IP parsing / classification -------------------------------------------
function ipv6Groups(host) {
  let v = host.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];
  const dotted = v.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const p = dotted[2].split(".").map(Number);
    if (p.some((n) => n > 255)) return null;
    v = dotted[1] + ((p[0] << 8) | p[1]).toString(16) + ":" +
      ((p[2] << 8) | p[3]).toString(16);
  }
  const [left, right] = v.split("::");
  const l = left ? left.split(":").filter(Boolean) : [];
  const r = right ? right.split(":").filter(Boolean) : [];
  let groups;
  if (!v.includes("::")) {
    if (l.length !== 8) return null;
    groups = l;
  } else {
    const fill = 8 - l.length - r.length;
    if (fill < 0) return null;
    groups = [...l, ...Array(fill).fill("0"), ...r];
  }
  const out = groups.map((x) => parseInt(x, 16));
  return out.some((n) => Number.isNaN(n) || n > 0xffff) ? null : out;
}
function embeddedIpv4(g) {
  const mapped = g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff;
  const nat64 = g[0] === 0x64 && g[1] === 0xff9b &&
    g.slice(2, 6).every((x) => x === 0);
  const compat = g.slice(0, 6).every((x) => x === 0) &&
    !(g[6] === 0 && g[7] <= 1);
  if (mapped || nat64 || compat)
    return [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255];
  if (g[0] === 0x2002) return [g[1] >> 8, g[1] & 255, g[2] >> 8, g[2] & 255];
  return null;
}
// Normalize to {family, value:BigInt, text} — IPv4-embedded IPv6 forms
// (mapped/NAT64/compat/6to4) classify and match CIDRs as their IPv4.
export function parseIp(ip) {
  const text = String(ip || "").trim().replace(/^\[|\]$/g, "");
  if (isIP(text) === 4) {
    const value = text.split(".").reduce(
      (n, part) => (n << 8n) + BigInt(Number(part)), 0n);
    return { family: 4, value, text };
  }
  if (isIP(text) === 6) {
    const g = ipv6Groups(text);
    if (!g) return null;
    const embedded = embeddedIpv4(g);
    if (embedded) {
      const value = embedded.reduce((n, part) => (n << 8n) + BigInt(part), 0n);
      return { family: 4, value, text };
    }
    const value = g.reduce((n, part) => (n << 16n) + BigInt(part), 0n);
    return { family: 6, value, text };
  }
  return null;
}
const inBlock = (parsed, base, prefix) => {
  const b = parseIp(base);
  if (!parsed || !b || parsed.family !== b.family) return false;
  const bits = parsed.family === 4 ? 32n : 128n;
  const shift = bits - BigInt(prefix);
  return (parsed.value >> shift) === (b.value >> shift);
};
const NON_PUBLIC_V4 = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
];
const NON_PUBLIC_V6 = [
  ["::", 128], ["::1", 128], ["64:ff9b::", 96], ["100::", 64],
  ["2001::", 32], ["2001:db8::", 32], ["2001:20::", 28],
  ["2002::", 16], ["3fff::", 20], ["5f00::", 16], ["fc00::", 7],
  ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
];
export function isNonPublicIp(ip) {
  const parsed = parseIp(ip);
  if (!parsed) return true;
  const blocks = parsed.family === 4 ? NON_PUBLIC_V4 : NON_PUBLIC_V6;
  return blocks.some(([base, prefix]) => inBlock(parsed, base, prefix));
}
export function isMetadataIp(ip) {
  const parsed = parseIp(ip);
  if (!parsed) return false;
  if (parsed.family === 4)
    return inBlock(parsed, "169.254.0.0", 16) ||
      parsed.value === parseIp("100.100.100.200").value;
  return inBlock(parsed, "fe80::", 10) ||
    parsed.value === parseIp("fd00:ec2::254").value;
}
// Private space an operator may opt into. Anything broader or public is
// rejected so the opt-in can never become "allow everything".
const OPT_IN_BLOCKS = [
  ["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16],
  ["127.0.0.0", 8], ["100.64.0.0", 10], ["::1", 128], ["fc00::", 7],
];
export function parseOutboundCidrs(value) {
  const entries = Array.isArray(value)
    ? value
    : String(value || "").split(",");
  const out = [];
  for (const raw of entries) {
    const text = String(raw || "").trim();
    if (!text) continue;
    const match = text.match(/^(.+)\/(\d{1,3})$/);
    const base = match && parseIp(match[1]);
    const prefix = match ? Number(match[2]) : NaN;
    const bits = base?.family === 4 ? 32 : 128;
    if (!base || !Number.isInteger(prefix) || prefix < 0 || prefix > bits)
      deny(`Invalid outbound private CIDR "${text}" — use e.g. 127.0.0.0/8 or 172.16.0.0/12`);
    const inside = OPT_IN_BLOCKS.some(([blockBase, blockPrefix]) =>
      base.family === parseIp(blockBase).family && prefix >= blockPrefix &&
      inBlock(base, blockBase, blockPrefix));
    if (!inside)
      deny(`Outbound private CIDR "${text}" is not wholly inside private space (10/8, 172.16/12, 192.168/16, 127/8, 100.64/10, ::1/128, fc00::/7); broader/public ranges are refused`);
    out.push({ base, prefix, text });
  }
  return out;
}
function cidrsFor({ env = process.env, allowPrivateCidrs = null } = {}) {
  const fromEnv = env ? parseOutboundCidrs(env.OUTBOUND_ALLOW_PRIVATE_CIDRS) : [];
  const extra = allowPrivateCidrs ? parseOutboundCidrs(allowPrivateCidrs) : [];
  return [...fromEnv, ...extra];
}
const ipInCidrs = (parsed, cidrs) =>
  cidrs.some(({ base, prefix }) =>
    parsed.family === base.family &&
    inBlock(parsed, base.text, prefix));
export function ipInOutboundCidrs(ip, { env = process.env,
  allowPrivateCidrs = null } = {}) {
  const parsed = parseIp(ip);
  return !!parsed && !isMetadataIp(ip) &&
    ipInCidrs(parsed, cidrsFor({ env, allowPrivateCidrs }));
}

// Resolve + validate a hostname; returns the pinned address to connect
// to. Every DNS answer must pass, so a mixed public/private answer set
// (rebinding) is refused outright.
export async function resolveOutboundAddress(hostname, {
  protocol = "https:", env = process.env, allowPrivateCidrs = null,
  resolve = lookup, label = "Outbound target", allowPlainHttp = false,
  signal = null,
} = {}) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (!host) deny(`${label} has no hostname`);
  if (host === "metadata.google.internal")
    deny(`${label} points at the cloud metadata service; refused`);
  const cidrs = cidrsFor({ env, allowPrivateCidrs });
  let addresses;
  if (isIP(host)) addresses = [host];
  else {
    const lookupPromise = resolve(host, { all: true, verbatim: true });
    const records = await (signal
      ? Promise.race([lookupPromise, new Promise((_, reject) => {
          if (signal.aborted) reject(signal.reason);
          else signal.addEventListener("abort",
            () => reject(signal.reason), { once: true });
        })])
      : lookupPromise)
      .catch((error) => {
        if (error?.name === "AbortError" || error?.name === "TimeoutError")
          throw error;
        throw Object.assign(
          Error(`DNS lookup failed for ${host}: ${error.code || error.message}`),
          { code: error.code, cause: { code: error.code } });
      });
    addresses = [...new Set((records || []).map((r) => r.address))];
  }
  if (!addresses.length) deny(`DNS lookup returned no addresses for ${host}`);
  let allOptedInPrivate = true;
  for (const address of addresses) {
    const parsed = parseIp(address);
    if (!parsed || isMetadataIp(address))
      deny(`${label} ${host} resolves to metadata/link-local address ${address}; always refused (SSRF guard)`);
    const optedIn = ipInCidrs(parsed, cidrs);
    if (isNonPublicIp(address) && !optedIn)
      deny(`${label} ${host} resolves to private/reserved address ${address}; refused (SSRF guard). ` +
        `For a deliberate local endpoint, set OUTBOUND_ALLOW_PRIVATE_CIDRS to its private CIDR, e.g. 127.0.0.0/8,::1/128,172.16.0.0/12`);
    if (!optedIn) allOptedInPrivate = false;
  }
  if ((host.endsWith(".local") || host.endsWith(".internal")) &&
      !allOptedInPrivate)
    deny(`${label} ${host} is a local/internal name outside the OUTBOUND_ALLOW_PRIVATE_CIDRS opt-in; refused (SSRF guard)`);
  if (protocol === "http:" && !allOptedInPrivate && !allowPlainHttp)
    deny(`${label} ${host} must use https; plain http is only allowed to a private endpoint inside OUTBOUND_ALLOW_PRIVATE_CIDRS`);
  if (protocol !== "https:" && protocol !== "http:")
    deny(`${label} must use http(s)`);
  const pinned = addresses.find((a) => isIP(a) === 4) || addresses[0];
  return { host, ip: pinned, addresses, privateOptedIn: allOptedInPrivate };
}

function normalizeHeaders(headers) {
  const out = {};
  if (!headers) return out;
  if (typeof headers.forEach === "function" && !Array.isArray(headers)) {
    headers.forEach((value, key) => { out[key] = value; });
    return out;
  }
  const entries = Array.isArray(headers) ? headers : Object.entries(headers);
  for (const [key, value] of entries)
    if (value !== undefined) out[String(key)] = String(value);
  return out;
}
function bodyBuffer(body) {
  if (body == null) return null;
  if (typeof body === "string") return Buffer.from(body);
  if (body instanceof URLSearchParams) return Buffer.from(body.toString());
  if (Buffer.isBuffer(body)) return body;
  if (body instanceof Uint8Array) return Buffer.from(body);
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  throw Error("pinnedFetch supports string/Buffer/URLSearchParams bodies only");
}

async function pinnedOnce(url, opts) {
  const { ip, host } = await resolveOutboundAddress(url.hostname, {
    protocol: url.protocol, env: opts.env,
    allowPrivateCidrs: opts.allowPrivateCidrs, resolve: opts.resolve,
    label: opts.label, allowPlainHttp: opts.allowPlainHttp,
    signal: opts.signal,
  });
  const secure = url.protocol === "https:";
  const body = bodyBuffer(opts.body);
  const headers = normalizeHeaders(opts.headers);
  for (const key of Object.keys(headers))
    if (["host", "content-length"].includes(key.toLowerCase()))
      delete headers[key];
  headers.host = url.host;
  const present = new Set(Object.keys(headers).map((k) => k.toLowerCase()));
  if (!present.has("user-agent")) headers["user-agent"] = "VirgoAI/1.0";
  if (!present.has("accept")) headers.accept = "*/*";
  if (opts.body instanceof URLSearchParams && !present.has("content-type"))
    headers["content-type"] = "application/x-www-form-urlencoded;charset=UTF-8";
  if (body) headers["content-length"] = String(body.length);
  return await new Promise((resolvePromise, rejectPromise) => {
    let settled = false;
    const fail = (error) => { if (!settled) { settled = true; rejectPromise(error); } };
    const req = (secure ? https : http).request({
      host: ip,
      port: url.port ? Number(url.port) : (secure ? 443 : 80),
      path: url.pathname + url.search,
      method: opts.method || "GET",
      headers,
      agent: false,
      servername: secure && !isIP(host) ? host : undefined,
      rejectUnauthorized: true,
    }, (resp) => {
      if (!settled) { settled = true; resolvePromise(resp); }
    });
    const onAbort = () => {
      const reason = opts.signal?.reason;
      const error = Object.assign(
        Error(reason?.message || "The operation was aborted"),
        { name: reason?.name || "AbortError" });
      req.destroy(error);
      fail(error);
    };
    if (opts.signal) {
      if (opts.signal.aborted) { onAbort(); return; }
      opts.signal.addEventListener("abort", onAbort, { once: true });
      req.once("close", () =>
        opts.signal.removeEventListener("abort", onAbort));
    }
    req.once("error", (error) => {
      if (error?.name === "AbortError" || error?.name === "TimeoutError")
        return fail(error);
      fail(Object.assign(Error(error.message || "Connection failed"), {
        name: error.name || "Error", code: error.code,
        cause: { code: error.code },
      }));
    });
    if (body) req.write(body);
    req.end();
  });
}

function toResponse(resp, { method, maxBodyBytes, cleanup, signal }) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(resp.headers)) {
    if (Array.isArray(value)) for (const v of value) headers.append(key, v);
    else if (value !== undefined) headers.set(key, value);
  }
  const noBody = method === "HEAD" ||
    [204, 205, 304].includes(resp.statusCode);
  if (noBody) {
    resp.destroy();
    cleanup();
    return new Response(null, {
      status: resp.statusCode, statusText: resp.statusMessage, headers });
  }
  // Decompress like fetch would; the cap counts decompressed bytes.
  let source = resp;
  const encoding = String(resp.headers["content-encoding"] || "").toLowerCase();
  const decoder = encoding === "gzip" ? createGunzip()
    : encoding === "deflate" ? createInflate()
    : encoding === "br" ? createBrotliDecompress() : null;
  if (decoder) {
    headers.delete("content-encoding");
    headers.delete("content-length");
    source = resp.pipe(decoder);
  }
  const onAbort = () => {
    const reason = signal?.reason;
    resp.destroy(Object.assign(
      Error(reason?.message || "The operation was aborted"),
      { name: reason?.name || "AbortError" }));
  };
  if (signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  const done = () => {
    signal?.removeEventListener("abort", onAbort);
    cleanup();
  };
  let size = 0;
  const capped = new TransformStream({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (maxBodyBytes != null && size > maxBodyBytes) {
        resp.destroy();
        done();
        controller.error(Object.assign(
          Error(`Outbound response exceeded ${maxBodyBytes} byte cap`),
          { status: 502, public: true }));
        return;
      }
      controller.enqueue(chunk);
    },
    flush() { done(); },
    cancel() { resp.destroy(); done(); },
  });
  const stream = Readable.toWeb(source).pipeThrough(capped);
  return new Response(stream, {
    status: resp.statusCode, statusText: resp.statusMessage, headers });
}

// Fetch-compatible pinned request. Options beyond fetch's:
// {timeoutMs, maxBodyBytes, env, allowPrivateCidrs, resolve, label,
//  maxRedirects}. redirect defaults to "error".
export async function pinnedFetch(input, opts = {}) {
  let url;
  try { url = new URL(String(input)); }
  catch { deny("Outbound target is not a valid URL"); }
  if (url.username || url.password)
    deny("Outbound target URL must not carry embedded credentials");
  const timeoutMs = opts.timeoutMs ?? 15000;
  const controller = new AbortController();
  const timer = timeoutMs > 0
    ? setTimeout(() => controller.abort(Object.assign(
        Error(`Outbound request timed out after ${timeoutMs}ms`),
        { name: "TimeoutError" })), timeoutMs)
    : null;
  timer?.unref?.();
  const signal = opts.signal
    ? AbortSignal.any([opts.signal, controller.signal])
    : controller.signal;
  const cleanup = () => { if (timer) clearTimeout(timer); };
  const redirectMode = opts.redirect || "error";
  const maxRedirects = opts.maxRedirects ?? 5;
  let method = (opts.method || "GET").toUpperCase();
  let headers = normalizeHeaders(opts.headers);
  let body = opts.body;
  try {
    for (let hop = 0; ; hop++) {
      const resp = await pinnedOnce(url, {
        ...opts, method, headers, body, signal });
      const location = resp.headers.location;
      const isRedirect = [301, 302, 303, 307, 308].includes(resp.statusCode) &&
        location;
      if (!isRedirect || redirectMode === "manual")
        return toResponse(resp, {
          method, maxBodyBytes: opts.maxBodyBytes, cleanup, signal });
      resp.destroy();
      if (redirectMode !== "follow")
        throw Object.assign(
          Error(`Redirect refused (${resp.statusCode}) for outbound target ${url.host}`),
          { status: 502, public: true });
      if (hop >= maxRedirects)
        throw Object.assign(Error("Too many redirects for outbound target"),
          { status: 502, public: true });
      const next = new URL(location, url);
      if (next.username || next.password)
        deny("Redirect target URL must not carry embedded credentials");
      if (next.origin !== url.origin)
        headers = Object.fromEntries(Object.entries(headers).filter(
          ([key]) => !SENSITIVE_HEADERS.has(key.toLowerCase())));
      if (resp.statusCode === 303 ||
          ([301, 302].includes(resp.statusCode) && method === "POST")) {
        method = "GET";
        body = undefined;
        headers = Object.fromEntries(Object.entries(headers).filter(
          ([key]) => !["content-type", "content-length"]
            .includes(key.toLowerCase())));
      }
      url = next;
    }
  } catch (error) {
    cleanup();
    throw error;
  }
}
