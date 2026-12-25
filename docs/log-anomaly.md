# AI log anomaly & attack correlation

Observe → Log anomaly (also Security → Attack correlation,
`#Observe/anomaly` / `#Security/anomaly`) auto-scans application,
network and security-tool logs for abnormal behaviour and attacker
exploitation attempts, then correlates evidence across sources.

## Sources and formats

- **Connector Hub events**: syslog, webhook-in and vendor connector
  events are pulled on every scan. Device/network categories map to
  network logs, security to security logs, and application/server/
  DevOps to application logs.
- **Paste/upload**: JSON, NDJSON, CSV, RFC3164/RFC5424 syslog, CEF,
  LEEF and plain lines. Caps: 1 MB and 5,000 events per ingest.
- Events are normalized (time, kind, service, asset, source IP, user,
  device, session, geo, severity, status, message, template, bytes,
  port). Passwords, tokens, cookies, authorization and API keys are
  redacted before storage. Retention defaults to 30 days per source
  (1–365 configurable) with a hard cap of 20,000 events per workspace.

## Detection

Deterministic first, so it works with no model server:

- **Exploit signatures**: SQL injection, XSS, RCE, path traversal,
  SSRF, authentication attacks, credential stuffing, privilege
  escalation, exfiltration, C2/beaconing, port scans and WAF/IPS
  blocks. URL-encoded payloads are decoded before matching.
- **Baselines/anomalies**: hourly volume and error spikes versus the
  service median, rare high-severity templates, brute-force counts,
  many-user credential stuffing, ≥8 probed ports, impossible travel
  (same user, two geos within an hour), off-hours suspicious activity,
  large transfers and regular-interval network beaconing.
- **Correlation**: suspicious events sharing source IP, user, device,
  session or asset within the correlation window (default 60 minutes)
  form one attack chain. Confidence combines the strongest signal,
  number of log kinds, signature/anomaly diversity and event count.
  Chains carry severity, entities, timeline, reasons and MITRE
  ATT&CK technique labels.

The optional AI summary only sees the deterministic chains, must cite
them as `[L1]`, `[L2]`, … and is discarded for the template summary
when it cannot cite. Log text is treated as untrusted data.

## Scheduling, incidents and response

- Schedules run every 5 minutes to 7 days over a 1–720 hour window.
  Due schedules are claimed atomically (`FOR UPDATE SKIP LOCKED`,
  next run advanced at claim), so replicas do not double-run.
  Run-now, enable/disable, history and diff (new / escalated / gone
  chains) are in the UI.
- Chains at or above the schedule confidence threshold open a
  deduped incident (`log-anomaly:<fingerprint>`) and notify through
  the normal incident channels (Telegram/webhook/email, Slack/Jira).
  Re-scans update the same chain/incident instead of duplicating.
- Response actions (block IP, disable user, isolate device, WAF
  rule, revoke sessions) are **approval-only**: a written reason is
  required, a different administrator decides, and approval is
  recorded as `approved_not_executed`. Virgo never auto-blocks.

## Honest limits

- Detection is signature + statistical-baseline based, not proof of
  compromise; confidence is a triage score. Encrypted/obfuscated
  payloads and novel exploits may be missed, and busy legitimate
  scanners/admins can look like attackers.
- Geo and off-hours checks depend on fields present in the logs and
  use UTC hours; there is no GeoIP lookup or per-user timezone.
- Connector events are only as complete as the connectors feeding
  them; Virgo does not tail files on remote hosts itself.
- AI summary success depends on a configured model; the template
  summary is always available and labelled.
