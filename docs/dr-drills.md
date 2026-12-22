# Backup & DR drills

Operations → **DR** is a backup registry and restore-test drill tracker.

- Register targets (database, Kubernetes, object storage, VM, files, SaaS)
  with service, environment, owner, backup location, **RPO** and **RTO**
  in minutes, and a drill schedule (days).
- **Start drill** creates the standard checklist: isolated environment,
  snapshot within RPO, restore, integrity checks, smoke tests, measure
  vs RTO, record evidence, clean up.
- **Finish drill** by pasting restore evidence (tool output/logs).
  Virgo parses duration, restore/integrity/smoke signals, redacts
  secret-like lines, and marks passed / failed / inconclusive against
  RTO and checklist completion.
- **Readiness score** (0–100) combines last result, overdue status and
  RPO/RTO coverage. **Check overdue** raises deduped high-severity
  incidents for targets past their drill date.

Virgo never restores, deletes or touches production. Restores must run
in isolated environments with your normal tooling; Virgo records the
evidence and schedule only. Evidence parsing is pattern-based — a
human should still review inconclusive drills.
