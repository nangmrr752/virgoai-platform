# Retention & legal hold

Govern → Retention (`#Govern/retention`) controls how long each data
class is kept and proves that legal holds win over deletion.

## Data classes

Policies are per workspace and per data class, from a hardcoded
catalog (table/column names are never user input):

| Class | Rows | Default keep |
| --- | --- | --- |
| `security_events` | normalized security events | 365d |
| `connector_events` | Connector Hub synced events | 180d |
| `log_anomaly_events` | ingested app/network/security logs | 180d |
| `ai_guard_evaluations` | prompt firewall / output guard / MCP gateway / agent identity decisions (pending approvals never purged) | 365d |
| `honeypot_hits` | decoy and canary touches | 365d |
| `monitoring_checks` | uptime, journey and SLO snapshot history | 90d |
| `model_usage` | token usage accounting | 730d |
| `pentest_traffic` | captured ARTEX engagement traffic | 365d |
| `chat_turns` | AI chat prompts/answers (favourites never purged) | 730d |

The **audit log is protected**: it is append-only by database trigger
and retention reports it but can never purge it.

## How deletion works

1. **Dry-run** counts eligible rows per class (older than keep-days)
   and how many are held. Nothing is deleted.
2. **Request purge** freezes that count/cutoff into a run. If every
   eligible row is held, the request is refused.
3. A **different administrator approves** the exact run (7-day expiry;
   self-approval is refused).
4. **Execute** re-checks legal holds at execution time — a hold placed
   after approval still blocks its class — then deletes in bounded
   batches and records deleted/held counts per class.

**Scheduled policies** (cadence 1–365 days, atomic claim) only create
a pending-approval run. Nothing ever deletes itself.

## Legal holds

A hold names a matter, optional custodian, one data class or `all`,
and a written reason (10+ chars). While active it overrides every
policy for that class. Release needs a different administrator and a
written reason. Placement, release, policy changes, dry-runs,
requests, approvals, executions and evidence exports are audit-logged.

## Evidence export

Export downloads a Markdown evidence pack (policies, holds with
reasons, purge runs with eligible/held/deleted counts) and stores it
with a SHA-256 digest so the exported file can be verified later.

## Honest limits

- Purge deletes rows from the live database only; backups, exports
  and external copies are the operator's responsibility — a hold must
  also be applied to backup rotation outside Virgo.
- Classes cover the catalog above; other tables (incidents, findings,
  tickets, knowledge) are records, not telemetry, and are not purged.
- Counts are row counts, not bytes; reclaiming disk space still needs
  normal PostgreSQL vacuum/maintenance.
- This is a control, not legal advice: keep-days and hold scope are
  operator decisions.
