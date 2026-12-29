# Virgo Coder isolated test executor

This optional service runs separately from the platform API. Repository validation supports Node.js projects with a package.json test script.

## Security model

- Run this service behind HTTPS and a network firewall. Set a long random `CODER_EXECUTOR_TOKEN`; use the same value as the platform environment variable.
- The executor denies repository access until `CODER_ALLOWED_REPOS` is configured. Use exact provider-qualified entries such as `github:org/repository,gitlab:group/project`; wildcard entries are not supported.
- Branch access is restricted to the `virgo/` prefix by default. Set `CODER_ALLOWED_BRANCH_PREFIXES` to a comma-separated list of exact prefixes only when additional naming schemes are needed.
- `CODER_EXECUTOR_MAX_JOBS` limits concurrent test, preview and image-build jobs (default 2, maximum 8). Size this for the dedicated worker's real CPU, memory and disk capacity.
- Store Git provider tokens only in the executor environment: `CODER_GITHUB_TOKEN` and optionally `CODER_GITLAB_TOKEN`. Never send them from the Worker. Child processes (git, the Docker CLI) get a scrubbed environment: git receives only the one provider credential it needs via a temporary askpass helper, never the executor token or the other provider's token.
- Docker must be available to the executor host. Repository code runs in ephemeral containers with memory, CPU, process and temporary-filesystem limits, a non-root UID, dropped Linux capabilities and no-new-privileges. Dependency installation and Docker builds run with **no network by default** (`CODER_INSTALL_NETWORK` / `CODER_BUILD_NETWORK` are explicit operator opt-ins, e.g. a registry-only network — enabling either reopens egress for repository code) and receive no provider credentials; npm lifecycle scripts are disabled during install. The test container has no network and no Docker socket. The executor binds `127.0.0.1` by default (`CODER_BIND_HOST` to change).
- The executor image itself runs as non-root UID 1000 (`USER node`, matching the sandbox containers). That limits the executor process only — it does **not** make Docker socket access safe (see the daemon guidance below).
- The executor never pulls images. Sandbox/preview containers run with `--pull=never` and builds with `--pull=false` plus a local-presence check, so the operator pre-pulls every approved image. Pre-pull `node:22-alpine` (or set `CODER_NODE_IMAGE` to a digest-pinned `name[:tag]@sha256:<64 hex>` reference and pre-pull that) and build `virgo-preview:local` before enabling jobs; a missing image fails the job instead of being fetched.
- Containers are named (`virgo-coder-<uuid>`) and force-removed (awaited) when a job times out, the caller disconnects or spawning fails, so killing the Docker CLI does not leave orphan containers running repository code. Child processes run in their own process group; timeout/abort kills the whole tree and waits for real close. Limit: a registry push the BuildKit daemon already completed before a build deadline cannot be recalled — the job still reports failure.
- Do not expose the Docker socket or this API publicly without TLS, token authentication, firewalling, and monitoring.
- This is an initial Node/npm runner, not a general-purpose CI system. Repositories without a test script are reported as unvalidated, not successful.

### Docker daemon: rootless or dedicated

Whoever can talk to a rootful Docker daemon is host-root equivalent (they can start a privileged container mounting `/`). The executor needs daemon access, so contain that blast radius:

- **Preferred: rootless Docker** on a dedicated host/VM. Run `dockerd-rootless` as an unprivileged user; its socket is `$XDG_RUNTIME_DIR/docker.sock` (typically `/run/user/<uid>/docker.sock`). Mount that socket into the executor and set `DOCKER_HOST=unix:///run/user/<uid>/docker.sock` (the path inside the executor container). A daemon compromise then lands as that unprivileged user, not host root. Run the executor container under the same daemon so UID 1000 file ownership lines up between the executor and its sandbox containers.
- **Alternative: a dedicated daemon** on a host/VM that runs nothing else. Mount `/var/run/docker.sock` and grant the non-root executor access with `--group-add "$(stat -c %g /var/run/docker.sock)"`. Treat the whole host as disposable and rebuildable; never mount a shared host's rootful socket.
- Either way: no unrelated workloads on the host, egress firewalling (git provider + any allowlisted registries only), and monitoring. Never expose the socket or this API to the public internet.

## Run

Build the image, pre-pull the sandbox image, and run on the dedicated host (rootless socket shown; for a dedicated rootful daemon swap the socket mount, drop `DOCKER_HOST`, and add the `--group-add` shown above):

```sh
docker build -t virgo-coder-executor ./coder-executor
docker pull node:22-alpine
docker run --rm -p 127.0.0.1:8788:8788 \
  -e CODER_EXECUTOR_TOKEN='replace-with-a-long-random-secret' \
  -e CODER_ALLOWED_REPOS='github:example/project' \
  -e CODER_ALLOWED_BRANCH_PREFIXES='virgo/' \
  -e CODER_EXECUTOR_MAX_JOBS='2' \
  -e CODER_GITHUB_TOKEN='github-token-with-read-only-repository-access' \
  -e DOCKER_HOST='unix:///run/user/1000/docker.sock' \
  -v /run/user/1000/docker.sock:/run/user/1000/docker.sock \
  -v /tmp:/tmp \
  virgo-coder-executor
```

