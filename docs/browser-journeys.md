# Browser journey synthetics

Operations → Observe → **Journeys** runs multi-step HTTP journeys —
login → browse → checkout-shaped flows — on a schedule, with per-step
assertions, latency history, and incidents when runs keep failing.
It complements [uptime checks](uptime.md), which probe a single
endpoint: a journey proves a whole flow still works end to end.

## Journeys and steps

A journey has a public **base URL**, an interval (1 minute – 24
hours), a consecutive-failure threshold, an owner and a criticality,
and **1–10 ordered steps**. Each step has:

- **Method and path** — `GET /login`, `POST /api/orders`. Absolute
  URLs must stay on the base origin. `{{variable}}` placeholders in
  the path, body and header values are substituted from earlier steps.
- **Request body** (up to 4 KB, JSON by default) and up to 8 custom
  headers. `Authorization`, `Cookie` and API-key headers are refused:
  Virgo stores no credentials for journeys.
- **Assertions**, all of which must pass:
  - HTTP status — exact expected status, or 2xx–3xx by default.
    Redirects are not followed, so a login redirect is visible.
  - Body keyword in the first 256 KB.
  - JSON path (e.g. `data.status`, `items[0].id`) exists, or equals
    an expected value.
  - Latency budget in milliseconds.
- **Variable extraction** — `id = data.id` pulls a JSON value into
  `{{id}}` for later steps.

Cookies set by a step (`Set-Cookie`) are carried to later steps of
the same run, like a browser session; only cookie **names** are
recorded, never values. A failed step stops the journey and later
steps are marked **skipped**, so the run shows exactly where the
flow broke, with each assertion's result and per-step latency.

## SSRF safety

Targets must be public, exactly like uptime checks: private,
loopback, link-local (including the cloud metadata address), CGNAT,
documentation and other reserved addresses are refused at creation
and again at run time — the hostname is resolved first, every answer
is validated, and the connection is pinned to a validated public IP
with the Host header / TLS SNI set to the hostname. A name that
rebinds to a private address fails the run instead of connecting.
URLs with embedded credentials and internal names (`.local`,
`.internal`, `localhost`) are rejected.

## History and incidents

Every run is stored with total latency, per-step status/latency and
assertion results. The card shows a run sparkline, 24h/7d/30d
success %, and average/p95 total latency. After the configured
number of consecutive failed runs, a deduped incident
(`journey:<id>`) opens naming the failed step; a successful run
auto-resolves it while it is still open and unassigned. Journeys
run on their interval from a background scheduler (due journeys each
minute, up to 25, 3 concurrent), plus **Run now** / **Run all**.
Pause/resume is available to operators; archive/restore is
administrator-only.

## Honest limits

- **HTTP-level, not a real browser.** No JavaScript executes, so
  client-rendered pages, DOM interactions and visual checks are not
  covered — assert on API responses and server-rendered keywords.
- **No stored credentials.** Authenticated flows work only when the
  journey itself establishes a session (e.g. a login step against a
  dedicated synthetic account whose password you accept putting in a
  step body — prefer a token-free health flow or a throwaway account,
  and rotate it like any shared secret).
- Runs execute from this Virgo server; there are no external regions
  yet. Multi-replica deployments may double-run a due journey;
  history records each run either way.
- Response bodies are read up to 256 KB for assertions and are never
  stored.
