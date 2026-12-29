// Shared executor auth guard (security batch 4, Low: "executor
// tokens: no expiry/scope/rotation/rate limit, verbose
// unauthenticated /health"). Each executor package carries its own
// copy of this file (separate Docker build contexts, zero deps);
// keep the copies identical.
//
// - Failed bearer-auth attempts are rate-limited per source address
//   (default 20 failures / 60s -> 429 + Retry-After). The failure
//   table is bounded and pruned; it is per-process, so a fleet of
//   replicas limits per replica, and clients behind one NAT/proxy
//   address share a bucket — keep the executor firewalled as before.
// - Token expiry: optional <TOKEN>_EXPIRES_AT (ISO 8601) in the
//   executor environment. Past expiry (or an unparseable value)
//   fails closed. Rotation = set the new token (+ new expiry) on
//   platform and executor and restart/redeploy; there is no
//   dual-token overlap window.
// - Token scope: optional <TOKEN>_SCOPE, a comma-separated allowlist
//   of operations this token may run (exact values per executor,
//   documented in its README). Unset = every operation the executor
//   otherwise allows; set = anything not listed is 403. Scope is
//   executor-env policy, never job-asserted.
// - Provenance: job responses report the running version and, when
//   the operator sets VIRGO_EXECUTOR_IMAGE_DIGEST=sha256:<64 hex>
//   (e.g. from the deployed image digest), that digest, so the
//   platform can compare against the signed manifest. Self-reported
//   only — not an attestation.
import crypto from "node:crypto";

const digestOf = (v) => crypto.createHash("sha256")
  .update(String(v ?? "")).digest();
export function parseScope(raw) {
  const list = String(raw || "").split(",")
    .map((x) => x.trim().toLowerCase()).filter(Boolean);
  return list.length ? new Set(list) : null;
}
export function executorProvenance(env = process.env,
  defaultVersion = "") {
  const version = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,59}$/
    .test(String(env.VIRGO_EXECUTOR_VERSION || ""))
    ? String(env.VIRGO_EXECUTOR_VERSION) : defaultVersion || null;
  const rawDigest = String(env.VIRGO_EXECUTOR_IMAGE_DIGEST || "")
    .trim().toLowerCase();
  return { version,
    image_digest: /^sha256:[0-9a-f]{64}$/.test(rawDigest)
      ? rawDigest : null };
}
// Bounded admission: reserve a slot synchronously BEFORE reading the
// request body, so concurrent slow bodies cannot all pass a
// check-then-await race or queue without bound. Excess is refused
// (429) immediately; nothing waits in an unbounded queue.
export function createAdmission(limit) {
  let active = 0;
  return {
    get active() { return active; },
    tryAcquire() {
      const max = typeof limit === "function" ? limit() : limit;
      if (active >= Math.max(1, max)) return false;
      active++;
      return true;
    },
    release() { if (active > 0) active--; },
  };
}
export function contentLengthExceeds(req, cap) {
  const n = Number(req.headers?.["content-length"]);
  return Number.isFinite(n) && n > cap;
}
export function createExecutorGuard({ getToken, getScope,
  getExpiresAt, env = process.env, defaultVersion = "",
  now = () => Date.now(), maxFailures = 20, windowMs = 60000 } = {}) {
  const failures = new Map(); // address -> [failure timestamps]
  const prune = (addr, t) => {
    const list = (failures.get(addr) || [])
      .filter((x) => t - x < windowMs);
    if (list.length) failures.set(addr, list);
    else failures.delete(addr);
    return list;
  };
  const recordFailure = (addr, t) => {
    const list = prune(addr, t);
    list.push(t);
    failures.set(addr, list);
    // Bound memory under address churn: evict oldest buckets.
    while (failures.size > 1024)
      failures.delete(failures.keys().next().value);
  };
  return {
    // Returns null when authenticated, else {status, error,
    // retryAfter?}. countFailure=false is for optional-auth probes
    // (authenticated /health detail) that must not lock anyone out.
    authenticate(req, { countFailure = true } = {}) {
      const addr = String(req.socket?.remoteAddress ||
        req.connection?.remoteAddress || "unknown");
      const t = now();
      const recent = prune(addr, t);
      if (countFailure && recent.length >= maxFailures)
        return { status: 429,
          error: "too many failed authentication attempts",
          retryAfter: Math.max(1,
            Math.ceil((recent[0] + windowMs - t) / 1000)) };
      const expiresRaw = String(getExpiresAt?.() || "").trim();
      if (expiresRaw) {
        const exp = Date.parse(expiresRaw);
        if (!Number.isFinite(exp))
          return { status: 503,
            error: "executor token expiry is misconfigured" };
        if (exp <= t)
          return { status: 401, error: "executor token expired" };
      }
      const token = String(getToken?.() || "");
      const header = String(req.headers?.authorization || "");
      const presented = /^Bearer\s+(.+)$/i.exec(header)?.[1] || "";
      const ok = Boolean(token) && presented.length > 0 &&
        crypto.timingSafeEqual(digestOf(presented), digestOf(token));
      if (!ok) {
        if (countFailure) recordFailure(addr, t);
        return { status: 401, error: "unauthorized" };
      }
      return null;
    },
    // null when the operation is in scope, else a 403 result.
    authorizeScope(operation) {
      const scope = parseScope(getScope?.());
      if (!scope || scope.has(String(operation).toLowerCase()))
        return null;
      return { status: 403,
        error: "executor token scope does not allow this operation" };
    },
    provenance: () => executorProvenance(env, defaultVersion),
  };
}
export function sendAuthFailure(res, send, failure) {
  if (failure.retryAfter)
    res.setHeader("retry-after", String(failure.retryAfter));
  return send(res, failure.status, { error: failure.error });
}