The `/tmp` mount keeps workspace paths identical between the executor container and the daemon, which bind-mounts them into sandbox containers; another reason the host must be dedicated to this service.

For GitLab, also set `CODER_GITLAB_TOKEN` and optionally `CODER_GITLAB_URL`.

Configure CODER_EXECUTOR_URL and CODER_EXECUTOR_TOKEN in the platform environment. The executor allowlist must include the exact same provider and repository configured by `PROJECT_PROVIDER` and `PROJECT_NAME`. Use the private HTTPS base URL of the executor reverse proxy and the same secret on both services. See [Coder configuration](../platform/README.md#coder-project).

## Optional Docker builds

Set `CODER_DOCKER_ENABLED=1` on a dedicated executor with Docker Buildx supporting resource limits. The platform requests build-only validation with a temporary local image tag. Never expose the executor or the Docker socket to the public internet.

Build jobs fail closed until the operator configures registry policy in the executor environment — the job payload never decides which registries are trusted:

- `CODER_ALLOWED_REGISTRIES` (required for any build job): comma-separated exact registry hostnames, e.g. `docker.io,ghcr.io`. The image target registry and every external image the repository Dockerfile names must match an entry exactly. Unset means all build jobs are denied. The platform's build-only validation targets `docker.io`, so include it if you use that flow.
- Every external image in the Dockerfile — `FROM`, `COPY --from=<image>`, `RUN --mount=...,from=<image>`, and the `# syntax=` frontend — must be digest-pinned (`name[:tag]@sha256:<64 hex>`; variable references such as `FROM $BASE` are rejected) and already present on the daemon. BuildKit would otherwise pull missing base images daemon-side despite `--network none`; the executor checks presence and never pulls, so pre-pull the exact digests you approve, e.g. `docker pull node:22-alpine@sha256:<digest>`.
- Publishing is off by default. `docker login`/`push` only happen when the operator also sets `CODER_DOCKER_PUSH_ENABLED=1`; registry credentials sent with a build-only job are rejected. Before login, the target registry hostname must resolve to public addresses only — a name resolving to a private, loopback, link-local or reserved address is refused. (The daemon resolves again for the actual connection, so this is defence-in-depth behind the allowlist, not a DNS pin.)

`POST /v1/docker/status` reports `enabled`, `pushEnabled`, `allowedRegistries`, and daemon/Buildx availability.

### Optional HTML screenshot service

Build the fixed renderer from the repository root on the executor machine.

```sh
docker build -t virgo-preview:local coder-executor/preview
```

Set CODER_PREVIEW_ENABLED=1 and restart the executor. Authenticated POST /v1/preview accepts an html string up to 100,000 characters. Playwright renders static HTML at 390 × 844 and 1366 × 850. The ephemeral container runs as a non-root user, without networking, host mounts or page JavaScript. It returns JPEG images as base64. Use a separate trusted worker machine and enforce access controls at the executor boundary.


## Unit tests

Run `npm test` from this directory with Node.js 22 or newer. The tests verify provider/repository allowlisting, branch-prefix enforcement, workspace path validation and symlink rejection, the registry allowlist and private-IP rejection, digest-pinned Dockerfile enforcement, push/login gating, git environment scrubbing, named-container timeout cleanup, and the non-root image user. They do not replace integration tests against a disposable Docker host.

## Token transport, expiry, scope, health (security batch 4)

- The platform sends the bearer token only over **HTTPS or plain
  HTTP to loopback**. A non-loopback `http://` executor URL is
  refused before dispatch unless the operator sets
  `CODER_EXECUTOR_ALLOW_INSECURE_HTTP=1` on the platform, explicitly accepting cleartext
  token transport on a trusted private network (e.g. a container
  network service name). Prefer HTTPS/a loopback sidecar.
- Failed auth is rate-limited per source address (20 failures /
  60s → `429` + `Retry-After`, per executor process).
- Optional `CODER_EXECUTOR_TOKEN_EXPIRES_AT` (ISO 8601) in the executor
  environment: past expiry — or an unparseable value — fails
  closed. Rotation = set the new token (and expiry) on platform
  and executor and restart/redeploy; no dual-token overlap.
- Optional `CODER_EXECUTOR_TOKEN_SCOPE` in the executor environment: a
  comma-separated allowlist of operations this token may run
  (`validate`, `preview`, `docker-build`, `docker-status`). Unset allows every operation the executor
  otherwise permits; anything not listed is `403`.
- `GET /health` unauthenticated returns only `{"ok":true}`;
  configuration detail requires the bearer token.
- Job responses report `executor: {version, image_digest}`.
  Set `VIRGO_EXECUTOR_IMAGE_DIGEST=sha256:<64 hex>` (and optionally
  `VIRGO_EXECUTOR_VERSION`) in the executor environment from the
  deployed image so the platform record can be compared with the
  signed provenance manifest. This is self-reported, not an
  attestation — a compromised executor can lie.
