// Platform -> executor transport policy (security batch 4, Low:
// "executor tokens: plain HTTP accepted"). A bearer executor token may
// only travel over HTTPS, or over plain HTTP to a loopback address
// (same-host sidecar). Plain HTTP to any other host — including a
// private/container-network service name — is refused unless the
// operator explicitly opts in per executor with
// <EXECUTOR>_ALLOW_INSECURE_HTTP=1, accepting that anyone on that
// network path can read/replay the token. Credential-bearing URLs
// (userinfo) are always refused.
export function isLoopbackHostname(hostname) {
  let host = String(hostname || "").toLowerCase().trim()
    .replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (host === "::1") return true;
  // IPv4-mapped loopback, as normalized by the URL parser
  // (::ffff:127.0.0.1 -> ::ffff:7f00:1).
  if (/^::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}$/.test(host)) return true;
  if (/^::ffff:127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  return false;
}
export function assertExecutorUrl(raw, { name = "EXECUTOR_URL",
  env = process.env, insecureVar = "" } = {}) {
  let url;
  try { url = new URL(String(raw || "")); }
  catch { throw Error(`${name} is not a valid URL`); }
  if (url.username || url.password)
    throw Error(`${name} must be credential-free (no userinfo)`);
  if (url.protocol === "https:") return url;
  if (url.protocol === "http:" && isLoopbackHostname(url.hostname))
    return url;
  if (url.protocol === "http:" && insecureVar &&
      env[insecureVar] === "1")
    return url;
  throw Error(`${name} must be https (plain http is allowed only to ` +
    `loopback${insecureVar
      ? `, or set ${insecureVar}=1 to explicitly accept sending the ` +
        `executor token in cleartext on a trusted private network`
      : ""})`);
}
// Validate the configured base URL, then append the fixed job path
// (preserving any operator path prefix, as before).
export function executorEndpoint(base, path, opts = {}) {
  assertExecutorUrl(base, opts);
  return new URL(String(base).replace(/\/+$/, "") + path);
}
// Self-reported running-executor identity from a job response,
// format-checked before it is stored/shown. This is a comparison
// aid against the signed provenance manifest, not an attestation:
// a compromised executor can report any value.
export function executorIdentity(payload) {
  const e = payload?.executor || {};
  const version = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,59}$/
    .test(String(e.version || "")) ? String(e.version) : null;
  const digest = /^sha256:[0-9a-f]{64}$/
    .test(String(e.image_digest || "").toLowerCase())
    ? String(e.image_digest).toLowerCase() : null;
  return { version, image_digest: digest };
}
