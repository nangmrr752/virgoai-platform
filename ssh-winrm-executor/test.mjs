import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import https from "node:https";
import { execFileSync } from "node:child_process";
import { assertJob, hostKeyFingerprint, isPrivateIp,
  parseCredentialBindings, runJob, SSH_PROFILES,
  WINRM_PROFILES } from "./server.js";
import { md4, ntlmType1, ntlmType3, parseNtlmType2 } from "./ntlm.js";

const hostKey = Buffer.from("virgo-test-host-key-material-0123456789").toString("base64");
const fingerprint = hostKeyFingerprint(hostKey);
const otherFingerprint = "SHA256:" + "A".repeat(43);
// Executor-env policy fixture: bindings are mandatory and pin
// protocol/host/port (+ SSH fingerprint, private/self-signed/auth).
const BINDINGS = [
  `SSH_APP_PASSWORD=ssh@app.example.com:22;fingerprint=${fingerprint}`,
  `SSH_APP_KEY=ssh@192.0.2.31:22;private;fingerprint=${fingerprint}`,
  `SSH_LAN_KEY=ssh@192.168.1.10:2222;private;fingerprint=${fingerprint}`,
  "WINRM_APP_PASSWORD=winrm@127.0.0.1:5986;private;self-signed;auth=ntlm",
  "WINRM_BASIC_PASSWORD=winrm@127.0.0.1:5986;private;self-signed;auth=basic",
  "WINRM_PLAIN_PASSWORD=winrm@win.example.com:5986",
].join(",");
const envWith = (extra = {}) => ({
  SSH_WINRM_CREDENTIAL_BINDINGS: BINDINGS, ...extra });
const sshJob = (extra = {}) => ({ protocol: "ssh",
  profile: "linux-inventory", host: "app.example.com", username: "ops",
  credential_ref: "SSH_APP_PASSWORD",
  host_key_fingerprint: fingerprint, ...extra });
const winrmJob = (extra = {}) => ({ protocol: "winrm",
  profile: "windows-inventory", host: "127.0.0.1", port: 5986,
  username: "ops", credential_ref: "WINRM_APP_PASSWORD",
  winrm_auth: "ntlm", allow_private: true, allow_self_signed: true,
  ...extra });

test("fixed profiles only; credential values refused", () => {
  assert.ok(SSH_PROFILES["linux-security"].commands.includes("ss -tulpn"));
  assert.ok(SSH_PROFILES["docker-host"]);
  assert.ok(WINRM_PROFILES["windows-security"]);
  assert.equal(assertJob(sshJob(), envWith()).profile, "linux-inventory");
  assert.throws(() => assertJob(sshJob({ command: "id" }), envWith()),
    /Arbitrary command/);
  assert.throws(() => assertJob(sshJob({ password: "x" }), envWith()),
    /credential-value/);
});

