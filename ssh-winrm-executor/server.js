// Virgo SSH/WinRM executor (isolated sidecar).
// The platform sends only {protocol, profile, host, username,
// credential_ref, host_key_fingerprint / winrm_auth}. Fixed command
// strings live in profiles.js here; arbitrary shell/PowerShell,
// command fields and credential values in the job are refused.
// Credentials are read only from this executor's environment by ref.
import http from "node:http";
import https from "node:https";
import net from "node:net";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { lookup } from "node:dns/promises";
import { pathToFileURL } from "node:url";
import { SSH_PROFILES, WINRM_PROFILES } from "./profiles.js";
import { ntlmType1, ntlmType3, parseNtlmType2 } from "./ntlm.js";

export { SSH_PROFILES, WINRM_PROFILES };
const HOST_RE = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const REF_RE = /^[A-Z][A-Z0-9_]{2,127}$/;
const SECRET_RE = /(sk-[a-z0-9]{16,}|ghp_[a-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [^-]+-----|password\s*[:=]\s*\S+|api[_-]?key\s*[:=]\s*\S+|authorization\s*[:=]\s*\S+)/gi;
const clamp = (v, lo, hi, d) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
};
const clean = (v, max = 300) => String(v ?? "").trim().slice(0, max);
export function redact(value, max = 16384, secret = "") {
  let out = String(value ?? "").slice(0, max);
  if (secret && secret.length >= 4) out = out.split(secret).join("[redacted]");
  return out.replace(SECRET_RE, "[redacted]")
    .replace(/\b(token|secret|cookie)\s*[:=]\s*\S+/gi, "$1=[redacted]")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email redacted]");
}
function ipv6Groups(host){
 let v=String(host).toLowerCase().replace(/^\[|\]$/g,"").split("%")[0];
 const dotted=v.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
 if(dotted){const p=dotted[2].split(".").map(Number);
  v=dotted[1]+((p[0]<<8)|p[1]).toString(16)+":"+((p[2]<<8)|p[3]).toString(16);}
 const [left,right]=v.split("::");
 const l=left?left.split(":").filter(Boolean):[],r=right?right.split(":").filter(Boolean):[];
 if(!v.includes("::"))return l.length===8?l.map(x=>parseInt(x,16)):null;
 const fill=8-l.length-r.length;if(fill<0)return null;
 return [...l,...Array(fill).fill("0"),...r].map(x=>parseInt(x,16));}
function embeddedIpv4(g){
 const mapped=g.slice(0,5).every(x=>x===0)&&g[5]===0xffff;
 const nat64=g[0]===0x64&&g[1]===0xff9b&&g.slice(2,6).every(x=>x===0);
 const compat=g.slice(0,6).every(x=>x===0)&&!(g[6]===0&&g[7]<=1);
 if(mapped||nat64||compat)return [g[6]>>8,g[6]&255,g[7]>>8,g[7]&255];
 if(g[0]===0x2002)return [g[1]>>8,g[1]&255,g[2]>>8,g[2]&255];
 return null;}
function privateIpv4(a,b,c=0){
 return a===0||a===10||a===127||(a===100&&b>=64&&b<=127)||
  (a===169&&b===254)||(a===172&&b>=16&&b<=31)||
  (a===192&&(b===0||b===168||(b===88&&c===99)))||
  (a===198&&[18,19,51].includes(b))||(a===203&&b===0)||a>=224;}
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) { const [a,b,c]=ip.split(".").map(Number); return privateIpv4(a,b,c); }
  if (net.isIP(ip)===6) {
    const g=ipv6Groups(ip); if(!g||g.some(Number.isNaN)) return true;
    const embedded=embeddedIpv4(g); if(embedded) return privateIpv4(...embedded);
    return g.every(x=>x===0)||(g.slice(0,7).every(x=>x===0)&&g[7]===1)||
      (g[0]>=0xfe80&&g[0]<=0xfebf)||(g[0]&0xfe00)===0xfc00||(g[0]&0xff00)===0xff00||
      (g[0]===0x2001&&g[1]===0xdb8)||g[0]===0x2002||(g[0]===0x64&&g[1]===0xff9b);
  }
  return false;
}
function isLinkLocal(ip){
 if(net.isIPv4(ip))return ip.startsWith("169.254.");
 const g=ipv6Groups(ip);if(!g)return false;
 const embedded=embeddedIpv4(g);
 return (g[0]>=0xfe80&&g[0]<=0xfebf)||(embedded&&embedded[0]===169&&embedded[1]===254);}

