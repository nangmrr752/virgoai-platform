import { privateEndpoint } from "./governance.mjs";
import { pinnedFetch, isMetadataIp } from "./outbound-fetch.mjs";

export const providerModels = (config) =>
  (config.models || "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
export function providerValid(config) {
  if (!["openai-compatible", "openai", "ollama", "vllm"].includes(config.type))
    return false;
  try {
    const url = new URL(config.base_url);
    return (
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      (url.protocol === "https:" || privateEndpoint(config.base_url)) &&
      url.hostname !== "metadata.google.internal" &&
      !isMetadataIp(url.hostname) &&
      !["0.0.0.0", "[::]"].includes(url.hostname)
    );
  } catch {
    return false;
  }
}
function headers(s) {
  return {
    "Content-Type": "application/json",
    ...(s.api_key ? { Authorization: "Bearer " + s.api_key } : {}),
  };
}
const endpoint = (s, path) => s.base_url.replace(/\/+$/, "") + path;

export async function testProvider(s, opts = {}) {
  const ids = await discoverProvider(s, opts);
  if (!ids) return "Failed";
  return providerModels(s).every((id) => ids.includes(id))
    ? "Connected"
    : "Model missing";
}

export async function discoverProvider(s, { env = process.env, request = null } = {}) {
  if (!providerValid(s)) return null;
  const res = request
    ? await request(endpoint(s, "/models"), {
        headers: headers(s),
        redirect: "error",
        signal: AbortSignal.timeout(7000),
      })
    : await pinnedFetch(endpoint(s, "/models"), {
        headers: headers(s),
        redirect: "error",
        timeoutMs: 7000,
        maxBodyBytes: 1048576,
        env,
        label: "AI provider",
      });
  if (!res.ok) {
    await res.body?.cancel();
    return null;
  }
  let body = "";
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    body += decoder.decode(chunk, { stream: true });
    if (body.length > 1048576) throw Error("Model list too large");
  }
  return JSON.parse(body + decoder.decode())
    .data.map((m) => m?.id)
    .filter(
      (id) => typeof id === "string" && id.length > 0 && id.length <= 256,
    );
}

export async function providerPool(rows, team, model) {
  const entries = await rows(
    `select name,enabled,config,updated::text revision from settings
    where kind='provider' and config->>'team'=$1 and config->'route'='true'::jsonb order by name`,
    team,
  );
  const matches = entries.filter((s) =>
    providerModels(s.config).includes(model),
  );
  // A configured private pool never spills over to an external host, even when disabled.
  const local = matches.some((s) => privateEndpoint(s.config.base_url));
  const pool = matches.filter(
    (s) =>
      s.enabled &&
      privateEndpoint(s.config.base_url) === local &&
      providerValid(s.config),
  );
  pool.sort((a, b) => Number(!!a.config.backup) - Number(!!b.config.backup));
  return { configured: matches.length > 0, local, pool };
}