test("credential bindings are mandatory, exact, and fail closed", () => {
  // No bindings at all: refused even with the old lab opt-out.
  assert.throws(() => assertJob(sshJob(), {}),
    /SSH_WINRM_CREDENTIAL_BINDINGS is required/);
  assert.throws(() => assertJob(sshJob(),
    { SSH_WINRM_ALLOW_ANY_HOST: "1",
      SSH_WINRM_ALLOWED_HOSTS: "app.example.com" }),
    /SSH_WINRM_CREDENTIAL_BINDINGS is required/);
  // Legacy host-only binding format no longer parses as policy.
  assert.throws(() => assertJob(sshJob(),
    { SSH_WINRM_CREDENTIAL_BINDINGS: "SSH_APP_PASSWORD=app.example.com" }),
    /protocol@host:port/);
  // Unknown flags, missing SSH fingerprint, non-5986 WinRM binding.
  assert.throws(() => parseCredentialBindings(envWith({
    SSH_WINRM_CREDENTIAL_BINDINGS:
      `SSH_APP_PASSWORD=ssh@app.example.com:22;fingerprint=${fingerprint};bogus` })),
    /unknown flag/);
  assert.throws(() => parseCredentialBindings(envWith({
    SSH_WINRM_CREDENTIAL_BINDINGS: "SSH_APP_PASSWORD=ssh@app.example.com:22" })),
    /must pin ;fingerprint/);
  assert.throws(() => parseCredentialBindings(envWith({
    SSH_WINRM_CREDENTIAL_BINDINGS: "WINRM_X_PASSWORD=winrm@win.example.com:8443" })),
    /5986 only/);
  assert.throws(() => parseCredentialBindings(envWith({
    SSH_WINRM_CREDENTIAL_BINDINGS: "WINRM_X_PASSWORD=winrm@win.example.com:5985" })),
    /5986 only/);
  // Ref bound to another host / protocol cannot be reused.
  assert.throws(() => assertJob(sshJob({ host: "other.example.com" }),
    envWith()), /not bound to ssh@other\.example\.com/);
  assert.throws(() => assertJob(winrmJob({
    credential_ref: "SSH_APP_PASSWORD" }), envWith()),
    /WINRM_ credential namespace/);
  assert.throws(() => assertJob(sshJob({
    credential_ref: "WINRM_APP_PASSWORD" }), envWith()),
    /SSH_ credential namespace/);
  assert.throws(() => parseCredentialBindings(envWith({
    SSH_WINRM_CREDENTIAL_BINDINGS:
      `WINRM_APP_PASSWORD=ssh@app.example.com:22;fingerprint=${fingerprint}` })),
    /not cross-usable/);
  // Optional allowlist still intersects with the binding.
  assert.throws(() => assertJob(sshJob(), envWith({
    SSH_WINRM_ALLOWED_HOSTS: "win.example.com" })), /allowlist/);
  assert.equal(assertJob(sshJob(), envWith({
    SSH_WINRM_ALLOWED_HOSTS: "app.example.com" })).host, "app.example.com");
});

test("job fields cannot widen binding policy", () => {
  // Port: omitted takes the bound port; a different job port refuses.
  assert.equal(assertJob(sshJob(), envWith()).port, 22);
  assert.equal(assertJob(sshJob({ port: 22 }), envWith()).port, 22);
  assert.throws(() => assertJob(sshJob({ port: 2222 }), envWith()),
    /does not match the executor binding/);
  assert.throws(() => assertJob(winrmJob({ port: 5985 }), envWith()),
    /5986 only/);
  assert.throws(() => assertJob(winrmJob({ port: 8443 }), envWith()),
    /5986 only/);
  // Fingerprint: omitted takes the pinned one; substitution refuses.
  const noFp = sshJob(); delete noFp.host_key_fingerprint;
  assert.equal(assertJob(noFp, envWith()).host_key_fingerprint, fingerprint);
  assert.throws(() => assertJob(
    sshJob({ host_key_fingerprint: otherFingerprint }), envWith()),
    /does not match the fingerprint pinned/);
  // resolved_ip is dropped, even a metadata address: never read.
  const dropped = assertJob(
    sshJob({ resolved_ip: "169.254.169.254" }), envWith());
  assert.equal("resolved_ip" in dropped, false);
  // allow_private intersects: binding ;private AND job opt-in.
  const lan = { protocol: "ssh", profile: "linux-inventory",
    host: "192.168.1.10", port: 2222, username: "ops",
    credential_ref: "SSH_LAN_KEY", host_key_fingerprint: fingerprint };
  assert.equal(assertJob({ ...lan, allow_private: true },
    envWith()).allow_private, true);
  assert.throws(() => assertJob({ ...lan, allow_private: false },
    envWith()), /private\/reserved/);
  assert.throws(() => assertJob({ ...lan }, envWith()), /private\/reserved/);
  // Job opt-ins cannot widen a binding without the flags: both
  // intersect down to false (private is then refused at resolve time).
  const plain = assertJob({ protocol: "winrm",
    profile: "windows-inventory", host: "win.example.com", port: 5986,
    username: "ops", credential_ref: "WINRM_PLAIN_PASSWORD",
    allow_private: true, allow_self_signed: true }, envWith());
  assert.equal(plain.allow_private, false);
  assert.equal(plain.allow_self_signed, false);
  // Binding flags alone do not widen past a job that declines either.
  const declined = assertJob(winrmJob({
    allow_private: true, allow_self_signed: false }), envWith());
  assert.equal(declined.allow_self_signed, false);
  assert.equal(assertJob(winrmJob(), envWith()).allow_self_signed, true);
  // Link-local/metadata literal hosts are always refused.
  const metaEnv = envWith({ SSH_WINRM_CREDENTIAL_BINDINGS:
    `SSH_META_KEY=ssh@169.254.169.254:22;private;fingerprint=${fingerprint}` });
  assert.throws(() => assertJob({ protocol: "ssh",
    profile: "linux-inventory", host: "169.254.169.254", username: "ops",
    credential_ref: "SSH_META_KEY", allow_private: true,
    host_key_fingerprint: fingerprint }, metaEnv), /always refused/);
});

