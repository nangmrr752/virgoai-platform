# Security audit

Own-code audit of authentication, workspace isolation, SSRF, XSS,
headers/CSRF/cookies, rate limits, secrets, executors, relay, docs-site
build and dependencies. Critical/major findings were fixed in the same
change; residual limits are stated below, not hidden.

## Fixed

- **Security batch 3, platform outbound (findings 8–9; finding 10
  verified fixed in batch 1):** admin-configured outbound URLs
  (knowledge sources, MCP servers, notification webhooks, AI
  providers, SSO discovery/token/JWKS, backup S3, red-team targets,
  brief webhooks) share `platform/outbound-fetch.mjs`: resolve once,
  validate every answer, pin the connection to a validated IP with
  Host/SNI preserved (no DNS-rebinding window), metadata/link-local
  always refused (`169.254.0.0/16`, `fe80::/10`, `100.100.100.200`,
  `fd00:ec2::254`, `metadata.google.internal`), redirects refused by
  default (follow re-validates each hop and strips credential headers
  cross-origin), timeout and body caps per caller. Private/reserved
  answers and plain `http:` require the explicit operator opt-in
  `OUTBOUND_ALLOW_PRIVATE_CIDRS` (comma-separated CIDRs wholly inside
  private space; broader/public CIDRs rejected) — set e.g.
  `127.0.0.0/8,::1/128,172.16.0.0/12` to keep a local
  Ollama/vLLM/MCP/webhook endpoint. Fixed vendor hosts
  (Teams/Telegram/Slack) and red-team targets ignore the opt-in.
  **Breaking:** private endpoints without the opt-in, and public
  plain-http webhooks, stop working until configured/HTTPS.
- **Security batch 1 (2026-12-28 review, migration
  `0122_security_batch1`):** SAML assertions are strict-XML parsed
  (signature-wrapping, duplicate-claim, extra-assertion and
  Reference-URI fixtures refused; claims only from the signed subtree
  outside Signature); workspace `admin` is scoped to its own
  workspace and a distinct `platform_admin` flag gates cross-workspace
  access, global settings/runtime/models/MCP, workspace creation and
  platform-admin grants (earliest existing admin is backfilled;
  SSO/SCIM mapping never grants it); vendor endpoint hosts are bound
  per vendor, unbound/self-hosted endpoints need different-admin
  approval before any credential is sent, and repointing a target
  resets proof and approval. **Breaking:** admins who relied on
  global access need `platform_admin`; custom vendor endpoints stay
  pending until approved.
- **Sessions:** expired sessions and disabled accounts no longer
  authenticate (the lookup now checks expiry and role).
- **Enterprise identity:** SCIM and SSO provisioning are scoped to the
  provider/token workspace; cross-workspace email linking is refused, a
  database trigger guards SCIM links, public SSO slugs are globally
  unique (migration `0113_security_audit` — rename duplicate slugs
  before upgrading), OIDC requires `email_verified=true`, discovery
  endpoints must share the issuer origin, and a browser-binding flow
  cookie prevents login CSRF.
- **SAML:** audience, recipient and `NotOnOrAfter` are required,
  `InResponseTo` must match the flow, and assertion IDs are cached
  until expiry so replays are refused.
- **Secret references:** vendor credentials must use
  `VENDOR_CREDENTIAL_*`, SSO client secrets `env:SSO_CLIENT_SECRET_*`,
  backup refs `env:BACKUP_*`, SSH/WinRM credentials `SSH_*`/`WINRM_*`
  (executor tokens refused; optional
  `SSH_WINRM_CREDENTIAL_BINDINGS=REF=host1|host2`). A team admin can no
  longer name `SETTINGS_KEY`/`DATABASE_URL` and have it sent out.
  **Breaking:** rename existing env vars/refs to the new prefixes.
- **SSRF:** IPv4-mapped/NAT64/6to4/compatible IPv6 forms are decoded and
  classified in platform, pentest and SSH executors; vendor probes
  resolve, refuse private answers, pin the connection and cap the
  response at 256 KB; red-team targets refuse private literals and
  private DNS answers, and retargeting a campaign clears its active
  approval.
- **Rate limits:** public evaluate/webhook/relay/SSO/SCIM endpoints use
  per-client-IP windows instead of one global bucket (or none).
