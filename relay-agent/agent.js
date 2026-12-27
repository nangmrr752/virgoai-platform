// Virgo LAN relay agent (bundled sidecar, real fixed-profile executor).
// Runs INSIDE a site LAN and talks to Virgo outbound-only over HTTPS:
// heartbeat -> claim one queued job -> execute the fixed read profile
// against the operator-allowlisted target -> post the result. It never
// listens on a port, never runs a shell and never proxies arbitrary
// traffic. Profiles are bounded read-only SNMPv2c / HTTPS / TCP banner /
// DNS reads (see executor.js); credentials come from this agent's
// environment only, never from a job payload. Simulated results happen
// ONLY when the operator explicitly sets RELAY_EXECUTOR=stub.
import { pathToFileURL } from "node:url";
import { PROFILES, assertJob, simulateProfile, executeProfile,
  executorConfig } from "./executor.js";

export { PROFILES, assertJob, simulateProfile, executeProfile,
  executorConfig };
export const AGENT_VERSION = "relay-agent-0.2.0";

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
  return { url, token, pollSeconds: poll, executor: executorConfig(env) };
}

async function call(config, path, body) {
  const res = await fetch(`${config.url}${path}`, {
    method: "POST", redirect:"error",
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
  const mode = config.executor?.mode || "real";
  const beat = await call(config, "/api/relay/heartbeat",
    { agent_version: `${AGENT_VERSION}-${mode}` });
  const { job } = await call(config, "/api/relay/jobs/claim", {});
  if (!job) return { heartbeat: beat, claimed: false };
  let result;
  try { result = await executeProfile(job, config.executor); }
  catch (e) {
    result = { status: "failed", simulated: mode === "stub",
      executor: mode, proof: mode === "stub" ? "simulated" : "live-read",
      error: String(e.message || e).slice(0, 300) };
  }
  const posted = await call(config, `/api/relay/jobs/${job.id}/result`,
    { nonce: job.nonce, ...result });
  return { heartbeat: beat, claimed: true, job_id: job.id, posted };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = validateConfig();
  const once = process.argv.includes("--once");
  console.log(`virgo relay agent ${AGENT_VERSION} executor=${config.executor.mode}` +
    (config.executor.mode === "stub"
      ? " (explicit stub: results are simulated, no device contacted)" : ""));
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