export function gateway({
  rows,
  settings,
  ai,
  check,
  event,
  request = null,
  env = process.env,
  now = Date.now,
}) {
  // Default transport is the pinned fetch: a private/local provider
  // (Ollama/vLLM) only answers when its address is inside the operator
  // OUTBOUND_ALLOW_PRIVATE_CIDRS opt-in; metadata is always refused.
  // No body cap/timeout here — chat streams, bounded by the caller's
  // signal. An injected request is a trusted test seam.
  if (!request)
    request = (url, opts) => pinnedFetch(url, {
      ...opts, env, label: "AI provider", timeoutMs: 0 });
  const cursors = new Map();
  const circuits = new Map();
  const paused = (state) => state?.probing || state?.until > now();
  function update(key, previous, outcome, retryAfter) {
    // Ignore late responses from requests that started before the circuit opened.
    const current = circuits.get(key);
    if ((current?.until || previous?.until) && current !== previous) return;
    if (!outcome) {
      circuits.delete(key);
      return;
    }
    const failures = (current?.failures || 0) + 1;
    const wait = Math.max(failures >= 3 ? 30000 : 0, retryAfter);
    if (!current && circuits.size >= 4096)
      circuits.delete(circuits.keys().next().value);
    circuits.set(key, { failures, outcome, until: wait ? now() + wait : 0 });
  }
  route.health = (team) => {
    const result = [];
    for (const [key, state] of circuits) {
      if (!state.until) continue;
      const [workspace, model, name, revision] = JSON.parse(key);
      if (workspace === team)
        result.push({
          model,
          name,
          revision,
          until: state.until,
          outcome: state.outcome,
          probing: !!state.probing,
        });
    }
    return result;
  };
  return route;
  async function route(data, signal, user, privateOnly = false) {
    const { configured, local, pool } = await providerPool(
      rows,
      user.team,
      data.model,
    );
    if (!configured) return null;
    check(
      !privateOnly || local,
      "This workload requires a private model endpoint",
      403,
    );
    check(pool.length, "No enabled gateway provider for this model", 503);
    const key = JSON.stringify([user.team, data.model]);
    const cursor = cursors.get(key) || 0;
    function rotate(entries) {
      if (!entries.length) return [];
      const start = cursor % entries.length;
      return entries.slice(start).concat(entries.slice(0, start));
    }
    const circuitId = (entry) =>
      JSON.stringify([user.team, data.model, entry.name, entry.revision]);
    const primary = rotate(pool.filter((p) => !p.config.backup)).filter(
      (p) => !paused(circuits.get(circuitId(p))),
    );
    const backups = rotate(pool.filter((p) => p.config.backup)).filter(
      (p) => !paused(circuits.get(circuitId(p))),
    );
    // Keep the last attempt available for standby if primaries fail.
    const ordered = backups.length
      ? [...primary.slice(0, 2), ...backups, ...primary.slice(2)]
      : primary;
    if (cursors.size >= 4096) cursors.clear();
    cursors.set(key, cursor + 1);
    let attempts = 0;
    for (let i = 0; i < ordered.length && attempts < 3; i++) {
      signal?.throwIfAborted();
      const entry = ordered[i];
      const id = circuitId(entry);
      if (paused(circuits.get(id))) continue;
      const s = await settings.read("provider", entry.name);
      check(
        s?.enabled &&
          s.revision === entry.revision &&
          s.team === user.team &&
          s.route &&
          providerValid(s) &&
          providerModels(s).includes(data.model),
        "Provider changed. Retry the request.",
        409,
      );
      const payload = await ai.enforce(
        user,
        "/chat/completions",
        data,
        s.base_url,
      );
      // Recheck after async policy checks. Only one real request may probe recovery.
      const state = circuits.get(id);
      if (paused(state)) continue;
      signal?.throwIfAborted();
      if (state?.until) state.probing = true;
      attempts++;
      const timeout = new AbortController();
      const timer = setTimeout(() => timeout.abort(), 30000);
      const started = Date.now();
      let response,
        failure = "Connection failed";
      try {
        response = await request(endpoint(s, "/chat/completions"), {
          method: "POST",
          headers: headers(s),
          redirect: "manual",
          body: JSON.stringify(payload),
          signal: signal
            ? AbortSignal.any([signal, timeout.signal])
            : timeout.signal,
        });
      } catch (error) {
        if (signal?.aborted && state) state.probing = false;
        signal?.throwIfAborted();
        failure = connectionIssue(error, timeout.signal.aborted);
      } finally {
        clearTimeout(timer);
      }
      const outcome = response ? "HTTP " + response.status : failure;
      const transient =
        !response || response.status === 429 || response.status >= 500;
      const delay = [429, 503].includes(response?.status)
        ? retryDelay(response.headers?.get("retry-after"), now())
        : 0;
      update(id, state, transient ? outcome : null, delay);
      await event(
        { user },
        "Gateway",
        entry.name + " · " + outcome + " · attempt " + attempts,
        Date.now() - started,
      );
      if (response?.ok) {
        response.endpointClass = local ? "private" : "external";
        return response;
      }
      await response?.body?.cancel();
      if (response && response.status !== 429 && response.status < 500)
        check(false, "Provider returned HTTP " + response.status, 502);
    }
    check(attempts, "Gateway providers cooling down. Retry later.", 503);
    check(false, "Gateway providers unavailable. Try again later.", 503);
  }
}

function retryDelay(value, now) {
  if (!value) return 0;
  const ms = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - now;
  return Math.min(300000, Math.max(0, ms || 0));
}

export function connectionIssue(error, timedOut = false) {
  if (error?.code === "SSRF_GUARD")
    return "Private endpoint outside OUTBOUND_ALLOW_PRIVATE_CIDRS opt-in";
  const code = error?.cause?.code;
  if (
    timedOut ||
    error?.name === "TimeoutError" ||
    ["ETIMEDOUT", "UND_ERR_CONNECT_TIMEOUT"].includes(code)
  )
    return "Timed out";
  if (["ENOTFOUND", "EAI_AGAIN"].includes(code)) return "DNS lookup failed";
  if (code === "ECONNREFUSED") return "Connection refused";
  if (
    [
      "CERT_HAS_EXPIRED",
      "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
      "DEPTH_ZERO_SELF_SIGNED_CERT",
    ].includes(code)
  )
    return "Certificate rejected";
  return "Connection failed";
}
