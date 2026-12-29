# Computer agents (NOCA-style guarded actions)

Connect → **Computer agents** (`#Connect/computer`) is Virgo's own
implementation inspired by NVIDIA NOCA's five controls for secure
computer use. It is **not** NVIDIA code and embeds nothing from NOCA or
ARTEX; an operator-installed NOCA/OpenShell may later plug in as an
optional external executor behind this contract. Guarded actions
dispatch **only** to that isolated executor — the platform host never
drives a desktop, browser or terminal itself.

## Five controls

1. **Separation of authority** — credentials stay host-side.
   `credential_mode` is fixed to `host_mediated`; targets store only a
   `credential_ref` label (e.g. `vault:computer/lab-vm-01`). Secret-shaped
   fields/values and secret-bearing call args are rejected. The sandbox
   never receives host credentials.
2. **Observation-bound actions** — every observation is versioned per
   task + surface (desktop/browser/terminal) and SHA-256 hashed. A
   proposed call binds to one observation; if a newer observation of
   that surface exists at approval time, the call goes `stale`.
3. **Reconciliation instead of replay** — a call with unknown outcome
   blocks new proposals and completion. It is reconciled only against a
   newer observation with a written note
   (`confirmed_done` / `confirmed_not_done` / `still_unknown`).
   There is no replay path.
4. **Exact-call approvals** — approval binds tool + canonical args +
   observation hash + target (`exact_hash`), expires (5–240 min), and
   needs a different operator than the requester. Only fixed catalog
   tools can be proposed; arbitrary shell is not a tool.
5. **Evidence-gated completion** — a task completes only when every
   typed requirement has a pass citation `[O<id>]` to a recorded
   observation and no proposed/approved/unknown call is unresolved.

## Model

- **Targets**: isolated VM / cloud VM / physical / browser / terminal,
  OS, environment, owner, account privilege (`least` recommended;
  `admin` warns that the agent inherits full account permissions),
  executor kind (`stub`, `bundled_browser`, `bundled_desktop`, `external_noca`, `custom`), endpoint host,
  egress allowlist (hostnames only, no wildcards; endpoint must be in
  the allowlist — single-target rule), signed-provenance fields
  (image digest `sha256:…`, signature status, signer).
- **Tasks**: goal, planner/executor/assessor model labels, typed
  requirements, plan steps, status lifecycle including
  pause / takeover / kill.
- **Kill / takeover**: target or task level; observation and proposals
  block while paused, taken over or killed.

## Guarded actions

Fixed catalog only, each bound to the exact call + observation hash,
different-operator approval with expiry, stale observation refused at
approve **and** dispatch, atomic dispatch claim, timeout (5–120s) and
output caps (1–64 KiB, redacted):

- Browser: `navigate` (credential-free https, host inside the target
  egress allowlist intersected with the operator's
  `COMPUTER_ALLOWED_HOSTS` — without it browser egress fails closed;
  lab opt-out `COMPUTER_ALLOW_JOB_EGRESS=1`), `click` / `type`
  (selector or element id from the observation, text ≤500 chars, no
  secrets, password fields refused and re-verified before typing).
- Desktop: `click` (bounded coordinates/button), `type` (≤500 chars),
  `key` (bounded catalog keys only).
- Terminal: `run_profile` fixed read/diagnostic profiles only
  (`system_info`, `disk_usage`, `memory`, `network_interfaces`,
  `listening_ports`, `process_list`, `service_status`) — arbitrary
  shell, argv, script and command fields are refused everywhere.
- Dispatch checks target/task active (pause/takeover/kill block),
  single-target egress, and provenance: external executors need a
  pinned image digest + verified signature status before dispatch.
  Without `COMPUTER_EXECUTOR_URL`/`COMPUTER_EXECUTOR_TOKEN` and a
  32+ char `COMPUTER_EXECUTOR_SIGNING_KEY` (same value on platform and
  executor) approved calls stay queued and nothing runs on the platform
  host. Dispatch carries a short-lived HMAC-signed approval (call id,
  approver, expiry ≤5 min, single-use nonce) over the canonical job;
  the executor refuses missing/tampered/expired/replayed approvals, so
  the bearer token alone cannot drive it. Typed text with control
  characters (including Enter) is refused — use `desktop.key`.
- Executor success returns a fresh observation; refusal is `failed`;
  network/timeout is `unknown` and must be reconciled against a newer
  observation — never replayed.
- Evidence bridge is explicit only: an operator action with a written
  reason copies executed/reconciled evidence to a deduped incident, or
  to a pentest finding on an explicitly chosen engagement + asset
  (scope is never widened).

The bundled `computer-executor/` sidecar runs a **real isolated
Chromium** for browser tools (CDP, no dependencies): navigate/click/
type/observe against the fixed catalog, per-request egress-allowlist
interception (pages, subresources and redirects; only credential-free
https hosts on the allowlist load), bounded selector/element-id
actions, password fields refused, screenshot SHA-256 + dimensions in
every observation, and proof `live-browser` stored on the call and
observation (UI pills count live-browser/live-desktop/live-terminal vs
simulated). Desktop tools run on an isolated Xvnc desktop over RFB
(`desktop.js`: localhost-only VNC, screenshot hash, bounded
click/type/key, proof `live-desktop`; or point `COMPUTER_VNC_HOST/PORT`
at an already-isolated desktop) and terminal tools run fixed
read/diagnostic argv profiles with no shell (`terminal.js`, proof
`live-terminal`). Simulation happens only with explicit
`COMPUTER_EXECUTOR_MODE=stub`, labelled `stub` / proof `simulated`.
Targets registered as `bundled_browser`/`bundled_desktop` need no image
digest/signature (bundled code); external executors still do.

## Honest limits

- Bundled executors are proven locally (browser fixture page; Xvnc
  desktop observe/click/type/key; terminal profiles on the sidecar
  host); no live customer site/desktop, NOCA or OpenShell target is
  claimed. One browser/page and one desktop per executor process (jobs
  serialized); Chromium sandbox is on by default in the Docker image
  (runtime must allow unprivileged user namespaces; explicit
  `COMPUTER_CHROMIUM_NO_SANDBOX=1` is an operator risk acceptance) and
  the RFB port has no authentication, so container isolation, localhost
  binding and egress firewall are the boundary — never expose VNC.
- Provenance signature status is operator-declared; Virgo checks the
  declared status + digest at dispatch but does not verify signatures
  itself yet.
- A computer-use agent inherits the target account's permissions —
  always use an isolated VM with a least-privilege account, never an
  operator's daily desktop. Alternate paths (terminal via desktop,
  clipboard) can bypass single-interface restrictions; approvals and
  egress mitigate, not eliminate, prompt-injection risk.

Migrations `0081_noca_foundation`, `0082_noca_guarded_actions`,
`0095_bundled_browser_executor`, `0106_bundled_desktop_executor`.