test("WinRM Basic is deprecated: disabled without executor opt-in", () => {
  const basicJob = winrmJob({ credential_ref: "WINRM_BASIC_PASSWORD",
    winrm_auth: "basic" });
  assert.throws(() => assertJob(basicJob, envWith()),
    /Basic auth is deprecated and disabled/);
  assert.equal(assertJob(basicJob,
    envWith({ SSH_WINRM_ALLOW_BASIC: "1" })).winrm_auth, "basic");
  // Env opt-in alone is not enough: a job cannot select Basic for a
  // binding that does not say ;auth=basic.
  assert.throws(() => assertJob({ protocol: "winrm",
    profile: "windows-inventory", host: "win.example.com", port: 5986,
    username: "ops", credential_ref: "WINRM_PLAIN_PASSWORD",
    winrm_auth: "basic" }, envWith({ SSH_WINRM_ALLOW_BASIC: "1" })),
    /Basic auth is deprecated/);
  // Job cannot switch a binding pinned to ntlm over to basic, even
  // with the global opt-in.
  assert.throws(() => assertJob(winrmJob({ winrm_auth: "basic" }),
    envWith({ SSH_WINRM_ALLOW_BASIC: "1" })),
    /does not match the executor binding auth=ntlm/);
  // Default auth is ntlm when neither binding nor job chooses basic.
  const plain = assertJob({ protocol: "winrm",
    profile: "windows-inventory", host: "win.example.com", username: "ops",
    credential_ref: "WINRM_PLAIN_PASSWORD" }, envWith());
  assert.equal(plain.winrm_auth, "ntlm");
  assert.equal(plain.port, 5986);
});

test("private/reserved IP classification", () => {
  for (const ip of ["10.0.0.1", "172.16.0.1", "192.168.1.1",
    "127.0.0.1", "169.254.169.254", "100.64.0.1", "192.0.2.30",
    "198.51.100.1", "203.0.113.1", "224.0.0.1", "0.0.0.0",
    "::1", "::", "fe80::1", "fd00:ec2::254", "fc00::1", "ff02::1",
    "2001:db8::1", "2001::1", "2001:2::1", "2001:20::1", "100::1",
    "fec0::1", "64:ff9b::a9fe:a9fe", "::ffff:169.254.169.254",
    "::ffff:10.0.0.1", "2002:0a00:0001::1"])
    assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ["93.184.216.34", "8.8.8.8", "1.1.1.1",
    "2606:4700:4700::1111", "2001:4860:4860::8888"])
    assert.equal(isPrivateIp(ip), false, ip);
});


