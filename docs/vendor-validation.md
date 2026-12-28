# Live vendor validation pack

Connect → Vendor validation (`#Connect/vendor-validation`) proves —
honestly — whether a vendor integration actually works against the real
vendor endpoint, instead of leaving it labelled stub-proven forever.

## Vendors

Slack (`auth.test`), Jira Cloud (`/rest/api/3/myself`), ServiceNow
(bounded `sys_user` read), Splunk (server info), AWS STS shape check,
Azure subscriptions, Google Cloud projects, Fortinet FortiGate, Palo
Alto PAN-OS, CrowdStrike Falcon, Microsoft Defender, Tenable/Nessus,
plus a generic vendor HTTPS identity/health probe. Every probe is a
fixed read-only identity/health call; Virgo never writes to the vendor.

## Credentials: refs only

Targets store `credential_ref` — the **name** of a server environment
variable (for example `VENDOR_CREDENTIAL_SLACK`, `VENDOR_CREDENTIAL_JIRA` holding
`email:api_token`). The value is read at probe time, sent only to the
declared vendor endpoint, and never stored, logged, returned or put in
evidence (excerpts are redacted and digested). Credential values in the
API request are refused. Endpoints must be credential-free public
https; private endpoints belong behind the LAN relay.

Endpoint hosts are bound to the vendor (for example Slack only
`slack.com`/`api.slack.com`, Jira only `*.atlassian.net`). Self-hosted
or generic endpoints (Splunk, FortiGate, PAN-OS, generic HTTPS, or any
unbound host) start **approval pending**: no credential is sent —
manually, in the wizard, or on the health schedule — until a
*different* administrator approves the endpoint. Changing vendor,
endpoint, credential ref or auth type resets proof to `unvalidated`
and resets approval for unbound hosts, so stale live-verified proof
never survives repointing. Migration `0122_security_batch1` backfills
bound hosts as approved and everything else as pending.

## Proof labels

- **live-verified** — the real endpoint answered 2xx with the expected
  vendor response shape.
- **live-reachable** — 2xx, but the expected shape was not confirmed.
- **auth-failed** — vendor answered 401/403.
- **failed** — network error, non-2xx, or the credential ref is unset.
- **simulated** — sample/simulate evidence; no endpoint was contacted
  and it never counts as live proof.
- **expired** — proof older than the target's revalidate window
  (default 30 days); the target is due until revalidated.

**Revalidate due** re-runs every expired/unvalidated/failed target
(simulated targets are skipped). Evidence export downloads a Markdown
pack with targets, proof labels, run history and SHA-256 digests.

## Honest limits

A live-verified probe proves the credential and endpoint work for that
read at that moment — not full connector coverage, write access or
vendor-side data quality. AWS uses an STS shape check only; SigV4-signed
calls stay with the cloud connector. OAuth token refresh is the
operator's job: when a token expires the probe honestly reports
auth-failed. Sample targets are simulated. Migration
`0105_vendor_validation`.

## Connector health auto-revalidation

The **Connector health auto-revalidation** panel on the same page
schedules those probes so proof does not silently expire. An
administrator sets the workspace policy: enable/disable (the kill
switch — disabled means no scheduled probes and no alert sweep),
interval hours, due window days (proof is refreshed before it
expires), max attempts, retry backoff minutes (exponential, capped at
24h) and batch size. Each target can override auto-revalidate on/off
and its interval. **Run tick now** forces one bounded tick for
testing; the background scheduler ticks every minute
(`VENDOR_HEALTH_INTERVAL_MS=0` disables the timer entirely).

Only targets that already name a `credential_ref` are eligible.
Simulated targets are always skipped and never labelled live, and
credential values are never accepted, stored or logged — the probe
reads the named server environment variable at run time only. Due
targets are claimed with a per-target lease (`for update skip
locked`), so replicas and overlapping ticks never double-probe a
target. Failures retry with backoff up to the attempt cap, then wait
for the next interval.

Every manual, scheduled and retry run is persisted with its proof
label, latency, timestamp, trigger and attempt. The health table
shows status pills, next due, last success, success rate, consecutive
failures and a last-10-runs trend per target.

Expiry alerts — proof expiring soon, expired, auth-failed and
repeated failure — are deduped: one open alert per target and kind,
mirrored to one open security incident (existing notification
channels fire only when a new incident is created). A successful
revalidation resolves the alert and auto-resolves the unassigned
incident; staff-owned incidents stay open. Migration
`0118_connector_health`.

Honest limit: a scheduled probe proves the credential and endpoint
for that fixed read at that moment only. It does not prove full
connector coverage or vendor-side data quality, and fixture/stub
proof never claims a live vendor tenant.

## Live connector onboarding wizard

The **Live connector onboarding** panel on the same page guides an
administrator through connecting a real vendor in six persisted steps:
vendor → credential ref → endpoint/scope → live probe → health
schedule → review. Drafts are stored server-side (migration
`0121_connector_onboarding_wizard`) and can be resumed or abandoned;
only one draft is shown at a time, with recent completions listed.

The credential step names the server environment variable
(`VENDOR_CREDENTIAL_*`) and can check whether it is set — only a
present/absent answer is returned, never the value, and credential
values in requests are refused. The probe step runs the same fixed
read-only identity/health call as manual validation and records the
honest proof label with plain guidance (verified, reachable,
auth-failed, credential missing, or failed). Simulated evidence is
never used in onboarding. Finishing requires a recorded probe attempt;
it applies the per-target auto-revalidate/interval override and can
enable the workspace health schedule in the same step. A failed or
auth-failed proof can still finish — recorded honestly, never dressed
up as live — so the health schedule keeps retrying and alerting.

សេចក្តីសង្ខេប៖ អ្នកជំនួយរៀបចំឧបករណ៍ភ្ជាប់ពិតនាំអ្នកគ្រប់គ្រងតាម
៦ ជំហាន — អ្នកលក់, credential ref, endpoint, ការស៊ើបពិត,
កាលវិភាគសុខភាព និងការពិនិត្យឡើងវិញ។ មានតែឈ្មោះអថេរបរិស្ថាន
ប៉ុណ្ណោះដែលរក្សាទុក ហើយភស្តុតាង simulated មិនដែលប្រើទេ។

Honest limits: onboarding proves the credential and endpoint for that
fixed read at probe time only — not full connector coverage or write
access. No live vendor tenant is claimed from fixture proof; the
operator still sets the secret on the server and refreshes expiring
OAuth tokens.
