import test from "node:test";
import assert from "node:assert/strict";
import dgram from "node:dgram";
import net from "node:net";
import https from "node:https";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateConfig, assertJob, simulateProfile, PROFILES } from "./agent.js";
import { executorConfig, executeProfile, snmpPacket,
  parseSnmpResponse } from "./executor.js";

process.env.RELAY_ALLOW_ANY_LAN = "1"; // isolated fixture lab
const job = (profile, port, host = "127.0.0.1", extra = {}) => ({
  id: 7, profile, port, nonce: "n1",
  target: { name: "core-switch", host, cidr: "127.0.0.0/8" }, ...extra,
});

test("relay agent config requires https and enrollment token; real by default", () => {
  assert.throws(() => validateConfig({}), /VIRGO_URL/);
  assert.throws(() => validateConfig({
    VIRGO_URL: "http://virgo.example.org", RELAY_TOKEN: "virgo_relay_x",
  }), /https/);
  assert.throws(() => validateConfig({
    VIRGO_URL: "https://virgo.example.org", RELAY_TOKEN: "nope",
  }), /enrollment token/);
  const ok = validateConfig({
    VIRGO_URL: "https://virgo.example.org/", RELAY_TOKEN: "virgo_relay_abc",
  });
  assert.equal(ok.url, "https://virgo.example.org");
  assert.equal(ok.pollSeconds, 30);
  assert.equal(ok.executor.mode, "real"); // stub is explicit-only
  assert.equal(executorConfig({ RELAY_EXECUTOR: "stub" }).mode, "stub");
  assert.throws(() => executorConfig({ RELAY_EXECUTOR: "fake" }), /RELAY_EXECUTOR/);
  // Community comes from the env var named by the ref, never the job.
  const cfg = executorConfig({
    RELAY_SNMP_COMMUNITY_REF: "MY_SNMP_COMMUNITY",
    MY_SNMP_COMMUNITY: "fixture-community",
  });
  assert.equal(cfg.snmpCommunity, "fixture-community");
});

test("relay agent refuses shell/proxy/credential jobs; stub only when explicit", async () => {
  const j = job("snmp-system", 161, "192.168.10.2");
  j.target.cidr = "192.168.10.0/24";
  assert.equal(assertJob(j), j);
  assert.throws(() => assertJob({ ...j, command: "show run" }), /fixed read/);
  assert.throws(() => assertJob({ ...j, proxy: "10.0.0.1:8080" }), /fixed read/);
  assert.throws(() => assertJob({ ...j, community: "private" }), /credentials/);
  assert.throws(() => assertJob({
    ...j, target: { ...j.target, password: "x" } }), /credentials/);
  assert.throws(() => assertJob({ ...j, profile: "exec" }), /Unknown profile/);
  assert.throws(() => assertJob(job("snmp-system", 161, "10.9.9.9")),
    /outside its allowed CIDR/);
  const stub = await executeProfile(j, executorConfig({ RELAY_EXECUTOR: "stub" }));
  assert.equal(stub.simulated, true);
  assert.equal(stub.proof, "simulated");
  assert.equal(simulateProfile(j).assets[0].address, "192.168.10.2");
  assert.equal(PROFILES.length, 6);
});