test("MD4 and NTLMv2 message shapes", () => {
  assert.equal(md4("").toString("hex"),
    "31d6cfe0d16ae931b73c59d7e0c089c0");
  assert.equal(md4("abc").toString("hex"),
    "a448017aaf21d8525fc10ae87aa6729d");
  const type1 = Buffer.from(ntlmType1(), "base64");
  assert.equal(type1.subarray(0, 8).toString(), "NTLMSSP\0");
  assert.equal(type1.readUInt32LE(8), 1);
  const targetInfo = Buffer.from([2,0,8,0,68,0,79,0,77,0,0,0,0,0]);
  const type2buf = Buffer.alloc(48 + targetInfo.length);
  type2buf.write("NTLMSSP\0", 0, "ascii");
  type2buf.writeUInt32LE(2, 8);
  type2buf.writeUInt32LE(0x00800000, 20);
  Buffer.from("12345678").copy(type2buf, 24);
  type2buf.writeUInt16LE(targetInfo.length, 40);
  type2buf.writeUInt16LE(targetInfo.length, 42);
  type2buf.writeUInt32LE(48, 44);
  targetInfo.copy(type2buf, 48);
  const type2 = parseNtlmType2(type2buf.toString("base64"));
  const type3 = Buffer.from(ntlmType3({ username: "EXAMPLE\\ops",
    password: "fixture-password", type2,
    clientChallenge: Buffer.from("abcdefgh"), now: 1700000000000 }),
    "base64");
  assert.equal(type3.readUInt32LE(8), 3);
  assert.ok(type3.length > 100);
  assert.ok(!type3.includes(Buffer.from("fixture-password")));
});

async function fakeSshBinaries(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "virgo-ssh-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const keyscan = path.join(dir, "ssh-keyscan");
  const ssh = path.join(dir, "ssh");
  await fs.writeFile(keyscan,
    `#!/bin/sh\nfor last; do :; done\nprintf '%s ssh-ed25519 ${hostKey}\\n' "$last"\n`,
    { mode: 0o755 });
  await fs.writeFile(ssh, `#!/bin/sh
printf 'argv:%s\\n' "$*"
printf 'host fixture-app-01 password=%s ops@example.com\\n' "$VIRGO_SSH_PASSWORD"
`, { mode: 0o755 });
  return { keyscan, ssh };
}
const publicResolve = async () => [{ address: "93.184.216.34", family: 4 }];

test("SSH pins host key, -F none, env-ref password, redacts output", async (t) => {
  const bins = await fakeSshBinaries(t);
  const env = { ...process.env, ...envWith(),
    SSH_APP_PASSWORD: "fixture-ssh-secret" };
  // resolved_ip in the job is dropped: executor resolves the bound
  // host itself and connects to the address it validated.
  const job = sshJob({ resolved_ip: "10.9.9.9", timeout_seconds: 10 });
  const r = await runJob(job, { env, sshBin: bins.ssh,
    keyscanBin: bins.keyscan, resolve: publicResolve });
  assert.equal(r.proof, "live-read");
  assert.equal(r.auth, "password");
  assert.equal(r.commands.length, 5);
  assert.match(r.output, /-F none/);
  assert.match(r.output, /StrictHostKeyChecking=yes/);
  assert.match(r.output, /ProxyCommand=none/);
  assert.match(r.output, /UserKnownHostsFile=/);
  assert.match(r.output, /93\.184\.216\.34/);
  assert.ok(!r.output.includes("10.9.9.9"));
  assert.ok(!r.output.includes("fixture-ssh-secret"));
  assert.ok(!r.output.includes("ops@example.com"));
  // A fingerprint that does not match the binding refuses before any
  // connection; a missing credential env var refuses too.
  await assert.rejects(() => runJob(
    sshJob({ host_key_fingerprint: otherFingerprint }),
    { env, sshBin: bins.ssh, keyscanBin: bins.keyscan,
      resolve: publicResolve }), /does not match the fingerprint pinned/);
  await assert.rejects(() => runJob(sshJob(), {
    env: { ...env, SSH_APP_PASSWORD: "" }, sshBin: bins.ssh,
    keyscanBin: bins.keyscan, resolve: publicResolve }), /is not set/);
});

