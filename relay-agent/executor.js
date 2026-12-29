// Real fixed-profile executor for the Virgo LAN relay agent.
//
// Every profile is a bounded, read-only network read against the single
// operator-allowlisted target in the job: SNMPv2c GET/GETNEXT walks,
// HTTPS health (pinned IP + TLS SNI/Host), TCP banner (send nothing),
// DNS records, and a device-inventory composite. There is no shell, no
// arbitrary URL/argv/proxy and no write of any kind. Credentials come
// from the agent's own environment only — a job payload carrying a
// credential-shaped field is refused before anything is contacted.
import dgram from "node:dgram";
import net from "node:net";
import tls from "node:tls";
import dns from "node:dns/promises";
import { Resolver } from "node:dns/promises";
import { readFileSync } from "node:fs";
import { randomInt } from "node:crypto";

export const PROFILES = ["snmp-system", "snmp-interfaces", "https-health",
  "tcp-service-banner", "dns-records", "device-inventory"];

const FORBIDDEN = ["command", "shell", "argv", "script", "url", "proxy",
  "exec", "cmd", "community", "password", "passwd", "secret", "token",
  "credential", "credentials", "authorization", "api_key", "apikey"];
const SECRET_RE = /(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|passwd|secret|bearer|community)\s*[:=]?\s*["']?[^\s"',;]{4,}|virgo_(?:relay|canary|pf|mcp|og|ff|sh)_[A-Za-z0-9_-]{8,}|[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
export function redactText(v, max = 500) {
  return String(v ?? "").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, " ")
    .trim().slice(0, max).replace(SECRET_RE, "[redacted]");
}
const clamp = (v, lo, hi, dflt) => {
  const n = Number(v); return Number.isFinite(n) && n > 0
    ? Math.min(hi, Math.max(lo, Math.floor(n))) : dflt;
};
// Link-local and cloud-metadata addresses are refused unconditionally:
// no operator CIDR, lab flag or DNS answer may point a profile (above
// all the SNMP community) at them. Covers 169.254.0.0/16, fe80::/10,
// the IPv6 metadata address fd00:ec2::254 and IPv4-mapped forms.
export function isBlockedAddress(value) {
  const v = String(value || "").trim().toLowerCase()
    .replace(/^\[|\]$/g, "").split("%")[0];
  if (/^169\.254\./.test(v)) return true;
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isBlockedAddress(mapped[1]);
  const mappedHex = v.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    return hi >> 8 === 169 && (hi & 255) === 254;
  }
  if (!v.includes(":")) return false;
  const [left, right] = v.split("::");
  const l = left ? left.split(":").filter(Boolean) : [];
  const r = right ? right.split(":").filter(Boolean) : [];
  const groups = v.includes("::")
    ? [...l, ...Array(Math.max(0, 8 - l.length - r.length)).fill("0"), ...r]
    : l;
  if (groups.length !== 8) return true; // unparseable IPv6: fail closed
  const g = groups.map((x) => parseInt(x, 16));
  if (g.some(Number.isNaN)) return true;
  if (g[0] >= 0xfe80 && g[0] <= 0xfebf) return true;
  return g[0] === 0xfd00 && g[1] === 0x0ec2 &&
    g.slice(2, 7).every((x) => x === 0) && g[7] === 0x254;
}
const oidCmp = (a, b) => {
  const pa = String(a).split(".").map(Number);
  const pb = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++)
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};
const abortError = () => Object.assign(
  Error("Relay job cancelled at its deadline"), { name: "AbortError" });
const throwIfAborted = (ctx) => { if (ctx?.signal?.aborted) throw abortError(); };
const remainingMs = (cfg, ctx) => ctx?.deadline
  ? Math.max(1, Math.min(cfg.timeoutMs, ctx.deadline - Date.now()))
  : cfg.timeoutMs;

// Operator policy lists are parsed strictly: a typo must fail closed at
// startup, never silently shrink (or empty) the allowlist.
function parseAllowedPorts(raw) {
  const parts = String(raw || "").split(",").map((x) => x.trim())
    .filter(Boolean);
  const ports = parts.map((x) => (/^\d{1,5}$/.test(x) ? Number(x) : NaN));
  if (ports.some((x) => !Number.isInteger(x) || x < 1 || x > 65535))
    throw Error("RELAY_ALLOWED_PORTS must be comma-separated ports 1-65535");
  return [...new Set(ports)];
}
function parseAllowedCidrs(raw) {
  const cidrs = String(raw || "").split(",").map((x) => x.trim())
    .filter(Boolean);
  for (const cidr of cidrs) {
    const [network, bits] = cidr.split("/");
    if (!net.isIPv4(network || "") || !/^\d{1,2}$/.test(bits || "") ||
        Number(bits) > 32)
      throw Error(`RELAY_ALLOWED_CIDRS entry "${cidr}" is not an IPv4 CIDR`);
  }
  return cidrs;
}

// Executor settings come from the agent environment, never the job.
// RELAY_EXECUTOR=stub is the ONLY way to get simulated results; the
// default is real reads. The SNMP community is read from the env var
// named by RELAY_SNMP_COMMUNITY_REF (default RELAY_SNMP_COMMUNITY),
// falling back to the well-known read-only "public".
export function executorConfig(env = process.env) {
  const mode = String(env.RELAY_EXECUTOR || "real").trim().toLowerCase();
  if (!["real", "stub"].includes(mode))
    throw Error("RELAY_EXECUTOR must be \"real\" (default) or \"stub\"");
  const ref = String(env.RELAY_SNMP_COMMUNITY_REF || "RELAY_SNMP_COMMUNITY")
    .trim();
  if (!/^[A-Z][A-Z0-9_]*$/.test(ref))
    throw Error("RELAY_SNMP_COMMUNITY_REF must name an environment variable");
  const healthPath = String(env.RELAY_HTTPS_HEALTH_PATH || "/").trim();
  if (!healthPath.startsWith("/") || /[\s\\]/.test(healthPath) ||
      healthPath.includes("://"))
    throw Error("RELAY_HTTPS_HEALTH_PATH must be a fixed path like /healthz");
  const dnsServer = String(env.RELAY_DNS_SERVER || "").trim();
  if (dnsServer && !/^[a-z0-9._-]+(:\d{1,5})?$/i.test(dnsServer))
    throw Error("RELAY_DNS_SERVER must be host or host:port");
  return {
    mode,
    timeoutMs: clamp(env.RELAY_JOB_TIMEOUT_MS, 1000, 60000, 15000),
    maxInterfaces: clamp(env.RELAY_MAX_INTERFACES, 1, 128, 64),
    snmpCommunity: String(env[ref] || ""),
    snmpCommunityRef: ref,
    httpsHealthPath: healthPath,
    httpsAllowSelfSigned: env.RELAY_HTTPS_ALLOW_SELF_SIGNED === "1",
    httpsCa: env.RELAY_HTTPS_CA_FILE
      ? readFileSync(String(env.RELAY_HTTPS_CA_FILE)) : undefined,
    dnsServer,
    allowAnyLan: env.RELAY_ALLOW_ANY_LAN === "1",
    allowedCidrs: parseAllowedCidrs(env.RELAY_ALLOWED_CIDRS),
    allowedPorts: parseAllowedPorts(env.RELAY_ALLOWED_PORTS),
  };
}

