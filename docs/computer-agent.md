# Computer agents (NOCA-style foundation)

Connect → **Computer agents** (`#Connect/computer`) is Virgo's own
implementation inspired by NVIDIA NOCA's five controls for secure
computer use. It is **not** NVIDIA code and embeds nothing from NOCA or
ARTEX; an operator-installed NOCA/OpenShell may later plug in as an
optional external executor behind this contract.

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
  executor kind (`stub`, `external_noca`, `custom`), endpoint host,
  egress allowlist (hostnames only, no wildcards; endpoint must be in
  the allowlist — single-target rule), signed-provenance fields
  (image digest `sha256:…`, signature status, signer).
- **Tasks**: goal, planner/executor/assessor model labels, typed
  requirements, plan steps, status lifecycle including
  pause / takeover / kill.
- **Kill / takeover**: target or task level; observation and proposals
  block while paused, taken over or killed.

## Honest limits (this phase)

- **Read-only foundation: no desktop, browser or terminal action is
  executed.** Observations are stub-proven; approved calls are recorded
  `approved_not_executed`. Guarded actions are the next phase.
- External executor contract is declared, not live-proven: no NOCA,
  OpenShell, desktop controller or target VM was run for this phase.
- Provenance fields are operator-declared; Virgo does not yet verify
  image signatures itself.
- A computer-use agent inherits the target account's permissions —
  always use an isolated VM with a least-privilege account, never an
  operator's daily desktop.

Migration `0081_noca_foundation`.
