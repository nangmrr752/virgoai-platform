# Virgo LAN relay agent

Outbound-only relay for branch/office LANs that Virgo cannot reach
directly. The agent runs inside the site, polls Virgo over outbound
HTTPS, heartbeats, claims queued jobs and posts results. It listens on
no port, needs no inbound firewall rule or VPN, never runs a shell and
never proxies arbitrary traffic.

> **Honest limit:** the bundled executor is a **stub/simulated**
> implementation. It validates the job contract and returns clearly
> labelled synthetic results; it does not contact a real device yet.
> Replace `simulateProfile()` in `agent.js` with real read-only
> SNMP/HTTPS/DNS reads behind the same contract for production use.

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
  virgo-relay-agent
```

Or without Docker (Node 22+):

```bash
VIRGO_URL=https://your-virgo.example.org RELAY_TOKEN=virgo_relay_… \
  node relay-agent/agent.js          # add --once for a single poll
```

Optional: `RELAY_POLL_SECONDS` (5–300, default 30).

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