export function assertJob(job, config = null) {
  if (!job || typeof job !== "object") throw Error("No job");
  for (const bag of [job, job.target || {}])
    for (const key of FORBIDDEN)
      if (bag[key] !== undefined && String(bag[key]).trim() !== "")
        throw Error(`Refusing job with "${key}": fixed read profiles only, ` +
          "credentials come from the agent environment");
  if (!PROFILES.includes(job.profile))
    throw Error(`Unknown profile ${job.profile}`);
  const host = String(job.target?.host || "");
  if (!/^[a-z0-9._-]+$/i.test(host) && !net.isIP(host))
    throw Error("Invalid target host");
  const port = Number(job.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("Invalid target port");
  if (!job.nonce) throw Error("Job nonce is required");
  const cidr = String(job.target?.cidr || "");
  if (cidr && net.isIPv4(host) && !ipInCidr(host, cidr))
    throw Error(`Target ${host} is outside its allowed CIDR ${cidr}`);
  if (isBlockedAddress(host))
    throw Error("Link-local/metadata targets are always refused");
  if (config) {
    // Both halves of operator policy are mandatory in real mode: the
    // CIDRs bound where profiles may go, the ports bound what they may
    // speak (an SNMP community must never reach an arbitrary LAN port).
    // Only the isolated-lab flag waives them, and never the metadata
    // block above.
    const lab = config.allowAnyLan ?? process.env.RELAY_ALLOW_ANY_LAN === "1";
    if (!lab && !config.allowedCidrs?.length)
      throw Error("RELAY_ALLOWED_CIDRS must list operator-approved LAN CIDRs (or RELAY_ALLOW_ANY_LAN=1 for an isolated lab)");
    if (!lab && !config.allowedPorts?.length)
      throw Error("RELAY_ALLOWED_PORTS must list operator-approved ports (e.g. 161,443,53; or RELAY_ALLOW_ANY_LAN=1 for an isolated lab)");
    if (config.allowedCidrs?.length && net.isIPv4(host) &&
        !config.allowedCidrs.some((c) => ipInCidr(host, c)))
      throw Error(`Target ${host} is outside operator RELAY_ALLOWED_CIDRS`);
    if (config.allowedPorts?.length && !config.allowedPorts.includes(port))
      throw Error(`Port ${port} is outside operator RELAY_ALLOWED_PORTS`);
    if (job.profile.startsWith("snmp-") && !config.snmpCommunity)
      throw Error("SNMP community is not configured on the relay agent");
  }
  return job;
}

export function parseIpv4(v) {
  const parts = String(v || "").trim().split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  if (nums.some((n) => !Number.isInteger(n) || n > 255)) return null;
  return nums.reduce((a, n) => (a * 256 + n) >>> 0, 0);
}
export function ipInCidr(ip, cidr) {
  const base = parseIpv4(ip); if (base === null) return false;
  const [netPart, bitsRaw] = String(cidr || "").split("/");
  const network = parseIpv4(netPart), bits = Number(bitsRaw);
  if (network === null || !Number.isInteger(bits) || bits < 0 || bits > 32)
    return false;
  if (bits === 0) return true;
  const mask = (0xffffffff << (32 - bits)) >>> 0;
  return (base & mask) === (network & mask);
}

// Resolve the allowlisted host once and pin the connection to a
// validated address. When a CIDR is set every resolved address must sit
// inside it, so a rebound hostname cannot escape the allowlist.
export async function resolvePinned(job, lookup = dns.lookup, config = null,
  ctx = null) {
  throwIfAborted(ctx);
  const host = job.target.host, cidr = String(job.target.cidr || "");
  let addresses;
  if (net.isIP(host)) addresses = [{ address: host, family: net.isIPv6(host) ? 6 : 4 }];
  else {
    // dns.lookup cannot be cancelled; race it against the deadline so
    // the profile unwinds on time (no socket is opened afterwards —
    // throwIfAborted below gates every caller).
    const pending = lookup(host, { all: true, verbatim: true })
      .catch((e) => { throw Error(`DNS lookup for ${host} failed: ${e.code || e.message}`); });
    addresses = ctx?.signal ? await Promise.race([pending,
      new Promise((_, reject) => ctx.signal.addEventListener(
        "abort", () => reject(abortError()), { once: true }))])
      : await pending;
  }
  throwIfAborted(ctx);
  if (!addresses.length) throw Error(`DNS lookup for ${host} returned no address`);
  for (const a of addresses)
    if (isBlockedAddress(a.address))
      throw Error("Link-local/metadata targets are always refused");
  if (config?.allowedCidrs?.length) {
    const v4 = addresses.filter((a) => a.family === 4);
    if (!v4.length || v4.some((a) =>
      !config.allowedCidrs.some((c) => ipInCidr(a.address, c))))
      throw Error(`Resolved address for ${host} is outside operator RELAY_ALLOWED_CIDRS`);
    return v4[0].address;
  }
  if (cidr) {
    const v4 = addresses.filter((a) => a.family === 4);
    if (!v4.length || v4.some((a) => !ipInCidr(a.address, cidr)))
      throw Error(`Resolved address for ${host} is outside allowed CIDR ${cidr}`);
    return v4[0].address;
  }
  return addresses[0].address;
}

// --- Minimal SNMPv2c BER (read-only GET / GETNEXT) -------------------
function berLen(n) {
  if (n < 128) return Buffer.from([n]);
  const b = []; while (n) { b.unshift(n & 255); n >>= 8; }
  return Buffer.from([128 | b.length, ...b]);
}
function tlv(tag, val) {
  return Buffer.concat([Buffer.from([tag]), berLen(val.length), val]);
}
function berInt(n) {
  let b = []; do { b.unshift(n & 255); n >>= 8; } while (n);
  if (b[0] & 128) b.unshift(0);
  return tlv(2, Buffer.from(b));
}
function berOid(oid) {
  const p = oid.split(".").map(Number);
  const out = [p[0] * 40 + p[1]];
  for (const v of p.slice(2)) {
    const stack = [v & 127]; let x = v >> 7;
    while (x) { stack.unshift((x & 127) | 128); x >>= 7; }
    out.push(...stack);
  }
  return tlv(6, Buffer.from(out));
}
function berValue(v) {
  if (v === null || v === undefined) return Buffer.from([5, 0]);
  if (typeof v === "number") return berInt(v);
  if (v && typeof v === "object" && v.timeticks !== undefined) {
    let n = v.timeticks; const b = [];
    do { b.unshift(n & 255); n >>= 8; } while (n);
    if (b[0] & 128) b.unshift(0);
    return tlv(0x43, Buffer.from(b));
  }
  return tlv(4, Buffer.from(String(v)));
}
// Builds a request (value-less varbinds) or, for test fixtures, a
// response when varbinds carry values.
export function snmpPacket({ community, requestId = 1, pduTag = 0xa0,
  varbinds = [] }) {
  const vars = tlv(0x30, Buffer.concat(varbinds.map((vb) =>
    tlv(0x30, Buffer.concat([berOid(vb.oid), berValue(vb.value)])))));
  const pdu = tlv(pduTag, Buffer.concat(
    [berInt(requestId), berInt(0), berInt(0), vars]));
  return tlv(0x30, Buffer.concat(
    [berInt(1), tlv(4, Buffer.from(community)), pdu]));
}
function readTlv(buf, off) {
  if (off + 2 > buf.length) throw Error("Truncated SNMP packet");
  const tag = buf[off]; let len = buf[off + 1], head = 2;
  if (len & 128) {
    const n = len & 127; len = 0;
    if (n > 4 || off + 2 + n > buf.length) throw Error("Bad SNMP length");
    for (let i = 0; i < n; i++) len = (len << 8) | buf[off + 2 + i];
    head = 2 + n;
  }
  if (off + head + len > buf.length) throw Error("Truncated SNMP value");
  return { tag, value: buf.subarray(off + head, off + head + len),
    next: off + head + len };
}
export function parseSnmpResponse(buf) {
  const top = readTlv(buf, 0); let off = 0;
  const versionTlv = readTlv(top.value, off); off = versionTlv.next;
  const community = readTlv(top.value, off); off = community.next;
  const pdu = readTlv(top.value, off);
  let p = 0;
  const rid = readTlv(pdu.value, p); p = rid.next;
  const errStatus = readTlv(pdu.value, p); p = errStatus.next;
  p = readTlv(pdu.value, p).next;                    // error index
  const list = readTlv(pdu.value, p);
  const out = []; let q = 0;
  while (q < list.value.length) {
    const vb = readTlv(list.value, q); q = vb.next;
    const oidT = readTlv(vb.value, 0), val = readTlv(vb.value, oidT.next);
    const bytes = [...oidT.value];
    const oid = [Math.floor(bytes[0] / 40), bytes[0] % 40];
    let cur = 0;
    for (const b of bytes.slice(1)) {
      cur = (cur << 7) | (b & 127);
      if (!(b & 128)) { oid.push(cur); cur = 0; }
    }
    let value;
    if (val.tag === 4) {
      const printable = val.value.length &&
        [...val.value].every((b) => b >= 9 && b < 127);
      value = printable ? val.value.toString("utf8")
        : [...val.value].map((b) => b.toString(16).padStart(2, "0")).join(":");
    } else if (val.tag === 0x40) value = [...val.value].join(".");
    else if ([2, 0x41, 0x42, 0x43, 0x46].includes(val.tag)) {
      value = 0; for (const b of val.value) value = value * 256 + b;
    } else if ([5, 0x80, 0x81, 0x82].includes(val.tag)) value = null;
    else if (val.tag === 6) {
      const b2 = [...val.value];
      const parts = [Math.floor(b2[0] / 40), b2[0] % 40]; let c = 0;
      for (const b of b2.slice(1)) {
        c = (c << 7) | (b & 127);
        if (!(b & 128)) { parts.push(c); c = 0; }
      }
      value = parts.join(".");
    } else value = val.value.toString("hex");
    out.push({ oid: oid.join("."), value });
  }
  const err = errStatus.value.length
    ? errStatus.value.reduce((a, b) => a * 256 + b, 0) : 0;
  return { version: versionTlv.value.length
      ? versionTlv.value.reduce((a, b) => a * 256 + b, 0) : -1,
    community: community.value.toString("utf8"), errorStatus: err,
    pduTag: pdu.tag,
    requestId: rid.value.reduce((a, b) => a * 256 + b, 0), values: out };
}

// A response is accepted only if it is a v2c GetResponse carrying the
// exact community, the unpredictable request id and varbinds that
// answer the request (GET: same OIDs in order; GETNEXT: one OID past
// the cursor, or the cursor itself with an exception value). Anything
// else is ignored until the read deadline, so a spoofed datagram can
// neither inject data nor abort the job early.
export function verifySnmpResponse(parsed, { community, requestId,
  pduTag, oids }) {
  if (!parsed || parsed.version !== 1 || parsed.pduTag !== 0xa2 ||
      parsed.community !== community ||
      parsed.requestId !== requestId ||
      !Array.isArray(parsed.values) ||
      parsed.values.length !== oids.length) return false;
  if (pduTag === 0xa0)
    return parsed.values.every((v, i) => v.oid === oids[i]);
  if (pduTag === 0xa1) {
    const v = parsed.values[0];
    return oidCmp(v.oid, oids[0]) > 0 ||
      (v.oid === oids[0] && v.value === null);
  }
  return false;
}
// One connected UDP socket per job, reused for every GET/GETNEXT.
// Connected UDP means the kernel only delivers datagrams from the
// pinned target peer; verifySnmpResponse checks the rest.
function snmpSession(ip, port, community, timeoutMs, ctx = null) {
  const socket = dgram.createSocket(net.isIPv6(ip) ? "udp6" : "udp4");
  let pending = null, connected = null, closed = false;
  socket.on("message", (msg, rinfo) => {
    if (!pending || rinfo.address !== ip || rinfo.port !== port) return;
    let parsed;
    try { parsed = parseSnmpResponse(msg); } catch { return; }
    if (!verifySnmpResponse(parsed, { community, ...pending })) return;
    const { resolve, reject, timer } = pending; pending = null;
    clearTimeout(timer);
    if (parsed.errorStatus)
      reject(Error(`SNMP error status ${parsed.errorStatus}`));
    else resolve(parsed.values);
  });
  socket.on("error", (e) => {
    if (!pending) return;
    const { reject, timer } = pending; pending = null;
    clearTimeout(timer);
    reject(Error(`SNMP socket failed: ${e.code || e.message}`));
  });
  const onAbort = () => {
    closed = true;
    if (pending) {
      const { reject, timer } = pending; pending = null;
      clearTimeout(timer); reject(abortError());
    }
    try { socket.close(); } catch {}
  };
  if (ctx?.signal?.aborted) onAbort();
  else ctx?.signal?.addEventListener("abort", onAbort, { once: true });
  const ensureConnected = () => connected ||= new Promise((resolve) =>
    socket.connect(port, ip, resolve));
  return {
    async exchange(oids, pduTag) {
      if (closed) throw Error("SNMP session closed");
      throwIfAborted(ctx);
      await ensureConnected();
      throwIfAborted(ctx);
      const requestId = randomInt(1, 2147483647);
      const packet = snmpPacket({ community, requestId, pduTag,
        varbinds: oids.map((oid) => ({ oid })) });
      return new Promise((resolve, reject) => {
        const waitMs = ctx ? remainingMs({ timeoutMs }, ctx) : timeoutMs;
        const timer = setTimeout(() => {
          pending = null;
          reject(Error(`SNMP read timed out after ${timeoutMs}ms`));
        }, waitMs);
        pending = { requestId, pduTag, oids, resolve, reject, timer };
        socket.send(packet, (e) => {
          if (e && pending?.requestId === requestId) {
            pending = null; clearTimeout(timer);
            reject(Error(`SNMP send failed: ${e.code || e.message}`));
          }
        });
      });
    },
    async walk(baseOid, max) {
      const rows = []; let cursor = baseOid;
      for (let i = 0; i < max; i++) {
        const values = await this.exchange([cursor], 0xa1);
        const v = values[0];
        if (!v || v.value === null ||
            !(v.oid === baseOid || v.oid.startsWith(baseOid + "."))) break;
        // Monotonic guard: a misbehaving agent must not loop the walk.
        if (rows.length && oidCmp(v.oid, cursor) <= 0) break;
        rows.push({ index: v.oid.slice(baseOid.length + 1), value: v.value });
        if (v.oid === cursor) break;
        cursor = v.oid;
      }
      return rows;
    },
    close() { closed = true;
      ctx?.signal?.removeEventListener("abort", onAbort);
      try { socket.close(); } catch {} },
  };
}

const SYS_OIDS = {
  sysDescr: "1.3.6.1.2.1.1.1.0", sysObjectID: "1.3.6.1.2.1.1.2.0",
  sysUpTime: "1.3.6.1.2.1.1.3.0", sysContact: "1.3.6.1.2.1.1.4.0",
  sysName: "1.3.6.1.2.1.1.5.0", sysLocation: "1.3.6.1.2.1.1.6.0",
  ifNumber: "1.3.6.1.2.1.2.1.0",
};
const IF_OIDS = {
  descr: "1.3.6.1.2.1.2.2.1.2", type: "1.3.6.1.2.1.2.2.1.3",
  mtu: "1.3.6.1.2.1.2.2.1.4", speed: "1.3.6.1.2.1.2.2.1.5",
  physAddress: "1.3.6.1.2.1.2.2.1.6", adminStatus: "1.3.6.1.2.1.2.2.1.7",
  operStatus: "1.3.6.1.2.1.2.2.1.8",
};
const uptimeText = (ticks) => {
  if (typeof ticks !== "number") return "";
  const s = Math.floor(ticks / 100);
  return `${Math.floor(s / 86400)}d ${Math.floor(s % 86400 / 3600)}h ` +
    `${Math.floor(s % 3600 / 60)}m`;
};

function baseResult(job, summary, assets, events) {
  return { simulated: false, executor: "real", proof: "live-read",
    summary: redactText(summary), assets, events };
}
function deviceAsset(job, ip, status, note, name) {
  return { external_id: job.target.host,
    name: redactText(name || job.target.name || job.target.host, 240),
    kind: "network-device", address: ip, status,
    note: redactText(note, 300) };
}
function doneEvent(job, severity, title, summary) {
  return { external_id: `relay-job-${job.id}`, severity,
    title: redactText(title, 240), summary: redactText(summary) };
}

async function snmpSystem(job, cfg, ip, session, ctx = null) {
  const own = session || snmpSession(ip, job.port, cfg.snmpCommunity,
    cfg.timeoutMs, ctx);
  try {
  const values = await own.exchange(Object.values(SYS_OIDS), 0xa0);
  const byOid = Object.fromEntries(values.map((v) => [v.oid, v.value]));
  const get = (k) => byOid[SYS_OIDS[k]];
  const name = redactText(get("sysName") || job.target.name || job.target.host, 120);
  const facts = [
    get("sysDescr") && `sysDescr: ${redactText(get("sysDescr"), 200)}`,
    get("sysObjectID") && `sysObjectID: ${get("sysObjectID")}`,
    get("sysUpTime") !== undefined && get("sysUpTime") !== null &&
      `uptime: ${uptimeText(get("sysUpTime"))}`,
    get("sysLocation") && `location: ${redactText(get("sysLocation"), 80)}`,
    get("ifNumber") !== undefined && get("ifNumber") !== null &&
      `interfaces: ${get("ifNumber")}`,
  ].filter(Boolean).join(" · ");
  return baseResult(job,
    `SNMP system read of ${job.target.host} (${ip}) — ${name}`,
    [deviceAsset(job, ip, "up", facts, name)],
    [doneEvent(job, "info", `Relay snmp-system completed (live read)`,
      `${name} ${ip}:${job.port} answered SNMPv2c GET. ${facts}`)]);
  } finally { if (!session) own.close(); }
}

async function snmpInterfaces(job, cfg, ip, session, ctx = null) {
  const own = session || snmpSession(ip, job.port, cfg.snmpCommunity,
    cfg.timeoutMs, ctx);
  try {
  const tables = {};
  for (const [key, oid] of Object.entries(IF_OIDS))
    tables[key] = await own.walk(oid, cfg.maxInterfaces)
      .catch((e) => { if (ctx?.signal?.aborted) throw e; return []; });
  const byIndex = new Map();
  for (const [key, rows] of Object.entries(tables))
    for (const row of rows) {
      if (!byIndex.has(row.index)) byIndex.set(row.index, { index: row.index });
      byIndex.get(row.index)[key] = row.value;
    }
  const ifaces = [...byIndex.values()]
    .sort((a, b) => Number(a.index) - Number(b.index))
    .slice(0, cfg.maxInterfaces);
  if (!ifaces.length)
    throw Error("SNMP interface walk returned no interfaces");
  const up = ifaces.filter((i) => i.operStatus === 1).length;
  const assets = [deviceAsset(job, ip, up ? "up" : "down",
    `${ifaces.length} interface(s) walked (cap ${cfg.maxInterfaces}), ${up} up`)];
  for (const i of ifaces)
    assets.push({
      external_id: `${job.target.host}/if${i.index}`,
      name: redactText(i.descr || `if${i.index}`, 120),
      kind: "network-interface", address: ip,
      status: i.operStatus === 1 ? "up" : i.operStatus === 2 ? "down" : "unknown",
      note: redactText([
        i.physAddress && `mac ${i.physAddress}`,
        i.speed && `speed ${Math.round(i.speed / 1e6)} Mbps`,
        i.mtu && `mtu ${i.mtu}`,
        `admin ${i.adminStatus === 1 ? "up" : "down"}`,
      ].filter(Boolean).join(" · "), 300),
    });
  return baseResult(job,
    `SNMP interface walk of ${job.target.host} (${ip}) — ` +
    `${ifaces.length} interface(s), ${up} up`,
    assets,
    [doneEvent(job, up ? "info" : "medium",
      "Relay snmp-interfaces completed (live read)",
      `${job.target.host}:${job.port} walk found ${ifaces.length} ` +
      `interface(s), ${up} oper-up (bounded at ${cfg.maxInterfaces}).`)]);
  } finally { if (!session) own.close(); }
}

function httpsHealth(job, cfg, ip, ctx = null) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn, v) => { if (!settled) { settled = true;
      ctx?.signal?.removeEventListener("abort", onAbort); fn(v); } };
    resolve = ((orig) => (v) => done(orig, v))(resolve);
    reject = ((orig) => (v) => done(orig, v))(reject);
    const onAbort = () => { socket.destroy(); reject(abortError()); };
    const started = Date.now();
    const host = job.target.host;
    const socket = tls.connect({
      host: ip, port: job.port,
      servername: net.isIP(host) ? undefined : host,
      rejectUnauthorized: !cfg.httpsAllowSelfSigned,
      ca: cfg.httpsCa, timeout: remainingMs(cfg, ctx),
    }, () => {
      const cert = socket.getPeerCertificate();
      const req = `GET ${cfg.httpsHealthPath} HTTP/1.1\r\n` +
        `Host: ${net.isIPv6(host) ? `[${host}]` : host}\r\n` +
        "User-Agent: virgo-relay-agent\r\n" +
        "Accept: */*\r\nConnection: close\r\n\r\n";
      socket.write(req);
      let buf = Buffer.alloc(0);
      socket.on("data", (chunk) => {
        if (buf.length < 65536) buf = Buffer.concat([buf, chunk]);
        if (buf.length >= 65536) socket.end();
      });
      socket.on("end", () => finish(cert, buf));
      socket.on("error", (e) => reject(Error(
        `HTTPS read failed: ${e.code || e.message}`)));
      function finish(certInfo, data) {
        const text = data.toString("latin1");
        const status = Number((text.match(/^HTTP\/[\d.]+ (\d{3})/) || [])[1]);
        if (!status) return reject(Error("HTTPS endpoint returned no HTTP status"));
        const headers = {};
        for (const line of text.split("\r\n").slice(1, 40)) {
          const m = line.match(/^([\w-]+):\s*(.*)$/);
          if (m && ["server", "content-type", "location"]
              .includes(m[1].toLowerCase()))
            headers[m[1].toLowerCase()] = redactText(m[2], 160);
          if (!line) break;
        }
        const latency = Date.now() - started;
        const daysLeft = certInfo?.valid_to
          ? Math.floor((new Date(certInfo.valid_to) - Date.now()) / 86400000)
          : null;
        const healthy = status >= 200 && status < 400;
        const facts = [
          `HTTP ${status} in ${latency}ms`,
          `TLS ${socket.getProtocol() || "?"}`,
          certInfo?.subject?.CN &&
            `cert CN ${redactText(certInfo.subject.CN, 80)}`,
          daysLeft !== null && `cert expires in ${daysLeft}d`,
          cfg.httpsAllowSelfSigned && "self-signed explicitly allowed",
          headers.server && `server ${headers.server}`,
        ].filter(Boolean).join(" · ");
        resolve(baseResult(job,
          `HTTPS health of ${host} (${ip}:${job.port}${cfg.httpsHealthPath}) — HTTP ${status}`,
          [deviceAsset(job, ip, healthy ? "up" : "degraded", facts)],
          [doneEvent(job, healthy ? "info" : "medium",
            "Relay https-health completed (live read)",
            `${host}:${job.port} ${facts}. Redirects are reported, not followed.`) ]));
      }
    });
    if (ctx?.signal?.aborted) onAbort();
    else ctx?.signal?.addEventListener("abort", onAbort, { once: true });
    socket.once("timeout", () => {
      socket.destroy();
      reject(Error(`HTTPS health timed out after ${cfg.timeoutMs}ms`));
    });
    socket.once("error", (e) => reject(Error(
      `HTTPS connect/TLS failed: ${e.code || e.message}`)));
  });
}

