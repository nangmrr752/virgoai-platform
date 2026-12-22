# AI incident commander

Every incident gets a commander brief (Security → incident → **AI incident
commander** panel). The brief is generated automatically on first view
(auto-triage) and can be regenerated; each generation is a new version
(migration `0043_incident_commander`).

## What the brief contains

- **Severity suggestion** with named reasons (impact keywords, occurrence
  count, critical SLO, related open incidents, change-before-incident).
- **Duplicate detection** against other open incidents (token overlap +
  same source), flagged *likely* above a threshold. The commander never
  merges incidents.
- **On-call proposal** from the current rotation holder, plus suggested
  commander / comms / operations roles.
- **Root-cause and remediation links** — whether analyses/plans already
  exist, with proposed next actions into those panels.
- **Comms drafts** for the public status page and Slack, copy-ready.
  Nothing is posted automatically.
- **Timeline brief** from the incident journal, and a **voice brief**
  (same text) with a browser text-to-speech play button.
- **Commander checklist** (acknowledge → roles → impact → root-cause →
  remediation → comms → cadence → verify → postmortem) with per-item
  completion recorded by person.

## Approval gates

Proposed actions start as `proposed`. Approving/rejecting records who and
when in the brief and the incident journal. Applying a severity change or
an on-call assignment additionally requires an administrator; other
actions (root-cause, remediation, duplicate link) are approvals to
proceed in their own panels, which keep their own gates. No shell, no
external sends, no automatic assignment from this module.

## Honest limits

Triage is deterministic and explainable (no model call), so suggestions
are only as good as the incident text and signals; duplicate detection is
token overlap, not semantic matching; voice uses the browser's built-in
speech synthesis, which varies by device.
