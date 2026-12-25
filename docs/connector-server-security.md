# Connector Hub Phase 3 — server & security connectors

Connect → Connectors. Read-only vendor adapters, labelled
**vendor-read-stub-proven**: proven against local vendor-shaped stub
servers in tests and preview, not yet claimed live on a real system.
Credentials are sealed under `SETTINGS_KEY` and never returned; sync
uses the pinned-IP SSRF-checked transport with explicit per-connector
private-network (LAN) and self-signed-TLS opt-ins. Metadata/link-local
addresses are always refused. Writes remain approval-only and are
never executed.

## Server adapters

| Connector | Read | Auth |
|---|---|---|
| Proxmox VE | nodes, cluster resources (VMs/CTs/storage), quorum | API token (`user@realm!tokenid` + secret) |
| VMware vSphere REST | VMs, ESXi hosts, datastores | vCenter basic → session token |
| TrueNAS | system info, pools, services, alerts | API key (bearer) |
| Redfish / iDRAC / iLO | system model/serial/health/power, chassis, managers | BMC basic |
| Docker Engine API | version, containers, images, host info | none (use TLS/socket proxy) |
| Podman API | libpod version, containers, images, host info | none (use TLS/socket proxy) |

Unhealthy nodes/hosts/pools, critical BMC health and exited/restarting
containers become normalized events. Assets carry counts (nodes,
guests, VMs, containers…) shown in the Server & security inventory
card.

## Security adapters

| Connector | Read | Auth |
|---|---|---|
| Wazuh SIEM/XDR | agents, manager status, alerts where exposed | basic → JWT |
| CrowdSec | LAPI decisions (bans) and alerts | bouncer API key (`X-Api-Key`) |
| Suricata EVE JSON | alert/flow/DNS/HTTP events from a JSON feed path | optional bearer |
| Zeek JSON logs | conn/notice/ssl/dns records from a JSON feed path | optional bearer |
| Falco | runtime events (rule, priority, container, user) | optional bearer |
| Trivy report | vulnerabilities by target, severity, fixed version | optional bearer |
| Grype report | vulnerability matches, artifact, fix state | optional bearer |
| HashiCorp Vault | **metadata only**: seal/health, mounts, auth methods | token (`X-Vault-Token`) |
| Cloudflare WAF | zone status, firewall events (zone ID required) | API token (bearer) |

Vault secret values are never requested, returned or stored — only
mount/auth type metadata. A sealed Vault raises a critical event.

## Log-anomaly correlation feed

Security events are normalized with `ip`, `user`, `asset` and
`service` detail fields, so the scheduled log-anomaly scan
(Observe → Log anomaly / Security → Attack correlation) can chain a
Wazuh/CrowdSec/Suricata/Zeek/Falco/Cloudflare event with application
and network logs from the same attacker IP, user or asset. Virgo
never auto-blocks; response actions stay approval-only there.

## Fixed profiles (stub transport)

- **Windows Server (WinRM)** — fixed PowerShell read profiles
  (inventory, security posture, network). Arbitrary commands are
  rejected and the transport executor is not bundled yet, so syncs
  are labelled stub and execute nothing. Migration
  `0084_connector_server_security` allows the `winrm` protocol.
- **Linux SSH** — new fixed profiles `linux-security`,
  `linux-network` and `docker-host` join the existing SSH catalog;
  same stub-transport honesty as Phase 1.

## ARTEX tie-in

Server/security assets enter an ARTEX-style pentest engagement only by
explicit operator action and only when already inside the engagement
scope; Connector Hub never widens scope. Security events import into
findings SLA against a scoped asset, also explicitly.

## Honest limits

- Stub-proven adapters; no live Proxmox/vCenter/TrueNAS/BMC/Docker/
  Wazuh/CrowdSec/Vault/Cloudflare system was contacted in testing.
- Suricata/Zeek/Falco/Trivy/Grype read a JSON feed/report endpoint you
  expose (feed path configurable); Virgo does not tail files on the
  sensor host.
- Docker/Podman APIs are unauthenticated by default — put them behind
  TLS or a socket proxy and keep the LAN opt-in deliberate.
- Wazuh alerts depend on what the manager API exposes; indexer-backed
  alert search is not claimed.
- WinRM/SSH transports are not executed.
