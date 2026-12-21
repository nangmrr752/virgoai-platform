# Incident recovery evidence (linked runbook runs)

## Where
Security → Incidents → Response → **Find similar incidents and runbooks**.
Expand an approved match and choose **Plan recovery** to attach a new approved
runbook request to the open incident. Operators need Security, Studio and the
matching environment permission (connector reads also need Operations); the
reviewer sees the target incident number.

## Behaviour and limits
Resolving/closing the incident blocks approval and advancement; failure,
cancellation and rollback documentation stay in Knowledge → Runbooks → Run
history. Response shows the latest 20 explicitly linked runs; selecting one
compares its latest initial and final checkpoint readings (manual runs have
none). Timeline, downloadable report, root-cause evidence and postmortem
drafts can include these summaries; operator execution notes stay in Run
history. Earlier runs without a target are not back-linked, since the incident
that inspired a procedure may be unrelated to its later use. A successful read
does not certify service health.