// --- Local SNMPv2c fixture (UDP) --------------------------------------
const SNMP_TABLE = {
  "1.3.6.1.2.1.1.1.0": "FixtureSwitch OS 1.0",
  "1.3.6.1.2.1.1.2.0": "1.3.6.1.4.1.9999.1",
  "1.3.6.1.2.1.1.3.0": { timeticks: 9006100 },
  "1.3.6.1.2.1.1.4.0": "ops@example.com",
  "1.3.6.1.2.1.1.5.0": "fixture-switch",
  "1.3.6.1.2.1.1.6.0": "Branch rack 1",
  "1.3.6.1.2.1.2.1.0": 2,
  "1.3.6.1.2.1.2.2.1.2.1": "ether1",
  "1.3.6.1.2.1.2.2.1.2.2": "ether2",
  "1.3.6.1.2.1.2.2.1.3.1": 6, "1.3.6.1.2.1.2.2.1.3.2": 6,
  "1.3.6.1.2.1.2.2.1.4.1": 1500, "1.3.6.1.2.1.2.2.1.4.2": 1500,
  "1.3.6.1.2.1.2.2.1.5.1": 1000000000, "1.3.6.1.2.1.2.2.1.5.2": 100000000,
  "1.3.6.1.2.1.2.2.1.6.1": "aa:bb:cc:dd:ee:01",
  "1.3.6.1.2.1.2.2.1.6.2": "aa:bb:cc:dd:ee:02",
  "1.3.6.1.2.1.2.2.1.7.1": 1, "1.3.6.1.2.1.2.2.1.7.2": 1,
  "1.3.6.1.2.1.2.2.1.8.1": 1, "1.3.6.1.2.1.2.2.1.8.2": 2,
};
const oidCmp = (a, b) => {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++)
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};
async function snmpFixture(t) {
  const seen = { communities: [] };
  const socket = dgram.createSocket("udp4");
  socket.on("error", () => { try { socket.disconnect(); } catch {} });
  socket.on("message", (msg, rinfo) => {
    const req = parseSnmpResponse(msg);
    seen.communities.push(req.community);
    const varbinds = req.values.map(({ oid }) => {
      if (req.pduTag === 0xa1) { // GETNEXT
        const next = Object.keys(SNMP_TABLE)
          .filter((k) => oidCmp(k, oid) > 0).sort(oidCmp)[0];
        return next ? { oid: next, value: SNMP_TABLE[next] }
          : { oid: `${oid}.999`, value: null };
      }
      return { oid, value: SNMP_TABLE[oid] ?? null };
    });
    // Reply from the bound socket so the source port matches what a
    // real device answers from; stay connected for the job's session
    // socket and disconnect when that client goes away (error event).
    const send = () => socket.send(snmpPacket({ community: req.community,
      requestId: req.requestId, pduTag: 0xa2, varbinds }));
    try { socket.connect(rinfo.port, rinfo.address, send); }
    catch { send(); }
  });
  await new Promise((r) => socket.bind(0, "127.0.0.1", r));
  t.after(() => socket.close());
  return { port: socket.address().port, seen };
}

test("real SNMP system + interface walk against local UDP fixture", async (t) => {
  const { port, seen } = await snmpFixture(t);
  const cfg = executorConfig({
    RELAY_SNMP_COMMUNITY_REF: "MY_SNMP_COMMUNITY",
    MY_SNMP_COMMUNITY: "fixture-community",
  });
  const sys = await executeProfile(job("snmp-system", port), cfg);
  assert.equal(sys.simulated, false);
  assert.equal(sys.proof, "live-read");
  assert.match(sys.summary, /fixture-switch/);
  assert.match(sys.assets[0].note, /FixtureSwitch OS/);
  assert.match(sys.assets[0].note, /interfaces: 2/);
  assert.ok(!JSON.stringify(sys).includes("ops@example.com"));
  assert.ok(!JSON.stringify(sys).includes("fixture-community"));
  assert.ok(seen.communities.every((c) => c === "fixture-community"));

  // Fresh fixture for the second job: the sandbox only allows connected
  // UDP, so the fixture socket stays bound to the first session peer.
  const second = await snmpFixture(t);
  const ifs = await executeProfile(job("snmp-interfaces", second.port), cfg);
  assert.equal(ifs.proof, "live-read");
  assert.equal(ifs.assets.length, 3); // device + 2 interfaces
  assert.equal(ifs.assets[1].name, "ether1");
  assert.equal(ifs.assets[1].status, "up");
  assert.equal(ifs.assets[2].status, "down");
  assert.match(ifs.summary, /2 interface\(s\), 1 up/);
});

