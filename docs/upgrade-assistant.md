# Upgrade assistant

Admin → Upgrade assistant (`#Admin/upgrade`) checks this deployment
against the breaking changes between two releases **before** you
upgrade, so settings that would stop working are named while the old
version is still running. It is read-only: it changes nothing, probes
nothing, sends no credential, and never shows a secret value.
Administrators only.

Pick the current and target versions (0.9.0-alpha through
0.13.0-alpha, or `unreleased`). Every breaking change recorded for a
release in that range becomes a check with one of four statuses:

- **Ready** — what Virgo can see already satisfies the new rule.
- **Warning** — the upgrade works, but something needs attention
  (for example vendor endpoints still approval-pending, a plain-http
  public `ORIGIN`, or no passed restore drill on record).
- **Blocked** — this would break or fail boot: placeholder/equal
  startup secrets, invalid `TRUST_PROXY`/`SESSION_IDLE_MINUTES`, no
  platform administrator, secret references without the dedicated
  prefixes, duplicate SSO slugs, a private model endpoint without
  `OUTBOUND_ALLOW_PRIVATE_CIDRS`, public plain-http brief webhooks,
  non-loopback plain-http executor URLs, or a computer executor
  without its 32+ character signing key.
- **Manual check** — Virgo cannot see it from the platform:
  executor-host policy (SSH/WinRM credential bindings,
  `RELAY_ALLOWED_PORTS`, coder registry allowlist and digest-pinned
  bases, Chromium user namespaces), webhook senders (Jira header-only
  secret, timestamped HMAC, SMTP plaintext opt-in), or a table that
  could not be read. Manual is never reported as a pass.

Each check names the release that introduced the break, what was
found (counts and presence only — no endpoint, destination or
credential ref), the next action and a deep link to the owning page.
Filters and a Markdown report download/copy are built in.
`GET /api/operations/upgrade-assistant?from=0.12.0-alpha&to=0.13.0-alpha`
returns the same check for administrators with the Operations
permission. No migration.

## Honest limits

The assistant checks only what the running platform can see:
environment presence, workspace rows and executor URLs. It does not
inspect executor hosts, webhook senders, reverse proxies or the
database server version, and a report with no blockers is not a
guarantee the upgrade succeeds. Back up first and run a restore
drill — migrations are forward-only, so rollback means restoring
the pre-upgrade backup.
