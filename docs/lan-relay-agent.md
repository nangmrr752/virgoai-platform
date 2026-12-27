# LAN connector relay agent

**Connect → LAN relay** (`#Connect/lan-relay`) reaches devices on branch
and office LANs that Virgo cannot connect to directly, without inbound
ports or a VPN. A small relay agent inside the site talks to Virgo
**outbound-only** over HTTPS: it heartbeats, claims queued jobs and posts
results.

## How it works

1. **Enroll a relay** in Virgo. The enrollment token (`virgo_relay_…`) is
   shown once and stored hashed; it expires (default 90 days, 1–365) and
   can be rotated or revoked at any time.
2. **Allowlist targets** per relay: host (hostname or IP), optional CIDR,
   up to 20 ports, and the fixed read profiles that target may run. A
   target IP must sit inside its CIDR.
3. **Queue jobs** from Virgo. A job is one fixed connector read profile
   against one allowlisted target/port:
   `snmp-system`, `snmp-interfaces`, `https-health`,
   `tcp-service-banner`, `dns-records`, `device-inventory`.
   Arbitrary shell, argv, scripts, URLs and proxying are refused in job
   creation, in the agent, and in result ingest.
4. **The agent polls**: `POST /api/relay/heartbeat`,
   `POST /api/relay/jobs/claim` (oldest queued job, atomic claim), then
   `POST /api/relay/jobs/:id/result` with the job nonce.
5. **The bundled agent executes real bounded reads**: SNMPv2c GET
   (system) and GETNEXT walks (interfaces, capped), HTTPS health on a
   pinned IP with TLS SNI/Host (redirects reported, not followed), TCP
   banner (sends nothing), DNS records (wire client to the site
   resolver when `RELAY_DNS_SERVER` is set, TCP retry on truncation),
   and a device-inventory composite. Hostnames are resolved once,
   pinned, and — when a CIDR is allowlisted — every resolved address
   must sit inside it, so DNS rebinding cannot escape the allowlist.
   Per-read and whole-job timeouts cap every profile.
6. **Results are normalized** into Connector Hub assets/events under a
   `relay:<name>` connector instance, with secret-shaped text redacted,
   caps of 100 assets / 100 events per job, and a proof label:
   `live-read` for real executor results, `simulated` only for the
   explicit stub.

## Safety controls

- **Expiry everywhere**: enrollment tokens expire; jobs expire
  (default 15 minutes, 5–120) and expired jobs cannot be claimed or
  completed.
- **Replay protection**: each job carries a random nonce; the result
  must present it, and a receipt row makes a second result for the same
  nonce a `409` refusal.
- **Kill switch**: one click stops heartbeats, claims and results for a
  relay and cancels its queued/claimed jobs. Releasing it resumes normal
  polling; token rotation/revocation is separate.
- **Least privilege**: the agent can only run the profiles and ports the
  operator allowlisted for that relay's targets. Device credentials
  live only in the agent's environment (`RELAY_SNMP_COMMUNITY` or the
  env var named by `RELAY_SNMP_COMMUNITY_REF`, optional
  `RELAY_HTTPS_CA_FILE`); a job payload carrying a credential-shaped
  field is refused in Virgo, in the agent and in result ingest. The
  agent accepts no inbound connections.
- **Stub is explicit only**: simulated results happen only when the
  operator sets `RELAY_EXECUTOR=stub` on the agent (or clicks
  **Simulate agent run** in the UI); the default executor performs
  real reads and every result is labelled `live-read` or `simulated`.
- Every enrollment, target, job, kill, rotation and completion is
  audit-logged.

## Install the agent

See [`relay-agent/README.md`](../relay-agent/README.md) for Docker and
Node install steps.

## Honest limits

- The bundled `relay-agent/` executor performs real fixed-profile
  reads, proven in tests against local SNMP/HTTPS/TCP/DNS fixtures; a
  live customer device has not been claimed. SNMP is v2c only (no
  v3 auth/privacy yet) and the community must be set explicitly in
  the agent environment (no `public` fallback). The agent also
  requires operator policy `RELAY_ALLOWED_CIDRS` (optional
  `RELAY_ALLOWED_PORTS`); literal/resolved targets outside it and
  link-local/metadata addresses are refused. Only an isolated lab
  may set `RELAY_ALLOW_ANY_LAN=1`. HTTPS health checks one fixed path
  (`RELAY_HTTPS_HEALTH_PATH`, default `/`) and self-signed certificates
  are refused unless `RELAY_HTTPS_ALLOW_SELF_SIGNED=1` or a CA file is
  provided. The **Simulate agent run** button and
  `RELAY_EXECUTOR=stub` remain labelled simulation for pipeline checks.
- Polling means job latency up to the poll interval (default 30s);
  there is no push channel.
- One enrollment token per relay; a stolen token can claim that relay's
  jobs until it expires or is revoked — keep the kill switch and
  rotation in your incident runbook.
- Hostname targets are resolved by the agent, pinned to one validated
  address, and refused when any resolved IPv4 address falls outside
  the allowlisted CIDR; IPv6 targets skip CIDR checks (IPv4 CIDRs
  only).
