import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { lookup } from "node:dns/promises";
import { registryTarget, dockerOptions, allowedRegistries, assertRegistryAllowed, isPrivateIp, dockerfileExternalImages } from "./docker-policy.js";

const DIGEST = /^sha256:[a-f0-9]{64}$/;
async function inside(project, relative, directory) {
  let current = project;
  if (relative !== ".") for (const part of relative.split("/")) {
    current = path.join(current, part);
    if ((await fs.lstat(current)).isSymbolicLink()) throw new Error("Docker paths cannot follow symlinks.");
  }
  const stat = await fs.stat(current);
  if (directory ? !stat.isDirectory() : !stat.isFile()) throw new Error(directory ? "Build context is not a directory." : "Dockerfile is not a regular file.");
  return current;
}
// Refuse to send registry credentials to a hostname that resolves inside the
// operator's network. Checked immediately before login; the daemon resolves
// again, so this is defence-in-depth behind the CODER_ALLOWED_REGISTRIES
// allowlist, not a DNS pin.
export async function assertRegistryPublic(registry, resolveHost = (host) => lookup(host, { all: true, verbatim: true })) {
  const host = String(registry).replace(/:\d+$/, "");
  let addresses;
  try { addresses = await resolveHost(host); }
  catch { throw new Error(`Registry "${host}" did not resolve; refusing to log in or push.`); }
  if (!Array.isArray(addresses) || addresses.length === 0 || addresses.some((entry) => isPrivateIp(entry?.address ?? entry)))
    throw new Error(`Registry "${host}" resolves to a private or reserved address; refusing to log in or push.`);
}
export async function buildDocker(body, { run, checkout, applyChanges, signal,
  enabled = process.env.CODER_DOCKER_ENABLED === "1",
  pushEnabled = process.env.CODER_DOCKER_PUSH_ENABLED === "1",
  registries = allowedRegistries(),
  resolveHost } = {}) {
  if (!enabled) throw new Error("Docker builds are disabled on the executor. Set CODER_DOCKER_ENABLED=1 on a dedicated build host.");
  const target = registryTarget(body.registry);
  const options = dockerOptions(body.options);
  // The target registry is operator policy, not job input (finding 7).
  assertRegistryAllowed(target.registry, registries);
  // Login/push are off unless the operator explicitly enables publishing;
  // credentials are never accepted for a build-only job.
  const hasCredentials = Boolean(body.registry.username || body.registry.password);
  if (options.push && !pushEnabled)
    throw new Error("Image publishing is disabled on the executor. Set CODER_DOCKER_PUSH_ENABLED=1 (with CODER_ALLOWED_REGISTRIES) on a dedicated build host to allow docker login/push.");
  if (hasCredentials && !options.push)
    throw new Error("Registry credentials are only accepted for a publishing job; build-only jobs must not send them.");
  if (options.push && (!body.registry.username || !body.registry.password)) throw new Error("Registry credentials are required for image publishing.");
  if (!Array.isArray(body.changes) || body.changes.length > 30) throw new Error("Provide up to 30 proposed files.");
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "virgo-docker-"));
  const config = path.join(root, "docker-config");
  const localTag = `virgo-coder-build-${crypto.randomUUID()}:temporary`;
  const started = Date.now();
  const secrets = [body.registry.password, process.env.CODER_EXECUTOR_TOKEN, process.env.CODER_GITHUB_TOKEN, process.env.CODER_GITLAB_TOKEN].filter(Boolean);
  if (body.registry.password) secrets.push(Buffer.from(`${body.registry.username}:${body.registry.password}`).toString("base64"));
  const clean = (value) => secrets.reduce((s,key) => s.split(key).join("[redacted]"), String(value || "")).slice(-12000);
  let stdout = "", stderr = "", image = "", loaded = false;
  // Minimal environment for every child process: no executor/provider tokens.
  const dockerEnv = { PATH: process.env.PATH || "/usr/local/bin:/usr/bin:/bin", HOME: root, DOCKER_CONFIG: config, ...(process.env.DOCKER_HOST ? { DOCKER_HOST: process.env.DOCKER_HOST } : {}), ...(process.env.DOCKER_CONTEXT ? { DOCKER_CONTEXT: process.env.DOCKER_CONTEXT } : {}), ...(process.env.DOCKER_CERT_PATH ? { DOCKER_CERT_PATH: process.env.DOCKER_CERT_PATH } : {}), ...(process.env.DOCKER_TLS_VERIFY ? { DOCKER_TLS_VERIFY: process.env.DOCKER_TLS_VERIFY } : {}) };
  try {
    const project = await checkout(root, body, { signal });
    const revision = await run("git", ["rev-parse", "HEAD"], { cwd: project, env: { PATH: dockerEnv.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" }, signal });
    if (revision.code !== 0 || !/^[a-f0-9]{40,64}$/.test(revision.stdout.trim())) throw new Error("Could not identify the cloned repository revision.");
    await applyChanges(project, body.changes);
    await fs.rm(path.join(project, ".git"), { recursive: true, force: true });
    const context = await inside(project, options.context, true);
    const dockerfile = await inside(project, options.dockerfile, false);
    // Every external image must be digest-pinned, from an allowlisted
    // registry, and already present on the daemon: BuildKit would otherwise
    // pull it daemon-side despite --network none. The executor never pulls,
    // so the operator pre-pulls the exact digests they approve.
    await fs.mkdir(config, { mode: 0o700 });
    const baseImages = dockerfileExternalImages(await fs.readFile(dockerfile, "utf8"), registries);
    for (const base of baseImages) {
      const present = await run("docker", ["--config", config, "image", "inspect", base], { cwd: root, env: dockerEnv, signal });
      if (present.code !== 0)
        throw new Error(`Base image ${base} is not present on the executor daemon. Pre-pull the approved digest on the build host; the executor never pulls images.`);
    }
    const tag = options.tag || `build-${revision.stdout.trim().slice(0,12)}-${crypto.randomUUID().slice(0,8)}`;
    image = `${target.registry}/${target.repository}:${tag}`;
    if (options.push) {
      await assertRegistryPublic(target.registry, resolveHost);
      const login = await run("docker", ["--config", config, "login", target.registry, "--username", body.registry.username, "--password-stdin"], { cwd: root, env: dockerEnv, input: body.registry.password + "\n", signal });
      if (login.code !== 0) return { ok: false, pushed: false, exitCode: login.code, image, stdout: clean(login.stdout), stderr: clean(login.stderr), durationMs: Date.now()-started };
    }
    const metadata = path.join(root, "metadata.json");
    // buildx has no --pull=never (that is `docker run`); --pull=false stops
    // re-pulling newer tags and the presence check above stops first pulls.
    const args = ["--config", config, "buildx", "build", "--progress=plain", "--pull=false",
      "--network", process.env.CODER_BUILD_NETWORK || "none", "--no-cache", "--resource", "memory=2g", "--resource", "cpu-quota=200000", "--resource", "cpu-period=100000", "--file", dockerfile, "--platform", options.platform, "--metadata-file", metadata, "--tag", options.push ? image : localTag, "--label", `org.opencontainers.image.revision=${revision.stdout.trim()}`];
    if (options.stage) args.push("--target", options.stage);
    for (const [key,value] of Object.entries(options.buildArgs)) args.push("--build-arg", `${key}=${value}`);
    args.push(options.push ? "--push" : "--load", context);
    loaded = !options.push;
    // On timeout/abort run() kills the buildx CLI process group and
    // waits for its real close; the BuildKit session disconnect
    // cancels the daemon-side solve, and the finally below removes
    // any locally loaded tag. A push that the daemon had already
    // completed before the deadline cannot be recalled (documented
    // limit; the job still reports failure, never success).
    const result = await run("docker", args, { cwd: root, env: dockerEnv, signal, timeoutMs: 300000 });
    stdout = clean(result.stdout); stderr = clean(result.stderr);
    if (result.code !== 0 || result.timedOut || signal?.aborted) return { ok: false, pushed: false, exitCode: result.code || 1, image, stdout, stderr: stderr || "Build stopped or timed out.", durationMs: Date.now()-started };
    const meta = JSON.parse(await fs.readFile(metadata, "utf8"));
    const digest = meta["containerimage.digest"] || (!options.push && meta["containerimage.config.digest"]);
    if (!DIGEST.test(digest || "")) throw new Error("Build completed without a verifiable image digest. Publication is unconfirmed.");
    return { ok: true, pushed: options.push, exitCode: 0, image, digest, revision: revision.stdout.trim(), proposedFiles: body.changes.length, stdout, stderr, durationMs: Date.now()-started };
  } catch (err) {
    return { ok: false, pushed: false, exitCode: 1, image, stdout, stderr: clean(err.message), durationMs: Date.now()-started };
  } finally {
    if (loaded) await run("docker", ["--config", config, "image", "rm", localTag], { env: dockerEnv }).catch(() => {});
    await fs.rm(root, { recursive: true, force: true });
  }
}
