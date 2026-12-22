# Certificate & domain expiry watchdog

Operations → **Certs** watches your public domains so an expired TLS
certificate or lapsed domain registration never surprises you.

## What it tracks

- **Registry**: domain, port (default 443), owner, registrar,
  domain-registration expiry date, auto-renew flag, warning threshold
  (default 30 days).
- **Live TLS check**: connects to the domain and records certificate
  expiry, issuer, subject CN, SANs, protocol, chain validation result
  and fingerprint.
- **Status**: `ok` → `warning` (within your threshold) → `high`
  (≤14 days) → `critical` (≤7 days) → `expired`. The worse of
  certificate vs domain-registration expiry wins.
- **Incidents**: checking a domain whose certificate or registration is
  inside the warning window raises one deduped incident
  (`cert-expiry:<id>`) with the dates, owner and next steps.
- **Renewal checklist**: six steps from registrar/CA access through
  deploy-everywhere to outside verification and registry update.
- **Manual record**: for endpoints Virgo cannot reach (CDN-only, mTLS),
  record the observed certificate expiry yourself; it is labelled
  manual and assessed the same way.

## SSRF safety

Checks only ever connect to **public** addresses: the hostname is
resolved first, any private/reserved answer (including cloud metadata
`169.254.169.254`) refuses the check, and the socket is pinned to a
validated IP with SNI set to the hostname so a second DNS answer cannot
rebind the connection. Internal names (`.local`, `.internal`,
`localhost`) and bare IPs cannot be registered. Certificate validation
errors are recorded, not trusted — an expired or self-signed certificate
is still readable for its expiry date.

## Honest limits

- Virgo **observes only**: it never renews certificates, buys domains,
  or edits DNS/registrar records. Auto-renew being "on" is your record,
  not proof it succeeded — verify after each renewal.
- Checks run when you press **Check TLS now** / **Check all now**
  (max 50 domains per sweep); there is no background scheduler yet, so
  pair it with your existing cron/alerting cadence.
- Domain-registration expiry is what you enter; Virgo does not query
  WHOIS/RDAP.
- One endpoint per registry entry: register CDN, load balancer and
  origin hostnames separately if they terminate TLS independently.

Migration `0051_cert_watch`.

CI re-run note: expiry incidents dedupe per registry entry.

Expiry status uses the worse of certificate and domain-registration dates.
