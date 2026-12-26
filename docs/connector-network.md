# Connector Hub Phase 2 — network devices

Connect → Connectors (`#Connect/connectors`) now includes read-only
network-device adapters on top of the Connector Hub foundation.

## Adapters

| Adapter | Read path | Proof label |
| --- | --- | --- |
| MikroTik RouterOS REST | `/rest/system/resource`, interface, address, VLAN, ARP, route, neighbor | vendor-read-stub-proven |
| Ubiquiti UniFi | controller login cookie, device/client/network/health for a site; Network controller and UniFi OS paths | vendor-read-stub-proven |
| Cisco IOS-XE RESTCONF | IETF interfaces/routing, Cisco ARP oper, native version | vendor-read-stub-proven |
| Arista eAPI | fixed `runCmds`: show version/interfaces/VLAN/ARP/route/LLDP | vendor-read-stub-proven |
| pfSense REST API | system, interface, gateway, ARP table | vendor-read-stub-proven |
| OPNsense API | system status, interfaces, gateways, ARP, routes | vendor-read-stub-proven |
| Generic SNMPv2c | system GET plus bounded GETNEXT walks: interfaces, IP addresses, VLAN names, ARP, routes | generic-live code; live device depends on deployment network |
| Generic NETCONF | fixed subtree `<get>` RPC profiles (IETF/OpenConfig/Cisco) | profile-stub |
| Generic SSH | fixed vendor show/read profiles via isolated executor | executor-read |

“Stub-proven” means each adapter was exercised against a local
vendor-shaped stub server in preview E2E and unit tests. It does not
mean a real MikroTik/UniFi/Cisco/Arista/pfSense/OPNsense device has
been connected yet. A successful sync against an operator's real
endpoint is labelled `live-read` for that instance.

NETCONF transport is not bundled yet: Virgo validates and records
the exact fixed RPC and executes nothing. SSH fixed show/read
profiles execute only through the isolated SSH/WinRM executor with
host-key pinning and credential env refs (see
`docs/ssh-winrm-executor.md`); arbitrary shell, argv and RPC
filters are rejected.

## Normalized network inventory

Every adapter normalizes into the same asset/event tables:

- device asset with vendor/model/version/serial where reported;
- interfaces with status, MAC, address, VLAN, speed and neighbor;
- VLANs, ARP/client entries and routes/gateways;
- topology hints derived from LLDP/uplink neighbors, ARP endpoints,
  route next-hops and VLAN membership;
- events for interface-down, gateway-down, UniFi health and sync
  inventory summaries.

Topology hints are evidence from device tables, not proof of
physical cabling. Arrays are capped, raw vendor payloads are not
stored, and credentials never appear in normalized detail.

## Safety model

- Read-only sync only. Write capabilities still only create an
  approval request with a written reason and dry-run preview; a
  different administrator must approve and nothing is executed.
- Credentials are AES-256-GCM sealed under `SETTINGS_KEY`, never
  returned. UniFi session cookies are used only during sync and are
  not stored.
- Endpoint DNS answers are validated and the connection is pinned
  to a validated IP with Host/SNI preserved. Redirects are not
  followed by the sync client.
- Private/LAN addresses require explicit per-connector opt-in.
  Link-local/cloud-metadata addresses are always refused.
- Self-signed device TLS requires explicit per-connector opt-in;
  certificate verification stays on by default.
- SNMP walks are bounded (200 rows per table by default) and use
  read-only GET/GETNEXT. SNMPv3 is not claimed yet.

## ARTEX-style security tie-in

Network assets enter a pentest engagement only by explicit operator
action and only when the host is already inside engagement scope —
Connector Hub never widens scope. Network/security events can be
imported into findings SLA against a scoped asset. Approval modes,
budgets, kill switch and SSRF rules are unchanged.

## Limits

- No live vendor device proof yet; firmware/API-package differences
  (especially pfSense REST API versions and UniFi controller types)
  may need endpoint adjustments.
- Optional vendor endpoints that fail are skipped, so a partial
  inventory can look smaller than the real device.
- No config backup/diff, NetFlow/IPFIX, SNMP traps or SNMPv3 yet.
- No write execution, reboot, interface toggle or config push.

Migration `0079_connector_network` only widens the protocol check
to allow NETCONF instances; network inventory is stored in the
existing connector asset/event detail JSON from `0078_connector_hub`.
