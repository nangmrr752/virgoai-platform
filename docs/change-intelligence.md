# Change intelligence

Operations → **Changes** is the workspace change calendar with a
deterministic deploy-risk score for every change.

## Where changes come from

- **Manual** — plan a change with title, service, environment,
  criticality, scheduled time, diff size (files/lines), test status and
  a rollback plan.
- **GitLab** — *Sync GitLab / Jenkins* pulls pipelines and deployments
  from the workspace's existing read-only GitLab connections.
- **Jenkins** — the same sync pulls recent builds from Jenkins
  connections.

Synced changes are deduped by source key; re-syncing updates status
instead of duplicating. A failed source is reported as unavailable and
never blocks the calendar. Virgo only reads; it never deploys.

## Risk score and gate

Each change scores 0–100 from named factors, recomputed from live
context whenever the calendar loads:

| Factor | Effect |
|---|---|
| Service criticality | low 0 · normal +5 · high +15 · critical +25 |
| Diff size | up to +30 for large file/line counts; +5 when unknown |
| Tests | failed +25 · unknown/none +10 · passed −5 |
| Rollback plan | missing +15 · recorded −5 |
| Recent incidents (7 days, same service) | +7 each, capped +20 |
| Open incidents (same service) | +10 each (+5 if critical), capped +25 |
| SLO error budget (worst snapshot) | spent +25 · <25% +15 · <50% +7 · no SLO +3 |
| On-call coverage | nobody on duty +12 · holder on duty −3 |
| Time window | weekend +8, night (22:00–06:00) +8, in the rotation timezone |
| Concurrent changes (same service, ±2h) | +10 each, capped +20 |
| Freeze window | +40 and the gate blocks |

Gate: **proceed** below 40, **caution** at 40–69, **block** at 70+ or
inside a freeze window. "Why this score?" lists every factor with its
points. The score is a planning aid, not a guarantee: it only knows
what Virgo can see.

## Freeze windows

Admins create freeze windows (holidays, peak events) for all services
or one service. A change scheduled inside a matching freeze is blocked
and the calendar shows a freeze banner while one is active.

## Overrides

An admin may override a caution/block gate, but only with a written
reason. The override, its author and the gate it overrode are recorded
on the change and in the audit log. Editing a manual change clears any
previous override, so a changed plan is gated again.

## Risk summary

*Risk summary* asks the workspace model to summarise the score. The
model must cite factors as `[F1]`, `[F2]`, …; invented citations are
stripped and a summary with no valid citation is discarded in favour
of a template built from the factors alone.

## Incident correlation

*Correlate incidents* links deployed changes to incidents that started
within 4 hours after them, scored by time proximity, service match and
severity. Links appear on the change. Correlation is a lead for a
human — combined with the root-cause copilot it helps answer "what
changed?" — never a proven cause.

## Limits

- Diff size is only known for manual changes (GitLab/Jenkins sync does
  not fetch diffs), so synced changes carry the "diff unknown" factor.
- Service matching for incidents/SLOs is by service name appearing in
  the incident title/summary or the SLO's service field; keep names
  consistent.
- One calendar per workspace; changes are not pushed back to GitLab or
  Jenkins.
