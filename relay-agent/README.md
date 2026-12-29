# Virgo LAN relay agent

Outbound-only relay for branch/office LANs that Virgo cannot reach
directly. The agent runs inside the site, polls Virgo over outbound
HTTPS, heartbeats, claims queued jobs and posts results. It listens on
no port, needs no inbound firewall rule or VPN, never runs a shell and
never proxies arbitrary traffic.

> The bundled executor performs **real bounded read-only reads**:
> SNMPv2c GET/walk, pinned-IP HTTPS health, TCP banner, DNS records
> and a device-inventory composite, proven in tests against local
> fixtures. Simulated results happen **only** when you explicitly set
> `RELAY_EXECUTOR=stub`, and are labelled simulated end to end.

## Install

1. In Virgo: **Connect → LAN relay → Sample relay** (or create a relay),
   then copy the enrollment token shown once.
2. Allowlist targets (CIDR / host / ports / read profiles) for the relay.
3. Run the agent inside the site LAN:

```bash
docker build -t virgo-relay-agent relay-agent
docker run -d --restart unless-stopped --read-only --cap-drop=ALL \
  --security-opt=no-new-privileges --memory=128m \
  -e VIRGO_URL=https://your-virgo.example.org \
  -e RELAY_TOKEN=virgo_relay_… \
  -e RELAY_ALLOWED_CIDRS=192.168.10.0/24 \
  -e RELAY_ALLOWED_PORTS=161,443,53 \
  -e RELAY_SNMP_COMMUNITY=change-me \
  virgo-relay-agent
```

Or without Docker (Node 22+):

```bash
VIRGO_URL=https://your-virgo.example.org RELAY_TOKEN=virgo_relay_… \
  RELAY_ALLOWED_CIDRS=192.168.10.0/24 RELAY_ALLOWED_PORTS=161,443,53 \
  RELAY_SNMP_COMMUNITY=change-me \
  node relay-agent/agent.js          # add --once for a single poll
```

Required operator policy (credentials live here, never in job payloads):

- `RELAY_ALLOWED_CIDRS` **and** `RELAY_ALLOWED_PORTS` — both are
  mandatory in real mode: comma-separated CIDRs and ports (e.g.
  `161,443,53`) this agent may contact. Literal, resolved and
  `dns-records` answers outside them are refused (a DNS name is only
  read further once its A answer is proven inside the CIDRs), and
  link-local/metadata addresses (`169.254.0.0/16`, `fe80::/10`,
  `fd00:ec2::254`) are always refused. Only an isolated lab may set
  `RELAY_ALLOW_ANY_LAN=1` instead. SNMP responses must match the
  community, unpredictable request id and requested varbinds, or they
  are ignored; a job deadline cancels its sockets and the agent waits
  for the profile to really stop before claiming the next job.
  SNMPv2c remains plaintext — keep the community read-only and the
  relay on a trusted LAN segment (SNMPv3 is not implemented).
- `RELAY_SNMP_COMMUNITY` — SNMPv2c read community; **required** for
  SNMP profiles (there is no `public` fallback), or
  `RELAY_SNMP_COMMUNITY_REF=MY_VAR` to read it from another env var.
- `RELAY_HTTPS_HEALTH_PATH` — fixed health path (default `/`).
- `RELAY_HTTPS_CA_FILE` — CA bundle for internal PKI;
  `RELAY_HTTPS_ALLOW_SELF_SIGNED=1` explicitly accepts self-signed.
- `RELAY_DNS_SERVER` — site resolver `host[:port]` for DNS profiles.
- `RELAY_JOB_TIMEOUT_MS` (1000–60000, default 15000),
  `RELAY_MAX_INTERFACES` (1–128, default 64),
  `RELAY_POLL_SECONDS` (5–300, default 30).
- `RELAY_EXECUTOR=stub` — explicit simulation only; default is real.

## Contract

- `POST /api/relay/heartbeat` — Bearer enrollment token; reports version.
- `POST /api/relay/jobs/claim` — claims the oldest queued, unexpired job.
- `POST /api/relay/jobs/:id/result` — must present the job `nonce`;
  replayed results are refused, expired jobs cannot complete.

Jobs are fixed read profiles only (`snmp-system`, `snmp-interfaces`,
`https-health`, `tcp-service-banner`, `dns-records`, `device-inventory`)
against operator-allowlisted targets. The kill switch in Virgo stops
heartbeats, claims and results immediately and cancels queued jobs.
Rotate or revoke the enrollment token in Virgo at any time; tokens are
stored hashed and expire (default 90 days).