function tcpBanner(job, cfg, ip, ctx = null) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const socket = net.connect({ host: ip, port: job.port });
    let buf = Buffer.alloc(0), settled = false, greetTimer = null;
    const onAbort = () => {
      if (settled) return; settled = true;
      clearTimeout(greetTimer); socket.destroy(); reject(abortError());
    };
    if (ctx?.signal?.aborted) onAbort();
    else ctx?.signal?.addEventListener("abort", onAbort, { once: true });
    const finish = () => {
      if (settled) return; settled = true;
      clearTimeout(greetTimer);
      ctx?.signal?.removeEventListener("abort", onAbort);
      socket.destroy();
      const banner = redactText(buf.toString("utf8"), 300);
      const latency = Date.now() - started;
      resolve(baseResult(job,
        `TCP banner from ${job.target.host} (${ip}:${job.port})` +
        (banner ? ` — ${banner.slice(0, 120)}` : " — connected, no banner"),
        [deviceAsset(job, ip, "up",
          banner ? `banner: ${banner}` : `connected in ${latency}ms, service sent no banner`)],
        [doneEvent(job, "info", "Relay tcp-service-banner completed (live read)",
          `${job.target.host}:${job.port} connected in ${latency}ms; ` +
          (banner ? `banner "${banner}"` : "no banner sent") +
          ". Nothing was sent to the service.")]));
    };
    let connected = false;
    socket.setTimeout(Math.min(remainingMs(cfg, ctx), 5000), () => {
      if (connected) return finish();
      if (settled) return; settled = true; socket.destroy();
      reject(Error(`TCP connect timed out after ${cfg.timeoutMs}ms`));
    });
    socket.once("connect", () => {
      connected = true;
      // Send nothing; give the service a short window to greet.
      greetTimer = setTimeout(finish,
        Math.min(3000, remainingMs(cfg, ctx)));
    });
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]).subarray(0, 1024);
      if (buf.includes(10) || buf.length >= 1024) finish();
    });
    socket.once("error", (e) => {
      if (settled) return; settled = true;
      clearTimeout(greetTimer);
      ctx?.signal?.removeEventListener("abort", onAbort);
      reject(Error(`TCP connect failed: ${e.code || e.message}`));
    });
  });
}

