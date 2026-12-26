# Connector Hub

Connect → Connectors (`#Connect/connectors`) is Virgo's universal registry for
device, network, security, server, DevOps and application tools.

## What Phase 1 proves

- **Catalog + registry** across all six categories, with capability
  declarations (read/write), maturity labels, owner/environment,
  health, last sync and audit events.
- **Generic REST** — pinned-IP GET sync (DNS answers validated,
  connection pinned, redirects not followed by the sync client),
  bearer/API-key/basic credentials sealed under `SETTINGS_KEY`,
  dotted JSON paths for assets/events, normalized storage.
- **Generic OpenAPI** — discovers documented paths as assets.
- **Generic SNMPv2c** — read-only GET of sysDescr, sysName, uptime
  and interface count for switches/routers/UPS/printers.
- **Generic SSH / Windows WinRM profiles** — fixed read-only profiles
  dispatched only to the isolated `ssh-winrm-executor/` sidecar
  (host-key fingerprint pinning, WinRM HTTPS NTLM/Basic, credential
  env refs only; see `docs/ssh-winrm-executor.md`). Arbitrary
  shell/PowerShell is rejected. Without the executor configured,
  sync is labelled `stub` and executes nothing.
- **Generic webhook-in** — per-connector bearer token shown once and
  stored hashed; payloads `{assets:[...],events:[...]}` normalize
  into the same asset/event tables.
- **Generic syslog** — RFC3164/5424-style parsing into normalized
  events, authenticated paste ingest, and an optional UDP receiver
  (`CONNECTOR_SYSLOG_PORT` + `CONNECTOR_SYSLOG_INSTANCE_ID`).
- **Scheduler** — due REST/OpenAPI/SNMP connectors (plus SSH/WinRM
  when the executor is configured) claim atomically
  (next run advanced at claim) so replicas do not double-sync.
- **Sample data** — one stub connector per category, clearly labelled.

## Safety model

- Read-only by default. Write capabilities only create an approval
  request with a written reason and dry-run preview; a different
  administrator must approve, and Phase 1 records
  `approved_not_executed` — it never executes a write.
- Credentials are AES-256-GCM sealed under `SETTINGS_KEY` and never
  returned by the API. Without `SETTINGS_KEY`, credential-bearing
  connectors cannot be created.
- Private/LAN addresses are refused unless the administrator enables
  explicit per-connector private-network opt-in. Link-local and
  cloud-metadata addresses are always refused.
- Vendor catalog entries (Cisco, MikroTik, Fortinet, EDR, Proxmox,
  GitHub Actions, PagerDuty, databases, …) are labelled
  `planned-generic-rest`: today they connect through the generic
  protocols where the tool supports them. Vendor-native live sync is
  not claimed until built and proven in its own PR.

## ARTEX-style security tie-in

Connector-discovered assets can be added to a pentest engagement only
by explicit operator action, and only when the asset host is already
inside that engagement's scope — Connector Hub never widens scope.
Security events can be imported into the engagement's findings, where
the findings SLA/dedupe/trend workflow applies. Scope, approval
modes, budgets, kill switch and SSRF rules are unchanged.

## Roadmap

Network config backup/diff + NetFlow/SNMPv3, NETCONF transport,
security EDR/WAF/scanner/Vault live connectors,
DevOps live APIs, and application health connectors — read-only
first, stub-proven then live-proven, each labelled honestly.

Migration `0078_connector_hub`.
