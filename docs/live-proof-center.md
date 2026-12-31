# Live-proof center

Connect → Live-proof center (`#Connect/live-proof`) is one honest
picture of what is actually proven live in a workspace. It is a
read-only rollup of proof records Virgo already holds; the page probes
nothing, sends no credential, and exposes no endpoint or credential
ref.

## Sources

- **Vendor validation** targets and their proof labels, including
  expiry and endpoint-approval-pending state.
- **Connector instances** — last sync status; stub/sample syncs stay
  simulated, a real sync answer is live-reachable only.
- **LAN relay** — agent heartbeat and the latest job proof
  (`live-read` from a real agent is live-verified; simulated jobs stay
  simulated).
- **Computer agents** — latest executed call proof
  (`live-browser`/`live-desktop`/`live-terminal`); stub executors stay
  simulated.
- **Executor provenance** — signed manifests are **attested**: the
  registered manifest is verified, not the running image bits.
- **Uptime** — latest check; live checks are live-reachable,
  operator-entered results are simulated.
- **Backup & DR** — latest restore drill; a passed drill on a real
  artifact is live-verified, a sample-artifact drill is simulated.

## Classes

- **Live-verified** — the named fixed read, real relay read, executor
  surface proof, or restore drill actually succeeded.
- **Live-reachable** — something answered (sync, heartbeat, uptime,
  external executor) without shape/surface confirmation.
- **Attested (manifest)** — signed provenance manifest verified;
  not proof of running bits.
- **Simulated / fixture** — stub, sample, simulated or manual evidence.
  Never counts as live proof.
- **Unvalidated** — configured but never proven.
- **Needs attention** — failed, auth-failed, expired, down, killed or
  revoked.

Each item shows freshness (fresh ≤7 days, aging ≤30, stale >30), the
evidence time, a plain next action and a deep link to the owning page.
Filters, search and a Markdown report download/copy are built in.
`GET /api/operations/live-proof` returns the same rollup for the
caller's workspace (Operations permission).

## Honest limits

Live-verified proves the fixed read or drill named in the detail at
that moment only — not full connector coverage, write access, or a
live vendor tenant beyond that probe. The center adds no new proof; it
only stops existing proof from being blurred together. No migration.