function assertAddressAllowed(ip, allowPrivate, host) {
  if (isLinkLocal(ip))
    throw Error("Link-local/metadata addresses are always refused");
  if (isPrivateIp(ip) && !allowPrivate)
    throw Error(`${host} resolves to private/reserved ${ip}; explicit private-network opt-in is required`);
}
export function assertJob(body, env = process.env) {
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw Error("Job must be an object");
  for (const key of Object.keys(body))
    if (/^(command|commands|shell|argv|script|powershell|password|token|secret|private_key|credential)$/i.test(key))
      throw Error("Arbitrary command and credential-value fields are refused; send a fixed profile and credential_ref only");
  const protocol = clean(body.protocol, 20).toLowerCase();
  if (!["ssh", "winrm"].includes(protocol))
    throw Error("Protocol must be ssh or winrm");
  const profile = clean(body.profile, 80);
  const profiles = protocol === "ssh" ? SSH_PROFILES : WINRM_PROFILES;
  if (!profiles[profile])
    throw Error(`Profile is not in the fixed ${protocol} catalog`);
  const host = clean(body.host, 253).toLowerCase()
    .replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host || (!net.isIP(host) && !HOST_RE.test(host)))
    throw Error("Enter a valid hostname or IP address");
  const allowed = String(env.SSH_WINRM_ALLOWED_HOSTS || "")
    .split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (!allowed.length && env.SSH_WINRM_ALLOW_ANY_HOST !== "1")
    throw Error("SSH_WINRM_ALLOWED_HOSTS must list target hosts (or set SSH_WINRM_ALLOW_ANY_HOST=1 for an isolated lab)");
  if (allowed.length && !allowed.includes(host))
    throw Error("Target host is not on the executor allowlist");
  const username = clean(body.username, 160);
  if (!username || /[\s\x00-\x1f\x7f]/.test(username))
    throw Error("A valid username is required");
  const credentialRef = clean(body.credential_ref, 128);
  if (!REF_RE.test(credentialRef) ||
      !/^(SSH|WINRM)_[A-Z0-9_]+$/.test(credentialRef) ||
      credentialRef === "SSH_WINRM_EXECUTOR_TOKEN" ||
      /(^|_)(TOKEN|SECRET|API_KEY|ACCESS_KEY)($|_)/.test(credentialRef))
    throw Error("credential_ref must use the SSH_/WINRM_ credential namespace, e.g. SSH_APP_SERVER_KEY (executor tokens and unrelated secrets are refused)");
  const bindings = String(env.SSH_WINRM_CREDENTIAL_BINDINGS || "")
    .split(",").map((x) => x.trim()).filter(Boolean);
  if (bindings.length && !bindings.some((entry) => {
    const [ref, hosts] = entry.split("=");
    return ref === credentialRef &&
      String(hosts || "").split("|").map((x) => x.trim().toLowerCase()).includes(host);
  })) throw Error("credential_ref is not bound to this target host by SSH_WINRM_CREDENTIAL_BINDINGS");
  const port = clamp(body.port, 1, 65535, protocol === "winrm" ? 5986 : 22);
  const resolvedIp = clean(body.resolved_ip, 80);
  if (resolvedIp && !net.isIP(resolvedIp))
    throw Error("resolved_ip must be an IP address");
  const allowPrivate = body.allow_private === true;
  if (net.isIP(host)) assertAddressAllowed(host, allowPrivate, host);
  if (resolvedIp) assertAddressAllowed(resolvedIp, allowPrivate, host);
  const job = { protocol, profile, host, port, username,
    credential_ref: credentialRef, resolved_ip: resolvedIp || "",
    allow_private: allowPrivate,
    allow_self_signed: body.allow_self_signed === true,
    timeout_seconds: clamp(body.timeout_seconds, 5, 120, 30),
    max_output_bytes: clamp(body.max_output_bytes, 1024, 65536, 16384) };
  if (protocol === "ssh") {
    const fingerprint = clean(body.host_key_fingerprint, 100);
    if (!/^SHA256:[A-Za-z0-9+/]{43}=?$/.test(fingerprint))
      throw Error("SSH host_key_fingerprint is required (SHA256:...) — unpinned SSH is refused");
    job.host_key_fingerprint = fingerprint.replace(/=$/, "");
  } else {
    if (port === 5985)
      throw Error("WinRM HTTP (5985) is refused; use HTTPS (5986)");
    const auth = clean(body.winrm_auth || "ntlm", 20).toLowerCase();
    if (!["ntlm", "basic"].includes(auth))
      throw Error("winrm_auth must be explicitly ntlm or basic");
    job.winrm_auth = auth;
  }
  return job;
}
function credentialFor(job, env) {
  const value = env[job.credential_ref];
  if (!value) throw Error(
    `Executor environment variable ${job.credential_ref} is not set`);
  if (String(value).length > 20000)
    throw Error(`Executor credential ${job.credential_ref} is too large`);
  return String(value);
}
export function hostKeyFingerprint(base64Key) {
  return "SHA256:" + crypto.createHash("sha256")
    .update(Buffer.from(base64Key, "base64")).digest("base64")
    .replace(/=$/, "");
}
function runProcess(bin, args, { timeoutMs, cap, env, secret = "" }) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { shell: false,
      env: { PATH: env.PATH || "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
        HOME: env.HOME || "/tmp", LANG: "C.UTF-8", ...env.extra },
      stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "", truncated = false, settled = false;
    const append = (current, chunk) => {
      if (current.length >= cap) { truncated = true; return current; }
      const next = current + chunk.toString("utf8");
      if (next.length > cap) truncated = true;
      return next.slice(0, cap);
    };
    child.stdout.on("data", (c) => { stdout = append(stdout, c); });
    child.stderr.on("data", (c) => { stderr = append(stderr, c); });
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 1000).unref?.();
    }, timeoutMs);
    child.once("error", (e) => {
      if (settled) return; settled = true; clearTimeout(timer);
      reject(Error(`Failed to start ${path.basename(bin)}: ${e.code || e.message}`));
    });
    child.once("close", (code, signal) => {
      if (settled) return; settled = true; clearTimeout(timer);
      resolve({ exit_code: code, signal,
        stdout: redact(stdout, cap, secret),
        stderr: redact(stderr, cap, secret), truncated });
    });
  });
}
async function runSsh(job, credential, opts) {
  const env = opts.env || process.env;
  const started = Date.now();
  const deadline = started + job.timeout_seconds * 1000;
  const remaining = () => Math.max(1000, deadline - Date.now());
  const target = job.resolved_ip || job.host;
  const keyscan = await runProcess(opts.keyscanBin || env.SSH_KEYSCAN_BIN ||
    "/usr/bin/ssh-keyscan",
    ["-T", String(Math.min(10, job.timeout_seconds)), "-p", String(job.port),
      target],
    { timeoutMs: remaining(), cap: 65536, env });
  const keys = keyscan.stdout.split("\n").map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const parts = line.split(/\s+/);
      return parts.length >= 3 ? { host: parts[0], type: parts[1],
        key: parts[2], fingerprint: hostKeyFingerprint(parts[2]) } : null;
    }).filter(Boolean);
  const pinned = keys.find((k) => k.fingerprint === job.host_key_fingerprint);
  if (!pinned) throw Error(
    `SSH host key fingerprint mismatch for ${job.host}; observed ` +
    (keys.map((k) => k.fingerprint).join(", ") || "no host key"));
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "virgo-ssh-"));
  try {
    await fs.chmod(dir, 0o700);
    const knownHosts = path.join(dir, "known_hosts");
    const names = [...new Set([job.host, target])];
    const lines = names.flatMap((name) => [
      `${name} ${pinned.type} ${pinned.key}`,
      ...(job.port !== 22 ? [`[${name}]:${job.port} ${pinned.type} ${pinned.key}`] : [])]);
    await fs.writeFile(knownHosts, lines.join("\n") + "\n", { mode: 0o600 });
    const isKey = /PRIVATE KEY-----/.test(credential) ||
      (credential.startsWith("/") && !credential.includes("\n"));
    let identity = "", extraEnv = {};
    if (isKey) {
      if (credential.startsWith("/") && !credential.includes("\n")) {
        await fs.access(credential).catch(() => {
          throw Error(`SSH identity file named by ${job.credential_ref} is not readable in the executor`);
        });
        identity = credential;
      } else {
        identity = path.join(dir, "identity");
        await fs.writeFile(identity, credential.endsWith("\n") ?
          credential : credential + "\n", { mode: 0o600 });
      }
    } else {
      extraEnv = { VIRGO_SSH_PASSWORD: credential,
        SSH_ASKPASS: opts.askpassBin || env.SSH_ASKPASS_BIN ||
          new URL("./askpass.js", import.meta.url).pathname,
        SSH_ASKPASS_REQUIRE: "force", DISPLAY: ":0" };
    }
    const commands = SSH_PROFILES[job.profile].commands;
    const perCommandCap = Math.max(1024,
      Math.floor(job.max_output_bytes / commands.length));
    const results = [];
    for (const command of commands) {
      const args = ["-o", "StrictHostKeyChecking=yes",
        "-o", "GlobalKnownHostsFile=/dev/null",
        "-o", `UserKnownHostsFile=${knownHosts}`,
        "-o", `HostKeyAlias=${job.host}`,
        "-o", `ConnectTimeout=${Math.min(15, job.timeout_seconds)}`,
        "-o", "ServerAliveInterval=5", "-o", "ServerAliveCountMax=2",
        "-o", "LogLevel=ERROR",
        ...(isKey ? ["-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes",
          "-o", "PreferredAuthentications=publickey", "-i", identity]
          : ["-o", "PreferredAuthentications=password,keyboard-interactive",
            "-o", "NumberOfPasswordPrompts=1"]),
        "-p", String(job.port), "-l", job.username, target, command];
      const r = await runProcess(opts.sshBin || env.SSH_BIN || "/usr/bin/ssh",
        args, { timeoutMs: remaining(), cap: perCommandCap,
          env: { ...env, extra: extraEnv }, secret: credential });
      results.push({ command, ...r });
      if (r.exit_code === 255 && !r.stdout)
        throw Error(`SSH transport/auth failed for ${job.host}: ` +
          redact(r.stderr || "exit 255", 500, credential));
      if (Date.now() >= deadline) break;
    }
    return { ok: true, executed: true, proof: "live-read",
      protocol: "ssh", profile: job.profile, host: job.host,
      port: job.port, auth: isKey ? "publickey" : "password",
      host_key_fingerprint: pinned.fingerprint,
      duration_ms: Date.now() - started, commands: results,
      output: redact(results.map((r) =>
        `$ ${r.command}\n${r.stdout}${r.stderr ? `\n[stderr] ${r.stderr}` : ""}`)
        .join("\n"), job.max_output_bytes, credential) };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

const xmlEscape = (v) => String(v).replace(/&/g, "&amp;")
  .replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const xmlText = (xml, tag) => {
  const m = String(xml).match(new RegExp(
    `<(?:[A-Za-z0-9_-]+:)?${tag}(?:\\s[^>]*)?>([^<]*)</(?:[A-Za-z0-9_-]+:)?${tag}>`));
  return m ? m[1].trim() : "";
};
function soapEnvelope(action, body, shellId = "") {
  const selector = shellId ? `<w:SelectorSet><w:Selector Name="ShellId">${xmlEscape(shellId)}</w:Selector></w:SelectorSet>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>` +
    `<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" ` +
    `xmlns:w="http://schemas.dmtf.org/wbem/wsman/1/wsman.xsd" ` +
    `xmlns:a="http://schemas.xmlsoap.org/ws/2004/08/addressing" ` +
    `xmlns:rsp="http://schemas.microsoft.com/wbem/wsman/1/windows/shell">` +
    `<s:Header><a:To>https://schemas.microsoft.com/wbem/wsman/1/windows/shell</a:To>` +
    `<w:ResourceURI s:mustUnderstand="true">http://schemas.microsoft.com/wbem/wsman/1/windows/shell/cmd</w:ResourceURI>` +
    `<a:ReplyTo><a:Address s:mustUnderstand="true">http://schemas.xmlsoap.org/ws/2004/08/addressing/role/anonymous</a:Address></a:ReplyTo>` +
    `<a:Action s:mustUnderstand="true">${action}</a:Action>` +
    `<w:MaxEnvelopeSize s:mustUnderstand="true">153600</w:MaxEnvelopeSize>` +
    `<a:MessageID>uuid:${crypto.randomUUID()}</a:MessageID>` +
    `<w:Locale xml:lang="en-US" s:mustUnderstand="false"/>` +
    `<w:OperationTimeout>PT60S</w:OperationTimeout>${selector}</s:Header>` +
    `<s:Body>${body}</s:Body></s:Envelope>`;
}
async function resolveWinrmIp(job, opts) {
  if (job.resolved_ip) return job.resolved_ip;
  if (net.isIP(job.host)) return job.host;
  const records = await (opts.resolve || lookup)(job.host,
    { all: true, verbatim: true }).catch((e) => {
      throw Error(`DNS lookup failed for ${job.host}: ${e.code || e.message}`);
    });
  const addresses = [...new Set(records.map((r) => r.address))];
  if (!addresses.length) throw Error(`DNS lookup returned no addresses for ${job.host}`);
  for (const ip of addresses) assertAddressAllowed(ip, job.allow_private, job.host);
  return addresses.find((a) => net.isIPv4(a)) || addresses[0];
}
async function runWinrm(job, credential, opts) {
  const env = opts.env || process.env;
  const started = Date.now();
  const ip = await resolveWinrmIp(job, opts);
  const agent = new https.Agent({ keepAlive: true, maxSockets: 1 });
  let ca = opts.ca;
  if (!ca && env.SSH_WINRM_CA_FILE)
    ca = await fs.readFile(env.SSH_WINRM_CA_FILE);
  const basic = "Basic " + Buffer.from(
    `${job.username}:${credential}`).toString("base64");
  let ntlmHeader = "";
  const rawRequest = (body, authorization = "") => new Promise((resolve, reject) => {
    const req = https.request({ host: ip, port: job.port, path: "/wsman",
      method: "POST", agent,
      servername: net.isIP(job.host) ? undefined : job.host,
      rejectUnauthorized: !job.allow_self_signed, ca,
      timeout: Math.max(1000, job.timeout_seconds * 1000 -
        (Date.now() - started)),
      headers: { host: net.isIPv6(job.host) ? `[${job.host}]:${job.port}` :
          `${job.host}:${job.port}`,
        "content-type": "application/soap+xml;charset=UTF-8",
        "content-length": Buffer.byteLength(body),
        "user-agent": "Virgo-SSHWinRMExecutor/1.0",
        ...(authorization ? { authorization } : {}) } }, (resp) => {
      const chunks = []; let size = 0;
      resp.on("data", (c) => { size += c.length;
        if (size <= 1048576) chunks.push(c); });
      resp.on("end", () => resolve({ status: resp.statusCode,
        headers: resp.headers,
        text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.once("timeout", () => req.destroy(Error("WinRM request timed out")));
    req.once("error", (e) => reject(Error(
      `WinRM HTTPS request failed: ${e.code || e.message}`)));
    req.end(body);
  });
  async function request(action, body, shellId = "") {
    const envelope = soapEnvelope(action, body, shellId);
    if (job.winrm_auth === "basic") {
      const r = await rawRequest(envelope, basic);
      if (r.status === 401) throw Error("WinRM Basic authentication was rejected");
      return r;
    }
    let r = await rawRequest(envelope, ntlmHeader);
    if (r.status !== 401) return r;
    r = await rawRequest(envelope, "Negotiate " + ntlmType1());
    const challenge = String(r.headers["www-authenticate"] || "")
      .match(/(?:Negotiate|NTLM)\s+([A-Za-z0-9+/=]+)/i)?.[1];
    if (r.status !== 401 || !challenge)
      throw Error("WinRM NTLM authentication was rejected (no Type 2 challenge)");
    ntlmHeader = "Negotiate " + ntlmType3({ username: job.username,
      password: credential, type2: parseNtlmType2(challenge) });
    r = await rawRequest(envelope, ntlmHeader);
    if (r.status === 401) throw Error("WinRM NTLM authentication was rejected");
    return r;
  }
  const expectOk = (r, what) => {
    if (r.status < 200 || r.status >= 300)
      throw Error(`WinRM ${what} failed with HTTP ${r.status}: ` +
        redact(xmlText(r.text, "Text") || r.text, 500, credential));
    return r.text;
  };
  let shellId = "";
  try {
    const create = expectOk(await request(
      "http://schemas.xmlsoap.org/ws/2004/09/transfer/Create",
      `<rsp:Shell><rsp:InputStreams>stdin</rsp:InputStreams>` +
      `<rsp:OutputStreams>stdout stderr</rsp:OutputStreams></rsp:Shell>`),
      "shell create");
    shellId = xmlText(create, "ShellId");
    if (!shellId) throw Error("WinRM shell create returned no ShellId");
    const commands = WINRM_PROFILES[job.profile].commands;
    const perCommandCap = Math.max(1024,
      Math.floor(job.max_output_bytes / commands.length));
    const results = [];
    for (const command of commands) {
      const script = `$ErrorActionPreference='Continue'; try { ${command} | Out-String -Width 200 } catch { Write-Output $_.Exception.Message }`;
      const encoded = Buffer.from(script, "utf16le").toString("base64");
      const commandXml = expectOk(await request(
        "http://schemas.microsoft.com/wbem/wsman/1/windows/shell/Command",
        `<rsp:CommandLine><rsp:Command>powershell.exe</rsp:Command>` +
        `<rsp:Arguments>-NoLogo -NoProfile -NonInteractive -EncodedCommand ${encoded}</rsp:Arguments></rsp:CommandLine>`,
        shellId), "command create");
      const commandId = xmlText(commandXml, "CommandId");
      if (!commandId) throw Error("WinRM command create returned no CommandId");
      let stdout = "", stderr = "", exitCode = null, done = false;
      while (!done) {
        if (Date.now() - started > job.timeout_seconds * 1000)
          throw Error("WinRM profile timed out");
        const receive = await request(
          "http://schemas.microsoft.com/wbem/wsman/1/windows/shell/Receive",
          `<rsp:Receive><rsp:DesiredStream CommandId="${xmlEscape(commandId)}">stdout stderr</rsp:DesiredStream></rsp:Receive>`,
          shellId);
        if (receive.status === 500 &&
            /OperationTimeout|timed out/i.test(receive.text)) continue;
        const xml = expectOk(receive, "receive");
        for (const m of xml.matchAll(
          /<(?:[A-Za-z0-9_-]+:)?Stream[^>]*Name="(stdout|stderr)"[^>]*>([^<]*)<\/(?:[A-Za-z0-9_-]+:)?Stream>/g)) {
          const text = Buffer.from(m[2], "base64").toString("utf8");
          if (m[1] === "stdout") stdout = (stdout + text).slice(0, perCommandCap);
          else stderr = (stderr + text).slice(0, perCommandCap);
        }
        done = /CommandState[^>]*State="[^"]*\/Done"/.test(xml) ||
          /<[^>]*CommandState[^>]*Done/.test(xml);
        const code = xmlText(xml, "ExitCode");
        if (code !== "") exitCode = Number(code);
        if (!done) await new Promise((r) => setTimeout(r, 100));
      }
      results.push({ command, exit_code: exitCode,
        stdout: redact(stdout, perCommandCap, credential),
        stderr: redact(stderr, perCommandCap, credential),
        truncated: stdout.length >= perCommandCap ||
          stderr.length >= perCommandCap });
    }
    return { ok: true, executed: true, proof: "live-read",
      protocol: "winrm", profile: job.profile, host: job.host,
      port: job.port, auth: job.winrm_auth,
      duration_ms: Date.now() - started, commands: results,
      output: redact(results.map((r) =>
        `PS> ${r.command}\n${r.stdout}${r.stderr ? `\n[stderr] ${r.stderr}` : ""}`)
        .join("\n"), job.max_output_bytes, credential) };
  } finally {
    if (shellId) {
      try {
        await request("http://schemas.xmlsoap.org/ws/2004/09/transfer/Delete",
          "", shellId);
      } catch {}
    }
    agent.destroy();
  }
}
export async function runJob(body, opts = {}) {
  const env = opts.env || process.env;
  const job = assertJob(body, env);
  const credential = credentialFor(job, env);
  return job.protocol === "ssh" ?
    runSsh(job, credential, opts) : runWinrm(job, credential, opts);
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
    if (size > 65536)
      throw Object.assign(Error("Request body too large"), { status: 413 });
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
let running = 0;
export const server = http.createServer(async (req, res) => {
  const env = process.env;
  const enabled = env.SSH_WINRM_EXECUTOR_ENABLED === "1";
  try {
    if (req.method === "GET" && req.url === "/health")
      return send(res, 200, { ok: true, enabled, stub: false,
        version: "ssh-winrm-executor-0.1.0",
        ssh_profiles: Object.keys(SSH_PROFILES),
        winrm_profiles: Object.keys(WINRM_PROFILES),
        allowlist_hosts: String(env.SSH_WINRM_ALLOWED_HOSTS || "")
          .split(",").filter(Boolean).length });
    if (req.method !== "POST" || req.url !== "/v1/run")
      return send(res, 404, { error: "not found" });
    if (!env.SSH_WINRM_EXECUTOR_TOKEN ||
        !equalSecret(req.headers.authorization,
          "Bearer " + env.SSH_WINRM_EXECUTOR_TOKEN))
      return send(res, 401, { error: "unauthorized" });
    if (!enabled)
      return send(res, 503, { error: "SSH_WINRM_EXECUTOR_ENABLED is not 1" });
    const maxConcurrent = clamp(env.SSH_WINRM_MAX_CONCURRENT, 1, 8, 2);
    if (running >= maxConcurrent)
      return send(res, 429, { error: "executor concurrency limit reached" });
    const body = await readBody(req);
    running++;
    try { return send(res, 200, await runJob(body, { env })); }
    finally { running--; }
  } catch (e) {
    return send(res, e.status || 400, { error: redact(e.message, 500) });
  }
});
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 8793);
  server.listen(port, process.env.BIND || "127.0.0.1", () =>
    console.log(`ssh-winrm-executor on ${process.env.BIND || "127.0.0.1"}:${port} enabled=${process.env.SSH_WINRM_EXECUTOR_ENABLED === "1"}`));
}
