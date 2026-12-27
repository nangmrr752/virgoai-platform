# API reference

Virgo's HTTP API is generated from the platform source, not maintained by
hand. `docs-site/api-reference.mjs` statically extracts every Express route
registered in `platform/*.mjs` — method, path, auth class, module
permission, request fields the handler reads (`req.body` / `req.query` /
path parameters) and the error statuses it can raise — and renders:

- the **API explorer** in the public docs site (`#/api`): searchable,
  filterable by method and auth class, English/Khmer, with a `curl`
  example per route;
- **`openapi.json`** (OpenAPI 3.1) in the docs-site build output, for
  client generators and API tools;
- **`docs/api-routes.json`**, the committed route snapshot. A platform
  test regenerates the catalog and fails on any drift, so a route added
  or removed without regenerating cannot merge unnoticed:

```sh
node docs-site/api-reference.mjs --write-snapshot
node docs-site/build.mjs        # explorer data + openapi.json
```

## Authentication

Three auth classes, following registration order in `platform/api.mjs`:

- **Public** — health probes (`/health/live`, `/health/ready`), sign-in
  and first-run setup, `/api/state`, and the SSO start/callback surfaces.
  No credentials; rate limits and one-time challenges still apply where
  the guide for that surface says so.
- **Token / webhook** — surfaces installed before the session gate, each
  with its own check: evaluate SDK tokens (prompt firewall, output guard,
  MCP gateway, agent identity, API shield, feature flags), webhook
  signing secrets (Alertmanager, Slack, Jira, connector hub), the LAN
  relay enrollment token, SCIM bearer tokens, honeypot decoys and the
  public status page. The exact header and signing rule are in each
  surface's own guide; the explorer's example shows the common
  `Authorization: Bearer <token>` shape.
- **Session** — everything else needs the browser session cookie
  (`virgo=…`, set by `POST /api/signin`). Non-GET requests must also send
  a matching `Origin` header and `application/json` content type (the
  voice transcription upload is the one audio exception), which is the
  CSRF boundary. Many session routes additionally require a module
  permission (`allow("Operations")`, `allow("Security")`, …) or the
  Admin module for `/api/admin/*`; the explorer shows it per route.
  MFA step-up can further gate sensitive actions.

## Errors

Every failure returns JSON with one field:

```json
{ "error": "Access denied" }
```

- `400` invalid request (validation, malformed ids);
- `401` sign in again (missing/expired session);
- `403` access denied (module permission, origin/content-type check,
  deployment policy);
- `404` / `409` where the handler raises them (shown per route);
- `429` rate limited on token surfaces that enforce it;
- `502` request failed (upstream/model unreachable or an unexpected
  server error — details are logged server-side, never returned);
- `503` shutting down / database unavailable on the health probes.

## Examples

Session route (read):

```sh
curl https://virgo.example.org/api/state \
  -H "Cookie: virgo=<session>"
```

Session route (write — note Origin + JSON):

```sh
curl -X POST https://virgo.example.org/api/account/locale \
  -H "Cookie: virgo=<session>" -H "Origin: https://virgo.example.org" \
  -H "Content-Type: application/json" \
  -d '{"locale":"km"}'
```

Token evaluate surface:

```sh
curl -X POST https://virgo.example.org/api/flags/evaluate \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"key":"…"}'
```

Each route card in the explorer carries its own generated example with
the fields that handler reads.

## Honest limits

- Extraction is **static**: schemas are inferred from the fields a
  handler reads and the statuses it raises, typed as strings. They are
  a map, not a hand-written contract — validation rules, nested shapes
  and response bodies live in each feature's guide and code.
- Auth class follows registration order; a session route may still do
  its own finer checks (independent review, different-operator approval,
  Duo/passkey step-up) that the catalog does not model.
- Executor sidecars (coder, pentest, computer, SSH/WinRM, LAN relay
  agent) expose their own internal HTTP surfaces documented in their
  guides; they are not part of this catalog and must never be exposed
  publicly.
- The catalog is generated at docs-build time from the checked-out
  source; a deployed workspace on another version may differ. The
  snapshot test keeps the repository honest, not your deployment.

## សង្ខេបជាភាសាខ្មែរ

ឯកសារយោង API ត្រូវបានបង្កើតដោយស្វ័យប្រវត្តិពីប្រភព platform៖ គ្រប់ route
ទាំងអស់ជាមួយប្រភេទការផ្ទៀងផ្ទាត់ (សាធារណៈ, token/webhook, session)
សិទ្ធិម៉ូឌុល វាលសំណើ ស្ថានភាពកំហុស និងឧទាហរណ៍ `curl`។ មានទំព័រ API
explorer ក្នុងគេហទំព័រឯកសារ (ស្វែងរក និងច្រោះបាន ជាភាសាអង់គ្លេស/ខ្មែរ)
និងឯកសារ `openapi.json` សម្រាប់ឧបករណ៍ API។ កំហុសទាំងអស់ត្រឡប់ជា
`{"error": "…"}`។ Schema ត្រូវបានសន្និដ្ឋានពីវាលដែល handler អាន —
ជាផែនទី មិនមែនកិច្ចសន្យាលម្អិតទេ; ច្បាប់លម្អិតនៅក្នុងមគ្គុទ្ទេសក៍
មុខងារនីមួយៗ។
