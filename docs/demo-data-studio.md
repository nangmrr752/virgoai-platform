# Demo data studio

Admin → Demo data (`#Admin/demo`) seeds deterministic, labelled
synthetic scenarios so a new IT team can explore Virgo safely before
connecting real tools. The guided onboarding wizard's demo step links
here.

## Scenarios

- **IT ops day** — three paused connectors (branch firewall, core
  switch, app server), two uptime monitors with checks, one SLO with a
  seeded snapshot, one feature flag, and synthetic incident records.
- **Security drill** — simulated vendor-validation targets
  (CrowdStrike, FortiGate; proof `simulated`, endpoints under
  `example.invalid`, no vendor contacted), a paused EDR connector, a
  down VPN monitor, and AI-attacker drill records.
- **Approval flow** — a feature flag with a pending rollout approval
  and synthetic approval/incident records for practising
  second-administrator decisions.

## Safety rules

- Administrator-only seed / reset / cleanup; other Operations members
  can view state.
- Every seeded row carries a `Demo ·` name prefix; connectors and
  monitors are paused so nothing syncs or probes; vendor proof is
  `simulated` only.
- Each seeded row is tracked by exact table and id in `demo_records`.
  Cleanup deletes only those tracked rows (allowlisted tables), then
  the narrative records; operator data is never touched. Reset is
  cleanup + reseed. Seeding an already-active scenario is a no-op.
- Narrative incident/approval/security records live only in the
  studio and are always labelled synthetic; they do not create real
  incidents, approvals or notifications.

## Honest limits

Demo data is synthetic and deterministic — it proves the UI and
workflows, not any live vendor, device or model. Seeded SLO/uptime
snapshots are single seeded points, not history. Cleanup removes
tracked rows; if an operator renamed or repurposed a seeded row, the
tracked id still removes it, so do not build real configuration on
demo rows.