// Bounded DNS wire client used when the operator sets RELAY_DNS_SERVER
// (the site resolver): connected UDP, TCP retry on truncation, response
// capped, answers parsed with name-compression support. Without an
// explicit server the system resolver is used instead.
const DNS_TYPES = { A: 1, CNAME: 5, PTR: 12, MX: 15, TXT: 16, AAAA: 28 };
function dnsEncodeQuery(name, qtype) {
  const id = Math.floor(Math.random() * 65536);
  const header = Buffer.alloc(12);
  header.writeUInt16BE(id, 0);
  header.writeUInt16BE(0x0100, 2); // recursion desired
  header.writeUInt16BE(1, 4);
  const labels = name.replace(/\.$/, "").split(".").filter(Boolean);
  const qname = Buffer.concat([
    ...labels.map((l) => Buffer.concat(
      [Buffer.from([l.length]), Buffer.from(l)])),
    Buffer.from([0]),
  ]);
  const tail = Buffer.alloc(4);
  tail.writeUInt16BE(qtype, 0); tail.writeUInt16BE(1, 2);
  return { id, packet: Buffer.concat([header, qname, tail]) };
}
function dnsReadName(buf, off) {
  const labels = []; let jumped = false, next = off, guard = 0;
  while (off < buf.length && guard++ < 64) {
    const len = buf[off];
    if (len === 0) { if (!jumped) next = off + 1; break; }
    if ((len & 0xc0) === 0xc0) {
      if (!jumped) next = off + 2;
      off = ((len & 0x3f) << 8) | buf[off + 1]; jumped = true; continue;
    }
    labels.push(buf.subarray(off + 1, off + 1 + len).toString("utf8"));
    off += len + 1;
  }
  return { name: labels.join("."), next };
}
export function parseDnsResponse(buf, expectId) {
  if (buf.length < 12) throw Error("Truncated DNS response");
  const id = buf.readUInt16BE(0), flags = buf.readUInt16BE(2);
  if (expectId !== undefined && id !== expectId)
    throw Error("DNS response id mismatch");
  const qd = buf.readUInt16BE(4), an = buf.readUInt16BE(6);
  let off = 12;
  for (let i = 0; i < qd; i++) off = dnsReadName(buf, off).next + 4;
  const answers = [];
  for (let i = 0; i < an && off < buf.length; i++) {
    const owner = dnsReadName(buf, off); off = owner.next;
    const type = buf.readUInt16BE(off);
    const rdlen = buf.readUInt16BE(off + 8);
    const rdata = off + 10;
    let value = null;
    if (type === 1 && rdlen === 4)
      value = [...buf.subarray(rdata, rdata + 4)].join(".");
    else if (type === 28 && rdlen === 16) {
      const parts = [];
      for (let j = 0; j < 16; j += 2)
        parts.push(buf.readUInt16BE(rdata + j).toString(16));
      value = parts.join(":");
    } else if ([5, 12].includes(type))
      value = dnsReadName(buf, rdata).name;
    else if (type === 15)
      value = `${buf.readUInt16BE(rdata)} ${dnsReadName(buf, rdata + 2).name}`;
    else if (type === 16) {
      const chunks = []; let p = rdata;
      while (p < rdata + rdlen) {
        chunks.push(buf.subarray(p + 1, p + 1 + buf[p]).toString("utf8"));
        p += buf[p] + 1;
      }
      value = chunks.join("");
    }
    if (value !== null) answers.push({ type, value });
    off = rdata + rdlen;
  }
  return { truncated: !!(flags & 0x0200), rcode: flags & 0x000f, answers };
}
async function dnsWireQuery(server, name, typeName, timeoutMs, ctx = null) {
  throwIfAborted(ctx);
  const [serverHost, serverPortRaw] = server.split(":");
  const serverPort = Number(serverPortRaw) || 53;
  if (isBlockedAddress(serverHost))
    throw Error("Link-local/metadata DNS servers are always refused");
  const { id, packet } = dnsEncodeQuery(name, DNS_TYPES[typeName]);
  const viaTcp = () => new Promise((resolve, reject) => {
    const socket = net.connect({ host: serverHost, port: serverPort });
    let buf = Buffer.alloc(0), settled = false;
    const done = (fn, v) => { if (!settled) { settled = true;
      ctx?.signal?.removeEventListener("abort", onAbort); fn(v); } };
    const onAbort = () => { socket.destroy(); done(reject, abortError()); };
    if (ctx?.signal?.aborted) return onAbort();
    ctx?.signal?.addEventListener("abort", onAbort, { once: true });
    socket.setTimeout(timeoutMs, () => {
      socket.destroy(); done(reject, Error("DNS TCP query timed out"));
    });
    socket.once("connect", () => {
      const framed = Buffer.alloc(2 + packet.length);
      framed.writeUInt16BE(packet.length, 0); packet.copy(framed, 2);
      socket.write(framed);
    });
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]).subarray(0, 65536);
      if (buf.length >= 2 && buf.length >= 2 + buf.readUInt16BE(0)) {
        socket.destroy();
        try { done(resolve, parseDnsResponse(
          buf.subarray(2, 2 + buf.readUInt16BE(0)), id)); }
        catch (e) { done(reject, e); }
      }
    });
    socket.once("error", (e) =>
      done(reject, Error(`DNS query failed: ${e.code || e.message}`)));
  });
  const parsed = await new Promise((resolve, reject) => {
    const socket = dgram.createSocket(
      net.isIPv6(serverHost) ? "udp6" : "udp4");
    let settled = false;
    const done = (fn, v) => { if (!settled) { settled = true;
      clearTimeout(timer);
      ctx?.signal?.removeEventListener("abort", onAbort);
      try { socket.close(); } catch {}
      fn(v); } };
    const onAbort = () => done(reject, abortError());
    const timer = setTimeout(() =>
      done(reject, Error("DNS query timed out")), timeoutMs);
    if (ctx?.signal?.aborted) return onAbort();
    ctx?.signal?.addEventListener("abort", onAbort, { once: true });
    socket.once("message", (msg, rinfo) => {
      // Connected UDP already filters the peer; check explicitly too.
      if (net.isIP(serverHost) && rinfo.address !== serverHost) return;
      try { done(resolve, parseDnsResponse(msg.subarray(0, 4096), id)); }
      catch (e) { done(reject, e); }
    });
    socket.once("error", (e) =>
      done(reject, Error(`DNS query failed: ${e.code || e.message}`)));
    socket.connect(serverPort, serverHost, () => socket.send(packet));
  });
  return parsed.truncated ? viaTcp() : parsed;
}