- **Backup:** snapshot stripping now covers `secrets`, `sealed`,
  `auth`, `totp_pending` and similar credential columns.
- **MFA/Coder:** admin MFA reset respects the enrollment gate; Coder
  cannot edit/commit CI workflow files.
- **Executors:** SSH/WinRM requires `SSH_WINRM_ALLOWED_HOSTS`
  (lab opt-out `SSH_WINRM_ALLOW_ANY_HOST=1`); computer browser egress
  fails closed without `COMPUTER_ALLOWED_HOSTS` (lab opt-out
  `COMPUTER_ALLOW_JOB_EGRESS=1`), observe checks the current page, a
  target change starts a fresh profile, Chromium gets a scrubbed
  environment and WebRTC is disabled; pentest egress proxy is required
  by default (`PENTEST_EGRESS_REQUIRED=0` only with firewall rules) and
  host matching is exact or explicit `*.domain`; pentest/coder bind
  loopback by default (`*_BIND_HOST` to change).
- **Relay:** operator policy `RELAY_ALLOWED_CIDRS` (and optional
  `RELAY_ALLOWED_PORTS`) bounds literal and resolved targets;
  link-local/metadata is always refused; SNMP needs an explicit
  community (no `public` fallback). Lab opt-out:
  `RELAY_ALLOW_ANY_LAN=1`.
- **Coder network:** dependency install and Docker build default to
  `--network=none`; operators opt into a restricted network with
  `CODER_INSTALL_NETWORK` / `CODER_BUILD_NETWORK` (registry-only egress
  proxy recommended), and builds use `--no-cache`.
- **Redirects/bodies:** Web Push, SSO, backup S3, executor dispatch,
  Slack response and relay fetches refuse redirects; capped readers
  bound SSO/red-team/vendor upstream bodies.
- **Docs site:** output directory must stay inside `docs-site/`,
  symlinked docs/assets are refused, and a CSP meta tag ships.
- **Misc:** CSP `form-action`, service worker caches only OK
  navigations, audit CSV formula escaping covers leading whitespace.

## Honest limits

- No real screen-reader, live vendor/tenant, or production load proof
  is claimed by this audit; executor fixes are fixture/unit proven.
- SAML canonicalization is still an exclusive-canonicalization
  subset over a strict XML parse, not a maintained SAML library;
  IdPs whose canonicalization differs are refused, never silently
  accepted unsigned.
- Rate limiting is in-process per replica; multi-replica deployments
  still need a shared proxy limiter. Computer-browser DNS rebinding
  and WebSocket egress need network-layer enforcement (proxy/firewall)
  for full closure; CDP interception alone is not a network boundary.
- Executor job signing (approval-bound exact calls verified inside
  each executor) is not implemented; bearer-token secrecy plus
  network isolation remain the boundary. Keep executors on private
  segments with least-privilege accounts.
- `npm audit` could not run in the audit sandbox (registry policy
  403); CI audits platform production dependencies and Dependabot
  covers platform/cloudflare/Actions. Cloudflare and dev-dependency
  audit coverage, digest-pinned base images and older pentest tooling
  remain follow-ups.
- Admin remains organization-wide by design (see platform README):
  grant admin only to trusted organization administrators, and deploy
  separate installations for mutually untrusted organizations.

## សង្ខេបជាភាសាខ្មែរ

ការត្រួតពិនិត្យសុវត្ថិភាពនេះបានជួសជុល៖ session ផុតកំណត់, ការលេចធ្លាយ
អាថ៌កំបាំងតាម credential_ref (ឥឡូវត្រូវប្រើបុព្វបទ
`VENDOR_CREDENTIAL_`, `SSO_CLIENT_SECRET_`, `BACKUP_`), ការបំបែក
workspace ក្នុង SSO/SCIM, SAML replay, SSRF តាម IPv6 mapped,
rate limit តាម IP, ការលុប credential ក្នុង backup, និងគោលការណ៍
operator សម្រាប់ relay/executor (`RELAY_ALLOWED_CIDRS`,
`COMPUTER_ALLOWED_HOSTS`, `SSH_WINRM_ALLOWED_HOSTS`)។ ដែនកំណត់ដែលនៅសល់
ត្រូវបានបញ្ជាក់ខាងលើដោយស្មោះត្រង់។
