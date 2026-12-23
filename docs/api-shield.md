# API rate-limit & abuse shield

Operations → Governance → **Shield** decides whether an API request is
within its rate limit. Your application enforces the decision: call the
evaluate API before serving a request and return `429` with
`Retry-After` when denied.

## Policies

Each policy matches a route pattern (exact, `/prefix/*`, or
single-segment `*` wildcard), a method (or `ANY`), and a dimension —
per **IP**, **API key**, **user**, or **route**. The most specific
matching route wins; `enforce` beats `log-only` on a tie.

Limits are token buckets: **burst capacity** tokens, refilled at
**refill per minute**. Buckets persist in PostgreSQL, so limits hold
across replicas. Expensive endpoints can charge `cost > 1`.

`log-only` policies record would-be denials without denying — use them
to tune limits before enforcing.

## Evaluate API

An administrator generates a shield token (shown once, stored hashed,
rotatable). Applications call:

```http
POST /api/shield/evaluate
Authorization: Bearer virgo_sh_…
Content-Type: application/json

{ "route": "/api/auth/login", "method": "POST",
  "ip": "203.0.113.9", "api_key_id": "key-42", "user": "u-7", "cost": 1 }
```

Response: `{ allowed, reason, policy, subject, remaining,
retry_after_seconds, limit, refill_per_minute }`. Denials also set the
`Retry-After` header. Reasons: `within-limit`, `rate-limited`,
`log-only-would-deny`, `no-policy`, `blocklist`.

The Operations UI includes an evaluate tester using the same decision
path, plus a copy-ready server-side snippet.

## Abuse signals

Denials are counted per subject. Recent denial volume raises signals:
burst (≥5 in the last hour), repeated (≥20), sustained (≥100, propose a
block), plus high-volume warnings. Signals are advisory — Virgo never
blocks anyone by itself.

## Blocklist

Any operator can propose a block (subject type, subject, written
reason, duration in hours). A **different administrator** must approve
it; the requester cannot self-approve, rejection needs a reason, and
administrators can lift an active block at any time. Active blocks
deny before policies are consulted and expire automatically.

## Honest limits

- Virgo decides; enforcement depends on the application calling
  evaluate on every request (or caching briefly — a cached allow
  delays a block by the cache TTL).
- One shield token per workspace; treat it as a production secret.
- Bucket updates are read-modify-write per subject; under extreme
  concurrency a subject may exceed the limit by a few requests.
- IP identity is whatever the application sends — behind proxies,
  send the real client IP, not the proxy's.