// dns-records is bound by the same operator CIDRs as every other
// profile: the A answer is fetched and validated FIRST, and only a
// name proven inside the allowlist gets its AAAA/CNAME/MX/TXT read.
// A name with no A answer cannot be proven inside an IPv4 CIDR, so
// under operator policy it is refused rather than probed further.
function assertDnsAnswersAllowed(job, cfg, aRecords, aaaaRecords = []) {
  for (const ip of [...aRecords, ...aaaaRecords])
    if (isBlockedAddress(ip))
      throw Error("Link-local/metadata targets are always refused");
  const cidr = String(job.target.cidr || "");
  if (cidr && aRecords.some((ip) => !ipInCidr(ip, cidr)))
    throw Error(`DNS answer for ${job.target.host} is outside allowed CIDR ${cidr}`);
  if (cfg.allowedCidrs?.length) {
    if (!aRecords.length)
      throw Error(`DNS answer for ${job.target.host} has no A record inside operator RELAY_ALLOWED_CIDRS; refusing further record reads`);
    if (aRecords.some((ip) =>
      !cfg.allowedCidrs.some((c) => ipInCidr(ip, c))))
      throw Error(`DNS answer for ${job.target.host} is outside operator RELAY_ALLOWED_CIDRS`);
  }
}

async function dnsRecords(job, cfg, ctx = null) {
  const host = job.target.host;
  throwIfAborted(ctx);
  const query = async (fn) => {
    throwIfAborted(ctx);
    try { return await fn(); }
    catch (e) { if (ctx?.signal?.aborted) throw e; return []; }
  };
  let records;
  if (cfg.dnsServer) {
    const wire = (name, type) => query(async () =>
      (await dnsWireQuery(cfg.dnsServer, name, type,
        remainingMs(cfg, ctx), ctx)).answers.map((a) => a.value));
    if (net.isIP(host)) {
      assertDnsAnswersAllowed(job, cfg,
        net.isIPv4(host) ? [host] : [], net.isIPv6(host) ? [host] : []);
      const ptrName = net.isIPv4(host)
        ? host.split(".").reverse().join(".") + ".in-addr.arpa" : host;
      records = (await wire(ptrName, "PTR")).map((n) => `PTR ${n}`);
    } else {
      // Sequential wire queries: gentler on the site resolver and
      // avoids reply-source confusion on connected UDP sockets.
      const a = await wire(host, "A");
      assertDnsAnswersAllowed(job, cfg, a);
      const aaaa = await wire(host, "AAAA");
      assertDnsAnswersAllowed(job, cfg, a, aaaa);
      const cname = await wire(host, "CNAME");
      const mx = await wire(host, "MX");
      const txt = await wire(host, "TXT");
      records = [
        ...a.slice(0, 16).map((v) => `A ${v}`),
        ...aaaa.slice(0, 16).map((v) => `AAAA ${v}`),
        ...cname.slice(0, 4).map((v) => `CNAME ${v}`),
        ...mx.slice(0, 8).map((v) => `MX ${v}`),
        ...txt.slice(0, 4).map((v) => `TXT ${redactText(v, 120)}`),
      ];
    }
  } else {
    const resolver = new Resolver(
      { timeout: remainingMs(cfg, ctx), tries: 1 });
    const onAbort = () => { try { resolver.cancel(); } catch {} };
    if (ctx?.signal?.aborted) onAbort();
    else ctx?.signal?.addEventListener("abort", onAbort, { once: true });
    try {
      if (net.isIP(host)) {
        assertDnsAnswersAllowed(job, cfg,
          net.isIPv4(host) ? [host] : [], net.isIPv6(host) ? [host] : []);
        const names = await query(() => resolver.reverse(host));
        records = names.map((n) => `PTR ${n}`);
      } else {
        const a = await query(() => resolver.resolve4(host));
        assertDnsAnswersAllowed(job, cfg, a);
        const aaaa = await query(() => resolver.resolve6(host));
        assertDnsAnswersAllowed(job, cfg, a, aaaa);
        const [cname, mx, txt] = await Promise.all([
          query(() => resolver.resolveCname(host)),
          query(() => resolver.resolveMx(host)),
          query(() => resolver.resolveTxt(host)),
        ]);
        records = [
          ...a.slice(0, 16).map((v) => `A ${v}`),
          ...aaaa.slice(0, 16).map((v) => `AAAA ${v}`),
          ...cname.slice(0, 4).map((v) => `CNAME ${v}`),
          ...mx.slice(0, 8).map((v) => `MX ${v.priority} ${v.exchange}`),
          ...txt.slice(0, 4).map((v) => `TXT ${redactText(v.join(""), 120)}`),
        ];
      }
    } finally {
      ctx?.signal?.removeEventListener("abort", onAbort);
    }
  }
  throwIfAborted(ctx);
  if (!records.length)
    throw Error(`No DNS records found for ${host}` +
      (cfg.dnsServer ? ` via ${cfg.dnsServer}` : ""));
  const summary = records.slice(0, 12).join(" · ");
  return baseResult(job,
    `DNS records for ${host} — ${records.length} record(s)`,
    [deviceAsset(job, records.find((r) => r.startsWith("A "))?.slice(2) || host,
      "up", summary)],
    [doneEvent(job, "info", "Relay dns-records completed (live read)",
      `${host}: ${summary}` +
      (cfg.dnsServer ? ` (resolver ${cfg.dnsServer})` : " (system resolver)"))]);
}

