# SLOs and error budgets

Virgo tracks service-level objectives per workspace from the workspace's
existing Prometheus connection (Connect → Infrastructure). Open
**Operations → Monitoring** and use the **SLOs & error budgets** card:
workspace administrators define SLOs, everyone with Operations access sees
the live figures.

## Defining an SLO

- **Name** and **service** label the SLO (names are unique per workspace).
- **Prometheus connection** is one already configured for this workspace;
  its read-only token is reused, and another workspace's connection can
  never be selected.
- **Target %** is the objective, 50–99.999 (for example `99.9`).
- **Window** is 7 or 30 days.
- **PromQL query** is a single ratio query returning the SLI as 0–1
  (good / total). It must contain a `{{window}}` placeholder where the
  range belongs. Virgo substitutes the SLO window (`7d`/`30d`) for the
  budget figure and a short burn window (`6h`) for the burn rate, so one
  query serves both:

  ```promql
  sum(rate(http_requests_total{status!~"5.."}[{{window}}]))
    / sum(rate(http_requests_total[{{window}}]))
  avg_over_time(up{job="api"}[{{window}}])
  ```

  Queries are bounded: at most 1000 characters, an 8-second Prometheus
  query timeout, and the result must be a single number — aggregate in
  PromQL rather than returning one series per instance. Only the
  `{{window}}` placeholder is substituted.
- **Burn warning / critical ×** (defaults 2× and 6×) and the
  **budget-low threshold % remaining** (default 25%) drive the status.
- **Alerting** is off by default; see below.

## What the numbers mean

- **SLI** is the query result over the SLO window, as a percentage.
- **Budget left** is the remaining error budget as a percentage of the
  allowed errors: 100% at a perfect SLI, 0% exactly at target, negative
  once the budget is spent.
- **Burn (6h)** is the recent error ratio divided by the allowed error
  ratio. 1× consumes budget exactly as fast as the window allows; 6×
  spends a 30-day budget in about five days if it continues.
- **Status** is `critical` when the budget is exhausted or burn reaches
  the critical threshold, `warning` when the budget is below its low
  threshold or burn reaches the warning threshold, otherwise `ok`.

Checks run when the card is viewed (cached for 60 seconds; **Recheck**
forces a fresh query) and each successful check stores a snapshot at most
once per five minutes, shown as a budget trend sparkline. Snapshots older
than the window plus seven days are pruned. If Prometheus is unreachable,
returns no data, or the query does not return a single 0–1 ratio, the card
shows that error explicitly with no figures — Virgo never displays
invented numbers, and a failed check never resolves an incident.

A Prometheus (or Grafana) running on the same host may be connected over
plain HTTP on loopback (`http://127.0.0.1:9090`); every other endpoint
must be HTTPS. A token is still required by the connection form — a local
Prometheus without authentication simply ignores it.

## Alerting

With **alerting** enabled on an SLO, Virgo also checks it in the
background (every five minutes by default; `SLO_INTERVAL_MS` on the
server changes the interval, `0` disables the background checker). When
the budget drops below its low threshold or the burn rate reaches the
critical threshold, Virgo opens one Security incident for the SLO —
repeat checks update the same incident instead of duplicating it — and
notifies the workspace incident channels (Telegram, webhook, email; see
`docs/alertmanager.md`). The incident carries the SLI, budget and burn
figures as evidence and links back from the SLO card. When a later check
recovers, the incident auto-resolves while it is still open and
unassigned; once a person owns or triages it, recovery is recorded as
evidence and the owner closes it. If on-call auto-assign is on, the
current holder owns the incident from creation, so it neither escalates
nor auto-resolves — the same semantics as Alertmanager incidents.
