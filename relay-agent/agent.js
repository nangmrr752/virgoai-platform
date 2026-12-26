// Virgo LAN relay agent (bundled sidecar, stub/simulated executor).
// Runs INSIDE a site LAN and talks to Virgo outbound-only over HTTPS:
// heartbeat -> claim one queued job -> post the result. It never listens
// on a port, never runs a shell and never proxies arbitrary traffic.
// Jobs are fixed connector read profiles against targets the operator
// allowlisted in Virgo. This bundled executor is SIMULATED: it validates
// the job shape and returns a clearly labelled synthetic result instead
// of contacting a real device. Operators replace simulateProfile() with
// real read-only SNMP/HTTPS/DNS reads behind the same contract.
import { pathToFileURL } from "node:url";

export const PROFILES = ["snmp-system", "snmp-interfaces", "https-health",
  "tcp-service-banner", "dns-records", "device-inventory"];
export const AGENT_VERSION = "relay-agent-0.1.0-simulated";

export function validateConfig(env = process.env) {
  const url = String(env.VIRGO_URL || "").trim().replace(/\/$/, "");
  const token = String(env.RELAY_TOKEN || "").trim();
  if (!url) throw Error("VIRGO_URL is required (e.g. https://virgo.example.org)");
  const parsed = new URL(url);
  const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !local)
    throw Error("VIRGO_URL must be https (http is allowed only for localhost preview)");
  if (!token.startsWith("virgo_relay_"))
    throw Error("RELAY_TOKEN must be the enrollment token shown once in Virgo");
  const poll = Math.min(300, Math.max(5, Number(env.RELAY_POLL_SECONDS) || 30));
  return { url, token, pollSeconds: poll };
}

export function assertJob(job) {
  if (!job || typeof job !== "object") throw Error("No job");
  for (const key of ["command", "shell", "argv", "script", "url", "proxy"])
    if (job[key] !== undefined && String(job[key]).trim() !== "")
      throw Error(`Refusing job with "${key}": fixed read profiles only`);
  if (!PROFILES.includes(job.profile))
    throw Error(`Unknown profile ${job.profile}`);
  const host = String(job.target?.host || "");
  if (!/^[a-z0-9._-]+$/i.test(host)) throw Error("Invalid target host");
  const port = Number(job.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("Invalid target port");
  if (!job.nonce) throw Error("Job nonce is required");
  return job;
}

// Simulated executor: labelled synthetic data, no device contacted.
export function simulateProfile(job) {
  assertJob(job);
  const host = job.target.host;
  return {
    simulated: true,
    summary: `Simulated ${job.profile} read of ${host} — no real device contacted`,
    assets: [{
      external_id: host, name: job.target.name || host,
      kind: "network-device", address: host, status: "up",
      note: "Simulated relay result from bundled relay-agent stub",
    }],
    events: [{
      external_id: `relay-job-${job.id}`, severity: "info",
      title: `Relay ${job.profile} completed (simulated)`,
      summary: `${host}:${job.port} reported up by simulated executor`,
    }],
  };
}

async function call(config, path, body) {
  const res = await fetch(`${config.url}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json",
      authorization: `Bearer ${config.token}` },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Error(data.error || `Virgo returned ${res.status}`);
  return data;
}

export async function runOnce(config) {
  const beat = await call(config, "/api/relay/heartbeat",
    { agent_version: AGENT_VERSION });
  const { job } = await call(config, "/api/relay/jobs/claim", {});
  if (!job) return { heartbeat: beat, claimed: false };
  let result;
  try { result = simulateProfile(job); }
  catch (e) {
    result = { status: "failed", error: String(e.message || e).slice(0, 300) };
  }
  const posted = await call(config, `/api/relay/jobs/${job.id}/result`,
    { nonce: job.nonce, ...result });
  return { heartbeat: beat, claimed: true, job_id: job.id, posted };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = validateConfig();
  const once = process.argv.includes("--once");
  for (;;) {
    try {
      const out = await runOnce(config);
      console.log(new Date().toISOString(),
        out.claimed ? `job ${out.job_id} posted` : "heartbeat ok, no job");
    } catch (e) {
      console.error(new Date().toISOString(), "relay error:", e.message);
      if (once) process.exit(1);
    }
    if (once) break;
    await new Promise((r) => setTimeout(r, config.pollSeconds * 1000));
  }
}
