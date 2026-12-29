# Computer executor (isolated sidecar)

Approval-bound exact calls from Virgo dispatch **only** here — the
platform host never drives a desktop, browser or terminal itself.

Default mode is **real for browser tools**: an isolated Chromium driven
over CDP (`browser.js`, no dependencies) executes the fixed catalog
`browser.observe` / `browser.navigate` / `browser.click` /
`browser.type` and returns a fresh observation with title, URL, redacted
text/elements, blocked-egress count and a screenshot SHA-256 hash
(proof `live-browser`). One browser/page per executor process, jobs
serialized, idle browser closed after `COMPUTER_BROWSER_IDLE_MS`
(default 5 min).

Safety:

- Egress is enforced per request via CDP Fetch interception: only
  credential-free **https** hosts on the job's egress allowlist
  intersected with the operator's `COMPUTER_ALLOWED_HOSTS` may load.
  Without `COMPUTER_ALLOWED_HOSTS` browser egress fails closed;
  only an isolated lab may set `COMPUTER_ALLOW_JOB_EGRESS=1` to
  trust the job allowlist alone. Private literal hosts are refused
  (except explicit loopback test mode), `browser.observe` re-checks
  the current page, and Chromium runs with a scrubbed environment
  and WebRTC disabled —
  pages, subresources and redirects alike. Everything else is failed
  in the browser and counted as blocked egress. Allowlisted hostnames
  are resolved by the executor first (any private/reserved answer
  refuses the job) and pinned into Chromium via
  `--host-resolver-rules`, so DNS rebinding cannot redirect the
  browser; WebSockets are blocked outright. The session is keyed by
  team+target (both required inside the signed job): a different key
  closes the browser and wipes cookies/storage. Observe never
  returns form-field values (hidden/password/typed). A job timeout
  closes the browser and the serial queue waits for the job to
  really unwind before the next one starts.
- Click/type resolve a bounded selector/element id from the approved
  exact call; typed text ≤500 chars; **password fields are refused** —
  credentials stay host-side and never enter the browser.
- No shell strings, argv, script or arbitrary commands are accepted;
  secret-bearing args are refused; output is capped and redacted.
- Desktop tools run on an isolated Xvnc over RFB (`desktop.js`,
  localhost-only, screenshot hash, bounded click/type/key, proof
  `live-desktop`); terminal tools run fixed argv profiles with no shell
  (`terminal.js`, proof `live-terminal`). Never expose the RFB port.
- Simulation happens only with explicit
  `COMPUTER_EXECUTOR_MODE=stub` and is labelled `stub` /
  proof `simulated` in every result.
- `COMPUTER_ALLOW_LOOPBACK_HTTP=1` is a test-only escape hatch allowing
  http to `127.0.0.1`/`localhost` (still allowlist-bound).
  `COMPUTER_CHROMIUM_HOST_RESOLVER_RULES` /
  `COMPUTER_CHROMIUM_IGNORE_CERT_ERRORS=1` are lab/test-only operator
  env flags for local https fixtures. Never enable any of these in
  production.

Run: `POST /v1/run` with `Authorization: Bearer $COMPUTER_EXECUTOR_TOKEN`,
a 32+ char `COMPUTER_EXECUTOR_SIGNING_KEY` shared with the platform
(every job must carry its short-lived, single-use HMAC-signed approval;
token alone is refused), `COMPUTER_ACTIONS_ENABLED=1`, `COMPUTER_ALLOWED_HOSTS=lab.example.com`
(required for browser egress; lab opt-out `COMPUTER_ALLOW_JOB_EGRESS=1`),
`CHROMIUM_PATH` if Chromium is not in a standard location. The Docker
image installs Chromium + TigerVNC with the Chromium sandbox on by
default (runtime must allow unprivileged user namespaces; explicit
`COMPUTER_CHROMIUM_NO_SANDBOX=1` is operator risk acceptance) — run it
isolated from the platform/database with a least-privilege target
account. See `../docs/computer-agent.md`.

## Token transport, expiry, scope, health (security batch 4)

- The platform sends the bearer token only over **HTTPS or plain
  HTTP to loopback**. A non-loopback `http://` executor URL is
  refused before dispatch unless the operator sets
  `COMPUTER_EXECUTOR_ALLOW_INSECURE_HTTP=1` on the platform, explicitly accepting cleartext
  token transport on a trusted private network (e.g. a container
  network service name). Prefer HTTPS/a loopback sidecar.
- Failed auth is rate-limited per source address (20 failures /
  60s → `429` + `Retry-After`, per executor process).
- Optional `COMPUTER_EXECUTOR_TOKEN_EXPIRES_AT` (ISO 8601) in the executor
  environment: past expiry — or an unparseable value — fails
  closed. Rotation = set the new token (and expiry) on platform
  and executor and restart/redeploy; no dual-token overlap.
- Optional `COMPUTER_EXECUTOR_TOKEN_SCOPE` in the executor environment: a
  comma-separated allowlist of operations this token may run
  (tool names, e.g. `browser.observe,browser.navigate`). Unset allows every operation the executor
  otherwise permits; anything not listed is `403`.
- `GET /health` unauthenticated returns only `{"ok":true}`;
  configuration detail requires the bearer token.
- Job responses report `executor: {version, image_digest}`.
  Set `VIRGO_EXECUTOR_IMAGE_DIGEST=sha256:<64 hex>` (and optionally
  `VIRGO_EXECUTOR_VERSION`) in the executor environment from the
  deployed image so the platform record can be compared with the
  signed provenance manifest. This is self-reported, not an
  attestation — a compromised executor can lie.

Concurrency is bounded: at most `COMPUTER_EXECUTOR_MAX_QUEUE`
(default 4, max 16) running+waiting jobs; excess is refused `429`
before the signed approval nonce is consumed, so the platform may
retry the same approved job. RFB desktop parsing is capped
(framebuffer ≤3840×2160, name/cut-text/rectangle/buffer limits in
`desktop.js` `RFB_LIMITS`).
