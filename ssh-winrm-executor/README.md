# Virgo SSH/WinRM executor

Isolated sidecar that executes **fixed read-only profiles** for
Connector Hub SSH and Windows WinRM connectors. The platform host
never opens SSH/WinRM itself and never sends command strings or
credential values: it sends a profile ID plus a `credential_ref`
naming an environment variable in this executor.

Profiles: Linux inventory/services/security/network, Docker host,
network/Cisco/Arista/MikroTik/pfSense show-read, and Windows
inventory/security/network. Arbitrary shell, argv, scripts and
PowerShell are refused.

## Run

```bash
docker build -t virgo-ssh-winrm-executor ssh-winrm-executor
docker run -d --restart unless-stopped --read-only --cap-drop=ALL \
  --security-opt=no-new-privileges --memory=256m \
  -p 127.0.0.1:8793:8793 \
  -e SSH_WINRM_EXECUTOR_ENABLED=1 \
  -e SSH_WINRM_EXECUTOR_TOKEN=<long-random-token> \
  -e SSH_WINRM_ALLOWED_HOSTS=app.example.com,win.example.com \
  -e SSH_APP_SERVER_KEY='-----BEGIN OPENSSH PRIVATE KEY-----...' \
  -e WINRM_APP_PASSWORD='...' \
  virgo-ssh-winrm-executor
```

Then set on the platform:

```bash
SSH_WINRM_EXECUTOR_URL=http://127.0.0.1:8793
SSH_WINRM_EXECUTOR_TOKEN=<same-long-random-token>
```

Use HTTPS or a private service network if the executor is not on
loopback; the bearer token is the platform-to-executor credential.

## Safety contract

- SSH requires an operator-supplied `SHA256:` host-key fingerprint.
  The executor keyscans, compares the fingerprint, writes a pinned
  `known_hosts`, and runs OpenSSH with `StrictHostKeyChecking=yes`.
  Unpinned SSH and fingerprint mismatches are refused.
- SSH credentials come only from the env var named by
  `credential_ref`: a private-key PEM, an absolute path to a mounted
  identity file, or a password supplied through an askpass helper.
- WinRM is HTTPS only (5986 by default; HTTP 5985 refused). Auth is
  explicitly `ntlm` (NTLMv2 over TLS) or `basic`, chosen per
  connector. The password comes only from the env var named by
  `credential_ref`. Self-signed TLS needs the connector's explicit
  opt-in; `SSH_WINRM_CA_FILE` can pin an internal CA.
- Private targets need the connector's explicit LAN opt-in;
  metadata/link-local addresses (including IPv4-mapped IPv6 forms)
  are always refused. `SSH_WINRM_ALLOWED_HOSTS` is **required**:
  jobs for hosts not listed are refused. Only an isolated lab may
  set `SSH_WINRM_ALLOW_ANY_HOST=1` instead. Credential refs must
  start with `SSH_`/`WINRM_`; optional
  `SSH_WINRM_CREDENTIAL_BINDINGS=REF=host1|host2` binds a ref to
  specific hosts.
- Per-profile timeout (5–120s), output cap (1–64 KiB), concurrency
  cap (`SSH_WINRM_MAX_CONCURRENT`, default 2) and secret/email
  redaction apply to every result. Results carry `proof: live-read`.
- Without this executor configured, Connector Hub SSH/WinRM syncs
  remain honestly labelled `stub` and execute nothing.

See `../docs/ssh-winrm-executor.md`.
