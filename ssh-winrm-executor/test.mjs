import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import https from "node:https";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { assertJob, hostKeyFingerprint, runJob, SSH_PROFILES,
  WINRM_PROFILES } from "./server.js";
import { md4, ntlmType1, ntlmType3, parseNtlmType2 } from "./ntlm.js";

const hostKey = Buffer.from("virgo-test-host-key-material-0123456789").toString("base64");
const fingerprint = hostKeyFingerprint(hostKey);
process.env.SSH_WINRM_ALLOWED_HOSTS = "192.0.2.30,192.0.2.31,192.0.2.40,win.example.com,app.example.com,127.0.0.1";

test("fixed profiles only; credential values and unpinned SSH refused", () => {
  assert.ok(SSH_PROFILES["linux-security"].commands.includes("ss -tulpn"));
  assert.ok(SSH_PROFILES["docker-host"]);
  assert.ok(WINRM_PROFILES["windows-security"]);
  const base = { protocol: "ssh", profile: "linux-inventory",
    host: "192.0.2.30", username: "ops",
    credential_ref: "SSH_APP_SERVER_KEY", allow_private: true,
    host_key_fingerprint: fingerprint };
  assert.equal(assertJob(base, process.env).profile, "linux-inventory");
  assert.throws(() => assertJob({ ...base, command: "id" }, process.env),
    /Arbitrary command/);
  assert.throws(() => assertJob({ ...base, password: "x" }, process.env),
    /credential-value/);
  assert.throws(() => assertJob({ ...base, host_key_fingerprint: "" }, process.env),
    /unpinned SSH/);
  assert.throws(() => assertJob({ protocol: "winrm",
    profile: "windows-inventory", host: "192.0.2.40", port: 5985,
    username: "ops", credential_ref: "WINRM_APP_PASSWORD", allow_private: true,
    winrm_auth: "basic" }, process.env), /HTTPS/);
  assert.throws(() => assertJob({ ...base, host: "169.254.169.254",
    allow_private: true }, { SSH_WINRM_ALLOW_ANY_HOST: "1" }), /always refused/);
  assert.throws(() => assertJob({ ...base, host: "::ffff:a9fe:a9fe",
    allow_private: true }, { SSH_WINRM_ALLOW_ANY_HOST: "1" }), /always refused/);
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
    `#!/bin/sh\nprintf '%s ssh-ed25519 ${hostKey}\\n' "$4"\n`,
    { mode: 0o755 });
  await fs.writeFile(ssh, `#!/bin/sh
printf 'argv:%s\\n' "$*"
printf 'host fixture-app-01 password=%s ops@example.com\\n' "$VIRGO_SSH_PASSWORD"
`, { mode: 0o755 });
  return { keyscan, ssh };
}

test("SSH executor pins host key, uses env-ref password, redacts output", async (t) => {
  const bins = await fakeSshBinaries(t);
  const env = { ...process.env, SSH_APP_PASSWORD: "fixture-ssh-secret" };
  const job = { protocol: "ssh", profile: "linux-inventory",
    host: "app.example.com", resolved_ip: "192.0.2.30",
    username: "ops", credential_ref: "SSH_APP_PASSWORD", allow_private: true,
    host_key_fingerprint: fingerprint, timeout_seconds: 10 };
  const r = await runJob(job, { env, sshBin: bins.ssh,
    keyscanBin: bins.keyscan });
  assert.equal(r.proof, "live-read");
  assert.equal(r.auth, "password");
  assert.equal(r.commands.length, 5);
  assert.match(r.output, /StrictHostKeyChecking=yes/);
  assert.match(r.output, /UserKnownHostsFile=/);
  assert.ok(!r.output.includes("fixture-ssh-secret"));
  assert.ok(!r.output.includes("ops@example.com"));
  await assert.rejects(() => runJob({ ...job,
    host_key_fingerprint: "SHA256:" + "A".repeat(43) },
    { env, sshBin: bins.ssh, keyscanBin: bins.keyscan }),
    /fingerprint mismatch/);
  await assert.rejects(() => runJob({ ...job,
    credential_ref: "SSH_MISSING_KEY" },
    { env, sshBin: bins.ssh, keyscanBin: bins.keyscan }),
    /is not set/);
});

test("SSH executor accepts private key from env ref and cleans temp files", async (t) => {
  const bins = await fakeSshBinaries(t);
  const env = { ...process.env,
    SSH_APP_KEY: "-----BEGIN OPENSSH PRIVATE KEY-----\nfixture\n-----END OPENSSH PRIVATE KEY-----" };
  const r = await runJob({ protocol: "ssh", profile: "docker-host",
    host: "192.0.2.31", username: "ops", credential_ref: "SSH_APP_KEY", allow_private: true,
    host_key_fingerprint: fingerprint, timeout_seconds: 10 },
    { env, sshBin: bins.ssh, keyscanBin: bins.keyscan });
  assert.equal(r.auth, "publickey");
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
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  return { port: server.address().port, seen };
}

for (const authMode of ["basic", "ntlm"]) {
  test(`WinRM HTTPS ${authMode} fixed profile via WS-Man stub`, async (t) => {
    const stub = await winrmStub(t, authMode);
    const env = { ...process.env,
      WINRM_APP_PASSWORD: "fixture-winrm-secret" };
    const r = await runJob({ protocol: "winrm",
      profile: "windows-inventory", host: "127.0.0.1", port: stub.port,
      username: authMode === "ntlm" ? "EXAMPLE\\ops" : "ops",
      credential_ref: "WINRM_APP_PASSWORD", winrm_auth: authMode,
      allow_private: true, allow_self_signed: true,
      timeout_seconds: 10 }, { env });
    assert.equal(r.proof, "live-read");
    assert.equal(r.auth, authMode);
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