async function deviceInventory(job, cfg, ip, ctx = null) {
  const parts = [], assets = [], events = [];
  const attempt = async (label, fn) => {
    throwIfAborted(ctx);
    try {
      const r = await fn();
      parts.push(`${label}: ok`);
      assets.push(...r.assets); events.push(...r.events);
    } catch (e) {
      if (ctx?.signal?.aborted) throw e;
      parts.push(`${label}: ${redactText(e.message, 120)}`);
    }
  };
  if (job.port === 161) {
    const session = snmpSession(ip, job.port, cfg.snmpCommunity,
      cfg.timeoutMs, ctx);
    try {
      await attempt("snmp-system",
        () => snmpSystem(job, cfg, ip, session, ctx));
      await attempt("snmp-interfaces",
        () => snmpInterfaces(job, cfg, ip, session, ctx));
    } finally { session.close(); }
  } else if (job.port === 443 || job.port === 8443) {
    await attempt("https-health", () => httpsHealth(job, cfg, ip, ctx));
    await attempt("tcp-banner", () => tcpBanner(job, cfg, ip, ctx));
  } else {
    await attempt("tcp-banner", () => tcpBanner(job, cfg, ip, ctx));
  }
  await attempt("dns-records", () => dnsRecords(job, cfg, ctx));
  if (!assets.length)
    throw Error(`Device inventory found nothing reachable: ${parts.join("; ")}`);
  // Dedupe assets by external_id, keep the richest note.
  const byId = new Map();
  for (const a of assets)
    if (!byId.has(a.external_id) ||
        (a.note || "").length > (byId.get(a.external_id).note || "").length)
      byId.set(a.external_id, a);
  return baseResult(job,
    `Device inventory of ${job.target.host} (${ip}) — ${parts.join("; ")}`,
    [...byId.values()].slice(0, 100),
    [doneEvent(job, "info", "Relay device-inventory completed (live read)",
      `${job.target.host}:${job.port} composite read — ${parts.join("; ")}`),
     ...events.slice(0, 9)]);
}

