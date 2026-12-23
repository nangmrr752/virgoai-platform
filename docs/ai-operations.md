# AI operations center (service discovery and forecasts)

## Where
**Operations → AI services** (Operations access); refreshes every minute while
open, discovery results shared 25 seconds per workspace/process. No background
probes run when the page is closed.

## What it does
- Discovery reads the deployment model list and verifies configured IDs for up
  to eight enabled routed providers in name order. It does **not** exercise
  inference, so a missing model, timeout or failed model-list request can
  alert even when generation still works.
- Operators with Security access can open an incident from a failed check;
  discovery is repeated before evidence is written. Reports for the same
  endpoint/workspace/UTC day link to one incident (including after closure);
  resolution is manual.
- Gateway counters cover 24 hours; successful retries count HTTP successes on
  a second/third provider attempt. This view never changes provider config.
- With a workspace-scoped Prometheus connection (Admin), aggregate CPU/memory
  (node exporter) and GPU utilization (`DCGM_FI_DEV_GPU_UTIL`) are shown;
  missing samples show as unavailable and describe the monitored fleet.
- Monthly totals and P95 latency come from recorded usage; projections scale
  month-to-date usage by UTC calendar days (today counts as a full day) at
  current prices. A missing price suppresses the cost estimate. Only
  administrators see the cross-workspace comparison.

## Supervisor teams and Operations monitoring (v0.6.0-alpha)

Supervisor teams coordinate agents on a private-by-default task board with per-run agent budgets (migration `0054_agent_workforce`). Operations also monitors workspace runs, incident queues, audit activity and AI costs in one place.
