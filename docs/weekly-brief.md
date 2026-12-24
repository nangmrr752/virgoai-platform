# AI weekly ops brief

**Operations → Observe → Weekly brief** turns the records Virgo already
holds into one cited weekly summary for the IT team — no new data
collection, no invented numbers.

## What it reads

For a window of 1, 7, 14 or 30 days (default 7), the brief collects
cross-module evidence, each item cited as `[B1]`, `[B2]`, … and sorted
worst-first:

- **Incidents** — opened/resolved in the window, still open by severity,
  worst open titles.
- **Changes** — deployed/failed/rolled back, upcoming changes and how
  many are gate-blocked or caution.
- **SLOs** — latest snapshot status per SLO, at-risk names.
- **Synthetics** — uptime + browser-journey checks, down count and
  success percentage.
- **Pentest findings** — new/resolved in the window, open by severity.
- **Supply chain & GitOps** — latest SBOM/GitOps snapshot gates and
  risk, vulnerability counts, drifted/degraded applications.
- **Secrets & certs** — overdue/due-soon rotations, urgently expiring
  certificates/domains.
- **Cloud cost** — latest import total and estimated waste.

A module with no records says so in its evidence item instead of being
silently omitted. An operations **health score** (0–100) deducts by
evidence level (critical/high/medium/low), and each problem item
carries a recommended action.

## AI summary, citation-checked

Manual generation can use the workspace model (Operations model, else
Chat). The model sees only the evidence and must cite every claim with
refs like `[B1]`; invented citations are stripped and output with no
valid citation is discarded. Any model failure — no model configured,
timeout, uncitable output — falls back to the deterministic template
brief, and the brief is labelled with its source (`ai`, `template` or
`scheduled`) and model. Uncheck "Use workspace model" for a
template-only brief. Usage is reserved against the generating user's
quota like other AI summaries.

## Schedule

An administrator can enable a weekly schedule (weekday + hour, UTC,
window). A background loop claims due schedules atomically — advancing
the next run at claim so replicas don't double-generate — and produces
a **template** brief (there is no user context for AI usage accounting
in the background, so scheduled briefs never call the model).

## Export

Every brief exports as **Markdown** or **JSON**
(`GET /api/operations/weekly-brief?format=md|json&id=…`), audit-logged.
Administrators can archive/restore briefs; history keeps the last 20.

## Honest limits

- The brief only summarises records already in Virgo — modules you
  don't feed (no SBOM ingested, no monitors configured) contribute
  "no data" evidence, not insight.
- Health score and actions are deterministic heuristics for triage,
  not an SLA or audit verdict.
- Schedule times are UTC; there is no per-workspace timezone or
  email/Slack delivery yet — briefs live in the UI and exports.
- AI summaries are only as good as the configured model; citation
  checking stops invented refs, not every possible misreading of the
  evidence. The template brief is always available and exact.

Migration `0074_weekly_brief`.