// Simulated executor: labelled synthetic data, no device contacted.
// Reachable ONLY when the operator explicitly sets RELAY_EXECUTOR=stub.
export function simulateProfile(job) {
  assertJob(job);
  const host = job.target.host;
  return {
    simulated: true, executor: "stub", proof: "simulated",
    summary: `Simulated ${job.profile} read of ${host} — no real device contacted`,
    assets: [{
      external_id: host, name: job.target.name || host,
      kind: "network-device", address: host, status: "up",
      note: "Simulated relay result (RELAY_EXECUTOR=stub explicitly set)",
    }],
    events: [{
      external_id: `relay-job-${job.id}`, severity: "info",
      title: `Relay ${job.profile} completed (simulated)`,
      summary: `${host}:${job.port} reported up by simulated executor`,
    }],
  };
}

export async function executeProfile(job, cfg, deps = {}) {
  assertJob(job, cfg.mode === "stub" ? null : cfg);
  if (cfg.mode === "stub") return simulateProfile(job);
  // Whole-job deadline that actually cancels the work: at the deadline
  // the AbortSignal closes the profile's sockets/resolver, and this
  // function only settles once the underlying profile has really
  // finished unwinding — the agent's serial loop therefore never
  // overlaps the next job with a zombie read against the LAN.
  const controller = new AbortController();
  const ctx = { signal: controller.signal,
    deadline: Date.now() + cfg.timeoutMs };
  const run = async () => {
    if (job.profile === "dns-records") return dnsRecords(job, cfg, ctx);
    const ip = await resolvePinned(job, deps.lookup, cfg, ctx);
    switch (job.profile) {
      case "snmp-system": return snmpSystem(job, cfg, ip, null, ctx);
      case "snmp-interfaces": return snmpInterfaces(job, cfg, ip, null, ctx);
      case "https-health": return httpsHealth(job, cfg, ip, ctx);
      case "tcp-service-banner": return tcpBanner(job, cfg, ip, ctx);
      case "device-inventory": return deviceInventory(job, cfg, ip, ctx);
      default: throw Error(`Unknown profile ${job.profile}`);
    }
  };
  const work = run();
  let timer;
  const deadlineHit = new Promise((resolve) => {
    timer = setTimeout(() => { controller.abort(); resolve(true); },
      cfg.timeoutMs);
  });
  try {
    const outcome = await Promise.race([
      work.then((value) => ({ value }), (error) => ({ error })),
      deadlineHit.then(() => null),
    ]);
    if (outcome === null) {
      // Deadline fired and cancellation is in flight: wait for the
      // profile to really stop before reporting the timeout.
      await work.catch(() => null);
      throw Error(`Relay job timed out after ${cfg.timeoutMs}ms`);
    }
    if (outcome.error) throw outcome.error;
    return outcome.value;
  } finally { clearTimeout(timer); }
}
