# Synthetic uptime checks

Operations → Observe → **Uptime** runs synthetic HTTP, TCP and DNS
checks against your public endpoints, keeps latency and uptime
history, and raises incidents when checks keep failing.

## Monitors

- **HTTP** — `https://app.example.com/health`. Up when the status is
  2xx–3xx (or an exact expected status) and, if set, a keyword appears
  in the first 64 KB of the body. Redirects are not followed, so a
  redirect loop or a login redirect is visible as its own status.
  URLs with embedded credentials are refused.
- **TCP** — `db.example.com:5432`. Up when the connection opens.
- **DNS** — `example.com`. Up when the name resolves to public
  addresses (and matches the expected value, if set).

Each monitor has a **region label** (`local`, `us-east`, `eu-west`,
`ap-southeast`, … or your own), an interval (1 minute – 24 hours), a
timeout, a consecutive-failure threshold, an owner and a criticality.
The same target can be monitored under several region labels.

> Checks run from this Virgo server. The region is an operator label
> for grouping and reporting until external runners exist — it does
> not yet mean the probe physically ran in that region.

## SSRF safety

Targets must be public. Private, loopback, link-local (including the
cloud metadata address), CGNAT, documentation and other reserved
addresses are refused at creation, and again at check time: the
hostname is resolved first, every answer is validated, and the
connection is pinned to a validated public IP with the Host header /
TLS SNI set to the hostname. A name that rebinds to a private address
fails the check instead of connecting. Internal names
(`.local`, `.internal`, `localhost`) cannot be registered; use a
manual result (below) for private endpoints.

## History and incidents

Every check is stored with status, latency, source and detail
(status code, error, resolved IP). The UI shows a recent-check
sparkline, 24h / 7d / 30d uptime %, average and p95 latency, and
consecutive failures.

When consecutive failures reach the monitor's threshold (default 2),
Virgo raises one deduped incident (`uptime:<monitor>`, severity from
criticality). Further failures do not duplicate it. When a check
succeeds again, the incident auto-resolves while it is unassigned;
once staff take ownership, a human closes it.

A background scheduler runs due monitors every minute (at most 50
per run, 5 concurrent). **Check now** and **Check all now** run
immediately. Pause stops scheduled checks; archive/restore is
administrator-only. In multi-replica deployments each replica may
run due checks — history records every run.

## Manual results

For endpoints Virgo cannot reach (private networks, mTLS), operators
can record an up/down result through the API
(`{"action":"record","id":…,"status":"up","note":"…"}`). Manual
results are labelled `manual` in history and never presented as live
probes; they count toward uptime and incident thresholds.

## Limits

- One probe location (this server); region labels only.
- HTTP checks are a single GET — no multi-step browser journeys,
  authentication flows, or request bodies/headers beyond defaults.
- TLS certificate problems fail the HTTP check (validation is on);
  use Operations → Certs for expiry tracking.
- Uptime % is over recorded checks, so it reflects check frequency,
  not wall-clock availability between checks.

Migration `0063_uptime`.
