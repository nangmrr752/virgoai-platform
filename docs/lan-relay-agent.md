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
5. **Results are normalized** into Connector Hub assets/events under a
   `relay:<name>` connector instance, with secret-shaped text redacted
   and caps of 100 assets / 100 events per job.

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
  operator allowlisted for that relay's targets. It holds no device
  credentials in Virgo and accepts no inbound connections.
- Every enrollment, target, job, kill, rotation and completion is
  audit-logged.

## Install the agent

See [`relay-agent/README.md`](../relay-agent/README.md) for Docker and
Node install steps.

## Honest limits

- The bundled `relay-agent/` executor is **stub/simulated**: it proves
  the enrollment, heartbeat, claim, nonce and ingest pipeline and
  returns labelled synthetic results, but it does not contact a real
  SNMP/HTTPS/DNS device yet. The **Simulate agent run** button does the
  same from the UI. Real device reads replace `simulateProfile()`
  behind the same contract.
- Polling means job latency up to the poll interval (default 30s);
  there is no push channel.
- One enrollment token per relay; a stolen token can claim that relay's
  jobs until it expires or is revoked — keep the kill switch and
  rotation in your incident runbook.
- Hostname targets are checked by name and port allowlist; CIDR checks
  apply to IP targets (DNS rebinding defence belongs in the real
  executor's resolver checks).