test("SSH executor resolves and private-checks the bound host itself", async (t) => {
  const bins = await fakeSshBinaries(t);
  const env = { ...process.env, ...envWith(),
    SSH_APP_PASSWORD: "fixture-ssh-secret" };
  // Hostname rebinding to a private address is refused even when the
  // job asks for allow_private (binding has no ;private).
  await assert.rejects(() => runJob(sshJob({ allow_private: true }),
    { env, sshBin: bins.ssh, keyscanBin: bins.keyscan,
      resolve: async () => [{ address: "10.0.0.5", family: 4 }] }),
    /private\/reserved 10\.0\.0\.5/);
  // ULA metadata is refused even though it is "private" address space.
  await assert.rejects(() => runJob(sshJob({ allow_private: true }),
    { env, sshBin: bins.ssh, keyscanBin: bins.keyscan,
      resolve: async () => [{ address: "fd00:ec2::254", family: 6 }] }),
    /always refused/);
  // One private address among public ones poisons the whole answer.
  await assert.rejects(() => runJob(sshJob(),
    { env, sshBin: bins.ssh, keyscanBin: bins.keyscan,
      resolve: async () => [{ address: "93.184.216.34", family: 4 },
        { address: "169.254.169.254", family: 4 }] }),
    /always refused/);
});

test("SSH private key from env ref on a bound private target", async (t) => {
  const bins = await fakeSshBinaries(t);
  const env = { ...process.env, ...envWith(),
    SSH_APP_KEY: "-----BEGIN OPENSSH PRIVATE KEY-----\nfixture\n-----END OPENSSH PRIVATE KEY-----" };
  const r = await runJob({ protocol: "ssh", profile: "docker-host",
    host: "192.0.2.31", username: "ops", credential_ref: "SSH_APP_KEY",
    allow_private: true, host_key_fingerprint: fingerprint,
    timeout_seconds: 10 },
    { env, sshBin: bins.ssh, keyscanBin: bins.keyscan });
  assert.equal(r.auth, "publickey");
  assert.match(r.output, /-F none/);
  assert.match(r.output, /IdentitiesOnly=yes/);
  assert.match(r.output, /docker version/);
  assert.ok(!r.output.includes("fixture\n-----END"));
});

