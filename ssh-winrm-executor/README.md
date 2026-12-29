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

Connection policy lives in this executor's environment, not in the
job. `SSH_WINRM_CREDENTIAL_BINDINGS` is **required** and binds each
credential ref to the exact protocol, host and port it may be used
for (multiple targets per ref separated by `|`):

```
REF=protocol@host:port[;private][;self-signed][;fingerprint=SHA256:...][;auth=ntlm|basic]
```

```bash
docker build -t virgo-ssh-winrm-executor ssh-winrm-executor
docker run -d --restart unless-stopped --read-only --cap-drop=ALL \
  --security-opt=no-new-privileges --memory=256m \
  -p 127.0.0.1:8793:8793 \
  -e SSH_WINRM_EXECUTOR_ENABLED=1 \
  -e SSH_WINRM_EXECUTOR_TOKEN=<long-random-token> \
  -e SSH_WINRM_CREDENTIAL_BINDINGS='SSH_APP_SERVER_KEY=ssh@app.example.com:22;fingerprint=SHA256:<host-key-fingerprint>,WINRM_APP_PASSWORD=winrm@win.example.com:5986;private;auth=ntlm' \
  -e SSH_APP_SERVER_KEY='-----BEGIN OPENSSH PRIVATE KEY-----...' \
  -e WINRM_APP_PASSWORD='...' \
  virgo-ssh-winrm-executor
```

Then set on the platform:

```bash
SSH_WINRM_EXECUTOR_URL=http://127.0.0.1:8793
SSH_WINRM_EXECUTOR_TOKEN=<same-long-random-token>
```

The platform refuses a non-loopback plain-`http://` executor URL
(the bearer token would travel in cleartext) unless
`SSH_WINRM_EXECUTOR_ALLOW_INSECURE_HTTP=1` is set on the platform
as an explicit opt-in for a trusted private network. Prefer HTTPS
or the loopback sidecar above.

## Safety contract

- **Executor-owned policy:** without a binding for the exact
  `credential_ref` + protocol + host + port, every job is refused.
  Job fields can only narrow the binding, never widen it: a job
  `port`, `host_key_fingerprint` or `winrm_auth` that differs from
  the binding is refused, `allow_private` / `allow_self_signed` are
  intersected with the binding's `;private` / `;self-signed` flags
  (both sides must opt in), and `resolved_ip` is dropped — the
  executor resolves the bound host itself, validates every address
  against the private/link-local policy, and pins the connection to
  a checked address. `SSH_WINRM_ALLOWED_HOSTS` remains an optional
  extra allowlist intersected with the bindings;
  `SSH_WINRM_ALLOW_ANY_HOST` no longer bypasses anything.
  Credential namespaces are not cross-usable: `SSH_` refs only for
  SSH, `WINRM_` refs only for WinRM.
- **SSH host-key pinning:** the fingerprint is pinned in the binding
  (`;fingerprint=SHA256:...`, required for SSH). The executor
  keyscans the pinned IP, compares the fingerprint, writes a pinned
  `known_hosts`, and runs OpenSSH shell-free with `-F none` (no
  `~/.ssh/config` or system config, so no ProxyCommand/ProxyJump
  redirection) and `StrictHostKeyChecking=yes`. Unpinned SSH and
  fingerprint mismatches are refused.
- **SSH credentials** come only from the env var named by
  `credential_ref`: a private-key PEM, an absolute path to a mounted
  identity file, or a password supplied through an askpass helper.
- **WinRM is HTTPS port 5986 only** — in the binding and in the job;
  HTTP 5985 and every other port are refused. Auth defaults to
  `ntlm` (NTLMv2 over TLS). **Basic is deprecated and disabled by
  default** because it sends the password to the first HTTPS service
  that answers; it runs only when the binding says `;auth=basic`
  **and** `SSH_WINRM_ALLOW_BASIC=1` is set in the executor
  environment — a job asking for Basic is never enough.
  The password comes only from the env var named by
  `credential_ref`. Self-signed TLS needs `;self-signed` on the
  binding and the connector opt-in, or pin an internal CA with
  `SSH_WINRM_CA_FILE`.
- **Private targets** need `;private` on the binding and the
  connector's LAN opt-in; metadata/link-local addresses (including
  IPv4-mapped IPv6, NAT64, 6to4 and Teredo forms) are always
  refused, for IP-literal hosts and for every DNS answer alike.
- Per-profile timeout (5–120s), output cap (1–64 KiB), concurrency
  cap (`SSH_WINRM_MAX_CONCURRENT`, default 2) and secret/email
  redaction apply to every result. Results carry `proof: live-read`.
- Without this executor configured, Connector Hub SSH/WinRM syncs
  remain honestly labelled `stub` and execute nothing.

> **Migration (0.2.0):** bindings changed from optional
> `REF=host1|host2` to mandatory `REF=protocol@host:port;flags`.
> Existing deployments must add bindings (with the SSH fingerprint)
> before upgrading, or all jobs will be refused. WinRM connectors on
> non-5986 ports and Basic-auth connectors without
> `SSH_WINRM_ALLOW_BASIC=1` will also be refused.

See `../docs/ssh-winrm-executor.md`.

## Token transport, expiry, scope, health (security batch 4)

- The platform sends the bearer token only over **HTTPS or plain
  HTTP to loopback**. A non-loopback `http://` executor URL is
  refused before dispatch unless the operator sets
  `SSH_WINRM_EXECUTOR_ALLOW_INSECURE_HTTP=1` on the platform, explicitly accepting cleartext
  token transport on a trusted private network (e.g. a container
  network service name). Prefer HTTPS/a loopback sidecar.
- Failed auth is rate-limited per source address (20 failures /
  60s → `429` + `Retry-After`, per executor process).
- Optional `SSH_WINRM_EXECUTOR_TOKEN_EXPIRES_AT` (ISO 8601) in the executor
  environment: past expiry — or an unparseable value — fails
  closed. Rotation = set the new token (and expiry) on platform
  and executor and restart/redeploy; no dual-token overlap.
- Optional `SSH_WINRM_EXECUTOR_TOKEN_SCOPE` in the executor environment: a
  comma-separated allowlist of operations this token may run
  (`protocol:profile`, e.g. `ssh:linux-inventory,winrm:windows-inventory`). Unset allows every operation the executor
  otherwise permits; anything not listed is `403`.
- `GET /health` unauthenticated returns only `{"ok":true}`;
  configuration detail requires the bearer token.
- Job responses report `executor: {version, image_digest}`.
  Set `VIRGO_EXECUTOR_IMAGE_DIGEST=sha256:<64 hex>` (and optionally
  `VIRGO_EXECUTOR_VERSION`) in the executor environment from the
  deployed image so the platform record can be compared with the
  signed provenance manifest. This is self-reported, not an
  attestation — a compromised executor can lie.
