# SSH/WinRM executor

Connect → Connectors. Generic SSH and Windows Server (WinRM)
connectors run **fixed read-only profiles** through the isolated
`ssh-winrm-executor/` sidecar. The platform host never opens SSH or
WinRM itself, never sends command strings, and never receives or
stores the target credential value.

Without the executor configured — or without a connector
`credential_ref` (and, for SSH, a pinned host-key fingerprint) —
syncs stay honestly labelled `stub` and execute nothing. Successful
executor reads carry `proof: live-read` on the connector, asset and
event, with a redacted output excerpt in the asset detail.

## Profiles

- **SSH:** `linux-inventory`, `linux-services`, `linux-security`,
  `linux-network`, `docker-host`, `network-show`, `cisco-show`,
  `arista-show`, `mikrotik-read`, `pfsense-read`.
- **WinRM:** `windows-inventory`, `windows-security`,
  `windows-network`.

Command strings live only in `ssh-winrm-executor/profiles.js`.
Arbitrary shell, argv, scripts and PowerShell fields are refused by
both the platform and the executor.

## Setup

1. Run the sidecar isolated on the management segment (see
   `ssh-winrm-executor/README.md`) with
   `SSH_WINRM_EXECUTOR_ENABLED=1`, a long
   `SSH_WINRM_EXECUTOR_TOKEN`, required
   `SSH_WINRM_ALLOWED_HOSTS` (lab opt-out
   `SSH_WINRM_ALLOW_ANY_HOST=1`), and one environment variable per
   credential you will reference, e.g. `SSH_APP_SERVER_KEY` or
   `WINRM_APP_PASSWORD`.
2. Set `SSH_WINRM_EXECUTOR_URL` and `SSH_WINRM_EXECUTOR_TOKEN` on
   the platform. Use loopback, a private service network, or HTTPS.
3. Create the connector with username, fixed profile and
   `credential_ref` naming the executor env var. For SSH also paste
   the host key fingerprint (`SHA256:...`, from
   `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` on the host).
   For WinRM choose auth explicitly: `ntlm` or `basic`.
4. Private/LAN targets still need the connector's explicit
   private-network opt-in. Metadata/link-local addresses are always
   refused, and the platform resolves + pins the target IP before
   dispatch so DNS cannot rebind between check and connect.

## Safety model

- **SSH host-key pinning:** the executor keyscans the pinned IP,
  compares the SHA256 fingerprint with the connector's pin, writes a
  temporary `known_hosts`, and runs OpenSSH shell-free with
  `StrictHostKeyChecking=yes`. Unpinned SSH and mismatches refuse.
- **Credential env refs only:** SSH accepts a private-key PEM, an
  absolute mounted identity-file path, or a password (askpass
  helper) from the named executor env var. WinRM reads its password
  from the named env var. Credential values in connector forms or
  executor jobs are refused.
- **WinRM HTTPS only:** port 5985/HTTP is refused. `ntlm` is
  NTLMv2 over TLS (no message sealing; TLS provides transport
  security); `basic` is explicit per connector. Self-signed TLS
  needs the connector opt-in, or pin an internal CA with
  `SSH_WINRM_CA_FILE` in the executor.
- **Bounds:** 60s platform dispatch timeout, executor profile
  timeout 5–120s, output cap 16 KiB from the platform (executor
  accepts 1–64 KiB), concurrency cap, and secret/email redaction
  before results return to Virgo.
- **Scheduler:** SSH/WinRM connectors join the atomic-claim sync
  scheduler only when the executor is configured.
- Connector writes remain approval-only and are never executed by
  this executor.

## Honest limits

- Proven in tests against injected OpenSSH-binary fixtures
  (argv, pinning, env-ref key/password, redaction) and a local
  HTTPS WS-Man stub for WinRM Basic + NTLMv2 SOAP
  create/command/receive/delete. No live customer SSH host or
  Windows server was contacted in testing; `sshd` was unavailable
  in the build sandbox, so a real SSH login is not claimed.
- NTLM here is NTLMv2 authentication over TLS without SPNEGO/Kerberos
  or message encryption/sealing. Domains that require Kerberos,
  CredSSP, or WinRM message encryption need a different transport.
- SSH password auth depends on the target accepting
  password/keyboard-interactive; key auth is preferred. Encrypted
  private keys (passphrase) are not supported.
- Output excerpts are evidence, not a full inventory parser: assets
  carry profile/auth/command counts and the redacted excerpt rather
  than structured per-service/per-interface rows.