function soap(body) {
  return `<?xml version="1.0"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:rsp="http://schemas.microsoft.com/wbem/wsman/1/windows/shell"><s:Body>${body}</s:Body></s:Envelope>`;
}
async function winrmStub(t, authMode) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "virgo-winrm-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const key = path.join(dir, "key.pem"), cert = path.join(dir, "cert.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048",
    "-keyout", key, "-out", cert, "-days", "1", "-nodes",
    "-subj", "/CN=127.0.0.1"], { stdio: "ignore" });
  const seen = { actions: [], encoded: "", deleted: false, type3: false };
  const targetInfo = Buffer.from([2,0,8,0,68,0,79,0,77,0,0,0,0,0]);
  const type2 = Buffer.alloc(48 + targetInfo.length);
  type2.write("NTLMSSP\0", 0, "ascii"); type2.writeUInt32LE(2, 8);
  type2.writeUInt32LE(0x00800000, 20);
  Buffer.from("12345678").copy(type2, 24);
  type2.writeUInt16LE(targetInfo.length, 40);
  type2.writeUInt16LE(targetInfo.length, 42);
  type2.writeUInt32LE(48, 44); targetInfo.copy(type2, 48);
  const server = https.createServer(
    { key: await fs.readFile(key), cert: await fs.readFile(cert) },
    async (req, res) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = Buffer.concat(chunks).toString("utf8");
      const action = body.match(/<a:Action[^>]*>([^<]+)</)?.[1] || "";
      const auth = req.headers.authorization || "";
      if (authMode === "basic") {
        const expected = "Basic " + Buffer.from(
          "ops:fixture-winrm-secret").toString("base64");
        if (auth !== expected) {
          res.writeHead(401, { "www-authenticate": "Basic" });
          return res.end("unauthorized");
        }
      } else if (!auth) {
        res.writeHead(401, { "www-authenticate": "Negotiate" });
        return res.end("unauthorized");
      } else if (auth.startsWith("Negotiate ")) {
        const msg = Buffer.from(auth.slice(10), "base64");
        if (msg.readUInt32LE(8) === 1) {
          res.writeHead(401, { "www-authenticate":
            "Negotiate " + type2.toString("base64") });
          return res.end("challenge");
        }
        if (msg.readUInt32LE(8) === 3) seen.type3 = true;
      }
      seen.actions.push(action.split("/").pop());
      res.setHeader("content-type", "application/soap+xml;charset=UTF-8");
      if (action.endsWith("/Create"))
        return res.end(soap(`<rsp:Shell><rsp:ShellId>shell-1</rsp:ShellId></rsp:Shell>`));
      if (action.endsWith("/Command")) {
        seen.encoded = body.match(/-EncodedCommand ([A-Za-z0-9+/=]+)/)?.[1] || "";
        return res.end(soap(`<rsp:CommandResponse><rsp:CommandId>cmd-1</rsp:CommandId></rsp:CommandResponse>`));
      }
      if (action.endsWith("/Receive")) {
        const out = Buffer.from(
          "WIN-FIXTURE-01 password=fixture-winrm-secret ops@example.com\n")
          .toString("base64");
        return res.end(soap(`<rsp:ReceiveResponse><rsp:Stream Name="stdout" CommandId="cmd-1">${out}</rsp:Stream><rsp:CommandState CommandId="cmd-1" State="http://schemas.microsoft.com/wbem/wsman/1/windows/shell/CommandState/Done"><rsp:ExitCode>0</rsp:ExitCode></rsp:CommandState></rsp:ReceiveResponse>`));
      }
      if (action.endsWith("/Delete")) {
        seen.deleted = true;
        return res.end(soap(""));
      }
      res.writeHead(404); res.end("unknown action");
    });
  // WinRM is 5986 only, so the stub must listen there too.
  const listening = await new Promise((resolve) => {
    server.once("error", () => resolve(false));
    server.listen(5986, "127.0.0.1", () => resolve(true));
  });
  if (!listening) return null;
  t.after(() => server.close());
  return { seen };
}

for (const authMode of ["ntlm", "basic"]) {
  test(`WinRM HTTPS 5986 ${authMode} fixed profile via WS-Man stub`, async (t) => {
    const stub = await winrmStub(t, authMode);
    if (!stub) return t.skip("127.0.0.1:5986 unavailable in this sandbox");
    const env = { ...process.env, ...envWith(),
      WINRM_APP_PASSWORD: "fixture-winrm-secret",
      WINRM_BASIC_PASSWORD: "fixture-winrm-secret",
      // Basic runs only because the executor env opts in.
      ...(authMode === "basic" ? { SSH_WINRM_ALLOW_BASIC: "1" } : {}) };
    const r = await runJob(winrmJob({
      credential_ref: authMode === "basic" ?
        "WINRM_BASIC_PASSWORD" : "WINRM_APP_PASSWORD",
      username: authMode === "ntlm" ? "EXAMPLE\\ops" : "ops",
      winrm_auth: authMode, resolved_ip: "10.9.9.9",
      timeout_seconds: 10 }), { env });
    assert.equal(r.proof, "live-read");
    assert.equal(r.auth, authMode);
    assert.equal(r.port, 5986);
    assert.equal(r.commands.length, 3);
    assert.match(r.output, /WIN-FIXTURE-01/);
    assert.ok(!r.output.includes("fixture-winrm-secret"));
    assert.ok(!r.output.includes("ops@example.com"));
    assert.equal(stub.seen.deleted, true);
    if (authMode === "ntlm") assert.equal(stub.seen.type3, true);
    const script = Buffer.from(stub.seen.encoded, "base64")
      .toString("utf16le");
    assert.match(script, /Get-PSDrive/);
    assert.ok(!script.includes("Restart-Computer"));
  });
}

