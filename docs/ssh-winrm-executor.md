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
   `SSH_WINRM_EXECUTOR_TOKEN`, the **required**
   `SSH_WINRM_CREDENTIAL_BINDINGS` policy (below), and one
   environment variable per credential you will reference, e.g.
   `SSH_APP_SERVER_KEY` or `WINRM_APP_PASSWORD`.
   `SSH_WINRM_ALLOWED_HOSTS` is an optional extra allowlist
   intersected with the bindings.
2. Set `SSH_WINRM_EXECUTOR_URL` and `SSH_WINRM_EXECUTOR_TOKEN` on
   the platform. Use loopback, a private service network, or HTTPS.
3. Bind each credential in the executor environment:
   `SSH_WINRM_CREDENTIAL_BINDINGS=SSH_APP_SERVER_KEY=ssh@app.example.com:22;fingerprint=SHA256:...,WINRM_APP_PASSWORD=winrm@win.example.com:5986;private;auth=ntlm`
   (multiple targets per ref separated by `|`; SSH fingerprint from
   `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` on the host).
4. Create the connector with username, fixed profile and
   `credential_ref` naming the executor env var. The connector's
   host/port/fingerprint/auth must match the binding, and
   private-network / self-signed opt-ins must be set on **both**
   the connector and the binding (`;private` / `;self-signed`).
   Metadata/link-local addresses are always refused; the executor
   resolves the bound host itself, validates every address, and
   pins the connection to a checked IP, so DNS cannot rebind
   between check and connect.

## Safety model

- **Executor-owned connection policy:** every `credential_ref` must
  be bound in `SSH_WINRM_CREDENTIAL_BINDINGS` to an exact
  protocol/host/port; unbound jobs refuse. Job fields cannot widen
  the binding: a differing job port, host-key fingerprint or
  `winrm_auth` refuses, `allow_private` / `allow_self_signed`
  intersect with the binding flags, and `resolved_ip` is dropped
  (the executor resolves, validates and pins the IP itself, for SSH
  and WinRM alike). `SSH_`/`WINRM_` credential namespaces are not
  cross-usable.
- **SSH host-key pinning:** the fingerprint is pinned in the
  binding. The executor keyscans the pinned IP, compares the SHA256
  fingerprint, writes a temporary `known_hosts`, and runs OpenSSH
  shell-free with `-F none` (no user/system ssh_config, so no
  ProxyCommand/ProxyJump redirection) and
  `StrictHostKeyChecking=yes`. Unpinned SSH and mismatches refuse.
- **Credential env refs only:** SSH accepts a private-key PEM, an
  absolute mounted identity-file path, or a password (askpass
  helper) from the named executor env var. WinRM reads its password
  from the named env var. Credential values in connector forms or
  executor jobs are refused.
- **WinRM HTTPS port 5986 only:** HTTP 5985 and every other port
  are refused, in the binding and in the job. `ntlm` (the default)
  is NTLMv2 over TLS (no message sealing or channel binding; TLS
  provides transport security). **Basic is deprecated and disabled
  by default** — it sends the password to the first HTTPS service
  that answers — and runs only with `;auth=basic` on the binding
  plus `SSH_WINRM_ALLOW_BASIC=1` in the executor environment.
  Self-signed TLS needs `;self-signed` on the binding and the
  connector opt-in, or pin an internal CA with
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
  (argv incl. `-F none`, pinning, env-ref key/password, redaction,
  executor-side DNS private checks), binding-policy unit tests
  (mandatory bindings, no job-field widening, Basic opt-in), and a
  local HTTPS WS-Man stub on port 5986 for WinRM NTLMv2 + opted-in
  Basic SOAP create/command/receive/delete. No live customer SSH
  host or Windows server was contacted in testing; `sshd` was
  unavailable in the build sandbox, so a real SSH login is not
  claimed. The WinRM stub test skips if 127.0.0.1:5986 is taken.
- **Migration (executor 0.2.0):** bindings are now mandatory and
  changed format (`REF=protocol@host:port;flags`, SSH fingerprint
  pinned there). Deployments without bindings, WinRM on non-5986
  ports, or Basic without `SSH_WINRM_ALLOW_BASIC=1` are refused
  until the executor environment is updated.
- NTLM here is NTLMv2 authentication over TLS without SPNEGO/Kerberos
  or message encryption/sealing. Domains that require Kerberos,
  CredSSP, or WinRM message encryption need a different transport.
- SSH password auth depends on the target accepting
  password/keyboard-interactive; key auth is preferred. Encrypted
  private keys (passphrase) are not supported.
- Output excerpts are evidence, not a full inventory parser: assets
  carry profile/auth/command counts and the redacted excerpt rather
  than structured per-service/per-interface rows.