test("real TCP banner: sends nothing, redacts secrets", async (t) => {
  let received = "";
  const server = net.createServer((socket) => {
    socket.on("data", (d) => { received += d; });
    socket.end("SSH-2.0-Fixture password=hunter2secret\r\n");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const result = await executeProfile(
    job("tcp-service-banner", server.address().port), executorConfig({ RELAY_SNMP_COMMUNITY: "fixture" }));
  assert.equal(result.proof, "live-read");
  assert.match(result.assets[0].note, /SSH-2\.0-Fixture/);
  assert.ok(!JSON.stringify(result).includes("hunter2secret"));
  assert.equal(received, "");
});

test("real HTTPS health: pinned IP, TLS, self-signed only when explicit", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "relay-https-"));
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048",
      "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem"),
      "-days", "30", "-nodes", "-subj", "/CN=127.0.0.1"], { stdio: "ignore" });
  } catch { t.skip("openssl unavailable"); return; }
  const server = https.createServer({
    key: readFileSync(join(dir, "key.pem")),
    cert: readFileSync(join(dir, "cert.pem")),
  }, (req, res) => {
    res.writeHead(200, { "content-type": "text/plain", server: "fixture" });
    res.end("ok");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const port = server.address().port;
  await assert.rejects(
    executeProfile(job("https-health", port), executorConfig({ RELAY_SNMP_COMMUNITY: "fixture" })),
    /TLS failed/);
  const result = await executeProfile(job("https-health", port),
    executorConfig({ RELAY_HTTPS_ALLOW_SELF_SIGNED: "1", RELAY_SNMP_COMMUNITY: "fixture" }));
  assert.equal(result.proof, "live-read");
  assert.match(result.summary, /HTTP 200/);
  assert.match(result.assets[0].note, /cert expires in \d+d/);
  assert.equal(result.assets[0].status, "up");
});

// --- Local DNS fixture (UDP) -------------------------------------------
async function dnsFixture(t) {
  const socket = dgram.createSocket("udp4");
  socket.on("error", () => {});
  socket.on("message", (msg, rinfo) => {
    let off = 12; const labels = [];
    while (msg[off] !== 0) {
      labels.push(msg.subarray(off + 1, off + 1 + msg[off]).toString());
      off += msg[off] + 1;
    }
    const qtype = msg.readUInt16BE(off + 1);
    const question = msg.subarray(12, off + 5);
    const answer = qtype === 1
      ? Buffer.from([0xc0, 0x0c, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4,
          127, 0, 0, 1])
      : Buffer.alloc(0);
    const header = Buffer.alloc(12);
    msg.copy(header, 0, 0, 2);
    header.writeUInt16BE(0x8180, 2);
    header.writeUInt16BE(1, 4);
    header.writeUInt16BE(qtype === 1 ? 1 : 0, 6);
    socket.connect(rinfo.port, rinfo.address, () => {
      socket.send(Buffer.concat([header, question, answer]),
        () => { try { socket.disconnect(); } catch {} });
    });
  });
  await new Promise((r) => socket.bind(0, "127.0.0.1", r));
  t.after(() => socket.close());
  return socket.address().port;
}

test("real DNS records via local UDP resolver fixture", async (t) => {
  const port = await dnsFixture(t);
  const cfg = executorConfig({ RELAY_DNS_SERVER: `127.0.0.1:${port}` });
  const result = await executeProfile(
    job("dns-records", 53, "fixture-switch.local"), cfg);
  assert.equal(result.proof, "live-read");
  assert.match(result.summary, /1 record/);
  assert.match(result.assets[0].note, /A 127\.0\.0\.1/);
});

test("device-inventory composite: banner + DNS, partial failures reported", async (t) => {
  const dnsPort = await dnsFixture(t);
  const server = net.createServer((socket) =>
    socket.end("FixtureDevice/2.1 ready\r\n"));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const cfg = executorConfig({ RELAY_DNS_SERVER: `127.0.0.1:${dnsPort}` });
  const result = await executeProfile(
    job("device-inventory", server.address().port, "localhost"), cfg);
  assert.equal(result.proof, "live-read");
  assert.match(result.summary, /tcp-banner: ok/);
  assert.match(result.summary, /dns-records: ok/);
  assert.ok(result.assets.length >= 1);
});

test("real executor times out instead of hanging on a silent target", async (t) => {
  const socket = dgram.createSocket("udp4");
  socket.on("message", () => {}); // never answer
  await new Promise((r) => socket.bind(0, "127.0.0.1", r));
  t.after(() => socket.close());
  const cfg = executorConfig({ RELAY_JOB_TIMEOUT_MS: "1000", RELAY_SNMP_COMMUNITY: "fixture" });
  await assert.rejects(
    executeProfile(job("snmp-system", socket.address().port), cfg),
    /timed out/);
});
