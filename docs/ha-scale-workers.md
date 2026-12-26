# HA scale-out workers

Admin → **HA workers** (`#Admin/ha`) lets several Virgo replicas run
side by side without a second broker. PostgreSQL is the coordination
store.

## How it works

- **Worker registry + heartbeat.** Every replica registers itself per
  workspace (`WORKER_ID`, hostname, version, role, queues, capacity)
  and heartbeats every tick (default 5s). Online ≤30s, stale ≤120s,
  then offline. **Drain** stops a worker claiming new jobs; on
  `SIGTERM` a replica marks itself draining.
- **Leader election.** One replica holds the `scheduler` lease per
  workspace. Leases carry a **fencing token** that increases on every
  takeover, so a paused former leader cannot act as leader after
  losing the lease.
- **Durable job queue.** Jobs are claimed atomically with
  `FOR UPDATE SKIP LOCKED` (priority, then oldest first), so two
  workers can never run the same job at once. Each claim takes a
  30-second job lease and bumps the job fencing token; completion and
  failure writes are fenced by owner + token. If a worker crashes,
  its lease expires and another worker reclaims the job.
- **Retries + dead-letter.** Failures requeue with exponential
  backoff (5s, 10s, 20s … capped at 1h). After `max_attempts`
  (1–10) the job lands in dead-letter; an administrator can retry or
  purge it. Every attempt is recorded.
- **Idempotency.** Enqueue with an `idempotency_key` and duplicates
  return the existing job instead of creating a second one.
- **Fixed job catalog.** `echo`, `digest`, `delay`, plus `flaky` and
  `fail` proof kinds. Payloads are bounded (8 KB) and secret-shaped
  fields are refused — no shell, code, URLs or credentials.

## Autoscaling signal

The console computes a desired-replica signal from queue depth,
oldest queued age and active workers against the scaling policy
(min/max replicas, target queue per worker, target oldest seconds).
Feed it to a Kubernetes HPA external metric or your compose scaler —
Virgo reports the signal; it does not scale your cluster itself. The
Helm chart ships an optional CPU HPA
(`ha.autoscaling.enabled=true`, min 2 replicas by default).

## Run more replicas

Helm: set `replicas: 3` (and size `PG_POOL_MAX × replicas` inside
your database connection limit). Each pod gets `WORKER_ID` from its
pod name. Compose: `VIRGO_REPLICAS=3 docker compose up -d --scale
app=3` behind your reverse proxy (the published port must move to the
proxy). Roles via `HA_ROLE`: `all` (default), `api` (heartbeat only),
`worker` (claim jobs), `scheduler` (leader lease only).
`HA_QUEUES` and `HA_CAPACITY` bound what a replica claims;
`HA_WORKER_ENABLED=false` disables the loop entirely.

## Honest limits

- Coordination is only as available as PostgreSQL; use a highly
  available database (managed HA / Patroni) for real HA.
- The HA queue covers its fixed catalog today. Other background
  schedulers (connector sync, scans) keep their own atomic-claim
  guards; migrating them onto this queue is follow-up work.
- Jobs are at-least-once: a crash after execution but before the
  fenced completion write re-runs the job. Keep handlers idempotent.
- Sample workers are labelled synthetic; the sample jobs are real
  queue rows processed by real workers.