test("WinRM hostname resolving private is refused without ;private", async () => {
  const env = { ...process.env, ...envWith(),
    WINRM_PLAIN_PASSWORD: "fixture-winrm-secret" };
  await assert.rejects(() => runJob({ protocol: "winrm",
    profile: "windows-inventory", host: "win.example.com", port: 5986,
    username: "ops", credential_ref: "WINRM_PLAIN_PASSWORD",
    allow_private: true, allow_self_signed: true, timeout_seconds: 10 },
    { env, resolve: async () => [{ address: "192.168.1.20", family: 4 }] }),
    /private\/reserved 192\.168\.1\.20/);
});

// --- security batch 4: token expiry/scope/rate limit, bounded
// admission, minimal unauthenticated health, provenance ---
import { createExecutorGuard, createAdmission,
  executorProvenance } from "./guard.js";
const fakeReq = (auth, addr = "203.0.113.9") => ({
  headers: auth ? { authorization: auth } : {},
  socket: { remoteAddress: addr } });
test("guard: expiry, scope, rate limit, provenance", () => {
  let clock = 1_000_000;
  const expiry = new Date(clock + 60000).toISOString();
  const g = createExecutorGuard({ getToken: () => "sekret",
    getScope: () => "alpha,beta:one",
    getExpiresAt: () => expiry,
    env: {}, defaultVersion: "x-1.0", now: () => clock,
    maxFailures: 3, windowMs: 60000 });
  assert.equal(g.authenticate(fakeReq("Bearer sekret")), null);
  assert.equal(g.authenticate(fakeReq("sekret")).status, 401,
    "raw token without Bearer scheme is refused");
  assert.equal(g.authorizeScope("alpha"), null);
  assert.equal(g.authorizeScope("beta:one"), null);
  assert.equal(g.authorizeScope("gamma").status, 403);
  clock += 61000; // past expiry
  assert.match(g.authenticate(fakeReq("Bearer sekret")).error, /expired/);
  const badExpiry = createExecutorGuard({ getToken: () => "sekret",
    getExpiresAt: () => "not-a-date", env: {} });
  assert.equal(badExpiry.authenticate(fakeReq("Bearer sekret")).status,
    503, "unparseable expiry fails closed");
  const unscoped = createExecutorGuard({ getToken: () => "sekret",
    env: {} });
  assert.equal(unscoped.authorizeScope("anything"), null);
  // Rate limit: 3 failures then 429 even with the right token,
  // per-address; window expiry restores access.
  let t2 = 5_000_000;
  const rl = createExecutorGuard({ getToken: () => "sekret", env: {},
    now: () => t2, maxFailures: 3, windowMs: 60000 });
  for (let i = 0; i < 3; i++)
    assert.equal(rl.authenticate(fakeReq("Bearer wrong")).status, 401);
  const limited = rl.authenticate(fakeReq("Bearer sekret"));
  assert.equal(limited.status, 429);
  assert.ok(limited.retryAfter >= 1);
  assert.equal(rl.authenticate(fakeReq("Bearer sekret", "198.51.100.2")),
    null, "other addresses are not locked out");
  t2 += 61000;
  assert.equal(rl.authenticate(fakeReq("Bearer sekret")), null);
  // Optional-auth probes never count toward the limit.
  for (let i = 0; i < 5; i++)
    rl.authenticate(fakeReq("Bearer wrong"), { countFailure: false });
  assert.equal(rl.authenticate(fakeReq("Bearer sekret")), null);
  assert.deepEqual(executorProvenance(
    { VIRGO_EXECUTOR_IMAGE_DIGEST: "sha256:" + "b".repeat(64) }, "x-1.0"),
    { version: "x-1.0", image_digest: "sha256:" + "b".repeat(64) });
  assert.deepEqual(executorProvenance(
    { VIRGO_EXECUTOR_VERSION: "bad;version",
      VIRGO_EXECUTOR_IMAGE_DIGEST: "latest" }, "x-1.0"),
    { version: "x-1.0", image_digest: null });
  const adm = createAdmission(2);
  assert.equal(adm.tryAcquire(), true);
  assert.equal(adm.tryAcquire(), true);
  assert.equal(adm.tryAcquire(), false, "bounded: excess refused");
  adm.release();
  assert.equal(adm.tryAcquire(), true);
});
test("health minimal, scope/expiry, slot reserved before body", async () => {
  const { server } = await import("./server.js");
  const http = await import("node:http");
  process.env.SSH_WINRM_EXECUTOR_ENABLED = "1";
  process.env.SSH_WINRM_EXECUTOR_TOKEN = "ssh-health-token";
  process.env.SSH_WINRM_MAX_CONCURRENT = "1";
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const auth = { authorization: "Bearer ssh-health-token",
    "content-type": "application/json" };
  try {
    assert.deepEqual(await (await fetch(baseUrl + "/health")).json(),
      { ok: true });
    const detail = await (await fetch(baseUrl + "/health",
      { headers: auth })).json();
    assert.equal(detail.executor.version, "ssh-winrm-executor-0.2.0");
    assert.ok(detail.ssh_profiles.length > 0);
    // Oversized declared body refused before reading it.
    const big = await fetch(baseUrl + "/v1/run", { method: "POST",
      headers: auth, body: "x".repeat(70000) });
    assert.equal(big.status, 413);
    // Scope: token limited to one profile.
    process.env.SSH_WINRM_EXECUTOR_TOKEN_SCOPE = "ssh:linux-inventory";
    const scoped = await fetch(baseUrl + "/v1/run", { method: "POST",
      headers: auth, body: JSON.stringify({ protocol: "winrm",
        profile: "windows-inventory" }) });
    assert.equal(scoped.status, 403);
    delete process.env.SSH_WINRM_EXECUTOR_TOKEN_SCOPE;
    // Expiry in the past fails closed.
    process.env.SSH_WINRM_EXECUTOR_TOKEN_EXPIRES_AT =
      new Date(Date.now() - 1000).toISOString();
    const expired = await fetch(baseUrl + "/v1/run", { method: "POST",
      headers: auth, body: "{}" });
    assert.equal(expired.status, 401);
    assert.match((await expired.json()).error, /expired/);
    delete process.env.SSH_WINRM_EXECUTOR_TOKEN_EXPIRES_AT;
    // Race: a slow, incomplete body holds the only slot; a second
    // request is refused 429 immediately instead of queueing.
    const slow = http.request({ host: "127.0.0.1", port, path: "/v1/run",
      method: "POST", headers: auth });
    slow.on("error", () => {});
    slow.write('{"protocol":"ssh"');
    await new Promise((r) => setTimeout(r, 150));
    const second = await fetch(baseUrl + "/v1/run", { method: "POST",
      headers: auth, body: "{}" });
    assert.equal(second.status, 429,
      "slot is reserved before the body completes");
    slow.destroy();
    await new Promise((r) => setTimeout(r, 150));
    const third = await fetch(baseUrl + "/v1/run", { method: "POST",
      headers: auth, body: "{}" });
    assert.equal(third.status, 400, "slot released after abort");
  } finally {
    await new Promise((r) => server.close(r));
    delete process.env.SSH_WINRM_EXECUTOR_ENABLED;
    delete process.env.SSH_WINRM_EXECUTOR_TOKEN;
    delete process.env.SSH_WINRM_MAX_CONCURRENT;
    delete process.env.SSH_WINRM_EXECUTOR_TOKEN_SCOPE;
    delete process.env.SSH_WINRM_EXECUTOR_TOKEN_EXPIRES_AT;
  }
});
