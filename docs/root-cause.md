# Root-cause copilot

Every Security incident has a **Root-cause copilot** panel (incident →
Response). It gathers the evidence Virgo already has, scores how each
piece correlates with the incident, and ranks hypotheses that cite that
evidence — so the first hour of an investigation starts from leads, not
a blank page.

## What it gathers

One bounded, redacted bundle (max 40 items, each labelled `[E1]`,
`[E2]`, … with source and timestamp):

- Incident timeline, linked evidence events, triage and remediation tasks
- Related incidents from the same workspace (±7 days, shared tokens/source)
- Latest SLO snapshots (status, budget remaining, burn rate)
- Firing Prometheus alerts from the workspace's first Prometheus connection
- Error/warning log excerpts from log search (only if you hold the
  log-search permission; 6-hour window ending an hour after incident start)
- Recent GitLab deployments/pipelines and Jenkins builds
- Postmortem reference, when one exists

A source that is unreachable is reported as `unavailable` in the
analysis — it never contributes invented evidence. Excerpts are
redacted (credentials, bearer tokens, long secret-looking strings) and
truncated before storage or model use.

## Correlation signals (deterministic, first)

Before any model runs, each evidence item is scored 0–100:

- **Time proximity** — up to 50 points in the 2 hours before incident
  start, up to 35 in the hour after, 5 within 24 hours
- **Change before incident** — +15 for a deploy/build in the 2 hours
  before start
- **Shared service/label tokens** with the incident title/summary — up
  to 30
- **Severity** — +15 critical/high/error, +8 medium/warning
- **SLO burning** — +15 critical, +8 warning

Signals are shown next to each evidence item with their reasons, so a
ranking can always be audited back to arithmetic.

## AI analysis and the template fallback

With a workspace model reachable, the bundle and signals go through the
normal inference path (quota reservation and usage accounting included).
The model must return ranked hypotheses citing evidence refs for both
supporting and contradicting evidence. Citations are validated against
the bundle: invented refs are stripped, and a response with no citable
hypothesis is rejected.

Without a model, a clearly labelled **template analysis** ranks leads
from the signals alone (confidence capped at 0.55) and says so. Either
way, hypotheses are **unconfirmed** — correlation is not causation, and
each carries concrete, read-only-first next checks.

## Versions and feedback

Every run is saved as a new version on the incident (evidence, signals,
hypotheses, source statuses, model). Mark an analysis **Helpful** or
**Not helpful** so the team can see which leads actually paid off.
Generating and feedback require Security access (admin, analyst, or a
Security grant); analyses are workspace-isolated and audit-logged.

## Limits

- First enabled connection per kind (Prometheus, log search, GitLab,
  Jenkins); no per-incident connection picker yet.
- Log search uses one keyword from the incident title; broaden manually
  in Operations → Log search when needed.
- The copilot reads only. It never executes remediation — approved
  runbooks and manual tasks remain the action path.
