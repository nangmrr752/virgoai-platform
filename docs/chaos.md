# Chaos game days

**Operations → Chaos** plans resilience experiments and scores the
evidence afterwards. Virgo **never injects faults** — it does not kill
pods, add latency, or touch production. Your team runs the fault with
its own tooling (Chaos Mesh, Litmus, AWS FIS, or a tabletop walkthrough);
Virgo keeps the plan, approval, guardrails and score honest.

## Plan

Start from a template (pod kill, dependency latency/outage, CPU/disk
pressure, packet loss, AZ failure and certificate expiry tabletops) or
write your own. Every plan requires:

- a **testable hypothesis** — what should stay true;
- a bounded **blast radius** (% of targets; production is capped at 50%);
- **abort criteria** — the signal that stops the experiment immediately;
- a **rollback/stop step** and a named owner;
- the 8 standard **guardrails** confirmed before starting (blast cap,
  live abort dashboard, commander present, rehearsed rollback, no
  concurrent deploys, comms draft, steady-state baseline, auto-stop).

A deterministic **risk score** (0–100) combines fault severity, blast
radius, production, duration, and missing rollback/abort/owner:
proceed < 40, caution 40–69, block 70+. A draft Chaos Mesh YAML is
generated for your tooling — review it; Virgo never applies it.

## Approval and scheduling

Plans start as `pending_approval`. An administrator approves or rejects
(rejection and block-gate approval need a written reason, audit-logged).
Approved plans can be scheduled for a game-day window, then started once
every guardrail is confirmed.

## Evidence and resilience score

After the run, paste observation evidence (alert timeline, metrics,
notes). Virgo parses error rate, detection and recovery minutes, alert
and abort signals, and redacts secret-like lines. Scoring (0–100):
hypothesis held 40, alerts fired 15, detection speed 15, recovery within
the experiment window 15, guardrails confirmed 15. Verdicts: resilient
≥ 80, mostly-resilient ≥ 55, fragile ≥ 30, otherwise critical-gap. A
failed hypothesis is a finding, not a failure of the game day — file the
follow-ups.

## Limits

Evidence parsing is pattern-based; confirm the parsed numbers before
trusting the score. Virgo does not verify the fault actually ran, and a
high score proves only the tested scenario, not general resilience.
Start in staging with a small blast radius.
