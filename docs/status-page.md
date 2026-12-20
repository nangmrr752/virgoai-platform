# Public status page

Each workspace can publish an opt-in public status page at
`/status/<slug>` — no sign-in required. It is off by default: nothing is
public until a workspace administrator enables it in
**Operations → Monitoring → Public status page**, and disabling it (or an
unknown slug) returns a plain 404.

## Setup

1. Choose a slug (3–40 lowercase letters, numbers or hyphens; unique across
   the deployment), a title and an optional description, tick **Page is
   public**, and save. Copy the public link from the card.
2. Add the services customers care about. Each service can link to an
   existing SLO and/or carry a manual status override.
3. Schedule maintenance windows per service, or for all services at once.

Only administrators can change the page, services or windows. Other
Operations members can view the configuration.

## What the public sees

- Overall status banner and each service with its status.
- Active incidents: title, severity and start time only.
- Maintenance windows that are active or start within 30 days.
- Incidents resolved in the last 7 days: title, severity, resolved time.

Internal evidence, summaries, assignees, workspace names and configuration
never appear on the public page. Responses are cacheable for 30 seconds
and rate-limited per client IP. Append `?format=json` for the same data as
JSON.

## How service status is derived

Deterministic precedence, highest first:

1. **Manual override**, when an admin set one
   (`operational`, `degraded`, `partial`, `major`, `maintenance`).
2. **Maintenance**, while a window covering the service (or all services)
   is active.
3. Otherwise the worse of:
   - the linked SLO's latest snapshot status
     (`critical` → major, `warning` → degraded, `ok` → operational,
     no snapshot yet → unknown), and
   - open incidents matching the service — by linked SLO incident, or the
     service name appearing in the incident title/summary
     (`critical` → major, `high` → partial, `medium` → degraded).
4. **Operational** when neither signals anything.

The public page reads stored SLO snapshots only; it never triggers a live
Prometheus query, so unauthenticated traffic cannot fan out to your
monitoring. Keep SLO alerting/checks running so snapshots stay fresh.

The overall banner is the worst service status
(major > partial > degraded > maintenance > unknown > operational).
