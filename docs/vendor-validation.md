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
