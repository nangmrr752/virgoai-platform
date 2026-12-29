import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

process.env.CODER_ALLOWED_REPOS = "github:nangmrr752/virgoai-platform,gitlab:engineering/service";
process.env.CODER_ALLOWED_BRANCH_PREFIXES = "virgo/,review/";
const { assertAllowedTarget, validBranch, applyChanges, gitEnv, dockerRun, nodeImage, run } = await import("./server.js");
const { allowedRegistries, assertRegistryAllowed, isPrivateIp, dockerfileExternalImages } = await import("./docker-policy.js");
const { buildDocker } = await import("./docker.js");

test("executor only accepts explicitly allowlisted repositories and branches", () => {
  assertAllowedTarget({
    source: "github",
    repo: "nangmrr752/virgoai-platform",
    branch: "virgo/security",
  });
  assertAllowedTarget({
    source: "gitlab",
    repo: "engineering/service",
    branch: "review/phase-one",
  });
  assert.throws(
    () => assertAllowedTarget({
      source: "github",
      repo: "nangmrr752/other-project",
      branch: "virgo/security",
    }),
    /allowlist/,
  );
  assert.throws(
    () => assertAllowedTarget({
      source: "github",
      repo: "nangmrr752/virgoai-platform",
      branch: "main",
    }),
    /Branch is outside/,
  );
  assert.equal(validBranch("../main"), false);
  assert.equal(validBranch("virgo/security"), true);
});

test("proposed changes stay inside a temporary workspace and reject symlinks", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "virgo-executor-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await applyChanges(root, [{ path: "src/app.js", content: "export default 1;\n" }]);
  assert.equal(
    await fs.readFile(path.join(root, "src/app.js"), "utf8"),
    "export default 1;\n",
  );
  await fs.symlink(os.tmpdir(), path.join(root, "linked"));
  await assert.rejects(
    applyChanges(root, [{ path: "linked/outside.txt", content: "not allowed" }]),
    /symlinks/,
  );
  await assert.rejects(
    applyChanges(root, [{ path: "../outside.txt", content: "not allowed" }]),
    /Invalid file path/,
  );
});

const DIGEST = "a".repeat(64);
const PINNED = `node:22-alpine@sha256:${DIGEST}`;

test("registry allowlist comes from executor env and fails closed", () => {
  assert.deepEqual([...allowedRegistries("docker.io, ghcr.io:443")], ["docker.io", "ghcr.io:443"]);
  assert.throws(() => allowedRegistries("localhost:5000"), /Invalid CODER_ALLOWED_REGISTRIES/);
  assert.throws(() => allowedRegistries("10.0.0.5"), /Invalid CODER_ALLOWED_REGISTRIES/);
  assert.throws(() => allowedRegistries("docker.io:70000"), /Invalid CODER_ALLOWED_REGISTRIES/);
  assert.throws(() => assertRegistryAllowed("docker.io", new Set()), /CODER_ALLOWED_REGISTRIES/);
  assert.throws(() => assertRegistryAllowed("evil.example.com", allowedRegistries("docker.io")), /allowlist/);
  assertRegistryAllowed("ghcr.io", allowedRegistries("docker.io,ghcr.io"));
});

test("private, loopback, link-local and reserved IPs are rejected", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.1", "192.168.1.1",
    "169.254.169.254", "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1",
    "::1", "::", "fe80::1", "fd00:ec2::254", "fc00::1", "ff02::1", "::ffff:127.0.0.1", "not-an-ip"])
    assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ["93.184.216.34", "140.82.112.3", "172.32.0.1", "2606:4700:4700::1111", "::ffff:93.184.216.34"])
    assert.equal(isPrivateIp(ip), false, ip);
});

test("Dockerfile external images must be digest-pinned and allowlisted", () => {
  const allow = allowedRegistries("docker.io,ghcr.io");
  assert.deepEqual(dockerfileExternalImages(`FROM ${PINNED} AS base\nFROM base\nCOPY --from=base /a /b\n`, allow), [PINNED]);
  assert.deepEqual(dockerfileExternalImages("FROM scratch\nCOPY app /app\n", allow), []);
  assert.deepEqual(
    dockerfileExternalImages(`FROM --platform=linux/amd64 ghcr.io/org/tool@sha256:${DIGEST}\nRUN --mount=type=bind,from=0,source=/x,target=/x true\n`, allow),
    [`ghcr.io/org/tool@sha256:${DIGEST}`],
  );
  assert.throws(() => dockerfileExternalImages("FROM node:22-alpine\n", allow), /digest-pinned/);
  assert.throws(() => dockerfileExternalImages("FROM node\n", allow), /digest-pinned/);
  assert.throws(() => dockerfileExternalImages("ARG BASE=node:22\nFROM $BASE\n", allow), /variable image/);
  assert.throws(() => dockerfileExternalImages(`FROM ${PINNED}\nCOPY --from=alpine:3.20 /a /b\n`, allow), /digest-pinned/);
  assert.throws(() => dockerfileExternalImages(`FROM ${PINNED}\nRUN --mount=type=bind,from=alpine:3.20,source=/a,target=/a true\n`, allow), /digest-pinned/);
  assert.throws(() => dockerfileExternalImages("# syntax=docker/dockerfile:1\nFROM scratch\n", allow), /digest-pinned/);
  assert.throws(() => dockerfileExternalImages(`FROM evil.example.com/tool@sha256:${DIGEST}\n`, allow), /allowlist/);
  assert.throws(() => dockerfileExternalImages(`FROM ${PINNED}\n`, new Set()), /CODER_ALLOWED_REGISTRIES/);
});

test("git child environment carries no executor or other-provider tokens", () => {
  process.env.CODER_EXECUTOR_TOKEN = "executor-secret";
  process.env.CODER_GITHUB_TOKEN = "github-secret";
  process.env.CODER_GITLAB_TOKEN = "gitlab-secret";
  const env = gitEnv({ username: "x-access-token", password: "github-secret" }, "/tmp/askpass.sh", "/tmp/work");
  assert.equal(env.GIT_PASSWORD, "github-secret");
  assert.equal(env.CODER_EXECUTOR_TOKEN, undefined);
  assert.equal(env.CODER_GITHUB_TOKEN, undefined);
  assert.equal(env.CODER_GITLAB_TOKEN, undefined);
  assert.ok(!Object.values(env).includes("executor-secret"));
  assert.ok(!Object.values(env).includes("gitlab-secret"));
});

test("timed-out containers are removed by name; successful ones are not", async () => {
  const calls = [];
  const timedOut = async (command, args) => { calls.push(args); return { code: 1, stdout: "", stderr: "", timedOut: args[0] === "run" }; };
  await dockerRun(["--rm", "node:22-alpine", "npm", "test"], {}, timedOut);
  const name = calls[0].find((arg) => arg.startsWith("--name=")).slice(7);
  assert.ok(calls[0].includes("--pull=never"));
  assert.deepEqual(calls[1], ["rm", "-f", name]);

  const okCalls = [];
  const ok = async (command, args) => { okCalls.push(args); return { code: 0, stdout: "", stderr: "", timedOut: false }; };
  await dockerRun(["--rm", "node:22-alpine", "npm", "test"], {}, ok);
  assert.equal(okCalls.length, 1);
});

test("sandbox node image override must be digest-pinned", () => {
  delete process.env.CODER_NODE_IMAGE;
  assert.equal(nodeImage(), "node:22-alpine");
  process.env.CODER_NODE_IMAGE = PINNED;
  assert.equal(nodeImage(), PINNED);
  process.env.CODER_NODE_IMAGE = "node:22-alpine";
  assert.throws(() => nodeImage(), /digest-pinned/);
  delete process.env.CODER_NODE_IMAGE;
});

test("executor image runs as a non-root user", async () => {
  const dockerfile = await fs.readFile(new URL("./Dockerfile", import.meta.url), "utf8");
  assert.match(dockerfile, /^USER node$/m);
  assert.doesNotMatch(dockerfile, /^USER (root|0)$/m);
});

// Stubbed buildDocker harness: records every child call, no real Docker/git.
function stubBuild({ dockerfile = `FROM ${PINNED}\n`, inspectCode = 0 } = {}) {
  const calls = [];
  const run = async (command, args, options = {}) => {
    calls.push({ command, args, options });
    if (command === "git") return { code: 0, stdout: "b".repeat(40), stderr: "", timedOut: false };
    if (args.includes("inspect")) return { code: inspectCode, stdout: "", stderr: "", timedOut: false };
    if (args.includes("buildx")) {
      const metadata = args[args.indexOf("--metadata-file") + 1];
      await fs.writeFile(metadata, JSON.stringify({ "containerimage.digest": `sha256:${DIGEST}`, "containerimage.config.digest": `sha256:${DIGEST}` }));
      return { code: 0, stdout: "built executor-secret", stderr: "", timedOut: false };
    }
    return { code: 0, stdout: "", stderr: "", timedOut: false };
  };
  const checkout = async (root) => {
    const project = path.join(root, "repo");
    await fs.mkdir(project, { recursive: true });
    await fs.writeFile(path.join(project, "Dockerfile"), dockerfile);
    return project;
  };
  return { calls, run, checkout, applyChanges: async () => {} };
}
const buildBody = (overrides = {}) => ({
  repo: "nangmrr752/virgoai-platform", source: "github", branch: "virgo/security",
  changes: [{ path: "Dockerfile", content: `FROM ${PINNED}\n` }],
  registry: { registry: "docker.io", repository: "virgo/preview" },
  options: { tag: "test-1", push: false },
  ...overrides,
});
const buildOpts = (stub, overrides = {}) => ({
  run: stub.run, checkout: stub.checkout, applyChanges: stub.applyChanges,
  enabled: true, pushEnabled: false, registries: allowedRegistries("docker.io,ghcr.io"),
  ...overrides,
});

test("build-only job never logs in, never pulls, and scrubs child env", async () => {
  process.env.CODER_EXECUTOR_TOKEN = "executor-secret";
  const stub = stubBuild();
  const result = await buildDocker(buildBody(), buildOpts(stub));
  assert.equal(result.ok, true);
  assert.equal(result.pushed, false);
  assert.ok(!result.stdout.includes("executor-secret"));
  assert.ok(!stub.calls.some(({ args }) => args.includes("login")));
  const build = stub.calls.find(({ args }) => args.includes("buildx"));
  assert.ok(build.args.includes("--pull=false"));
  assert.ok(build.args.includes("--load"));
  const inspect = stub.calls.find(({ args }) => args.includes("inspect"));
  assert.ok(inspect.args.includes(PINNED));
  for (const { options } of stub.calls)
    assert.ok(!Object.values(options.env || {}).includes("executor-secret"));
});

test("unpinned or missing base images stop the build before buildx", async () => {
  const unpinned = stubBuild({ dockerfile: "FROM node:22-alpine\n" });
  const rejected = await buildDocker(buildBody(), buildOpts(unpinned));
  assert.equal(rejected.ok, false);
  assert.match(rejected.stderr, /digest-pinned/);
  assert.ok(!unpinned.calls.some(({ args }) => args.includes("buildx")));

  const missing = stubBuild({ inspectCode: 1 });
  const absent = await buildDocker(buildBody(), buildOpts(missing));
  assert.equal(absent.ok, false);
  assert.match(absent.stderr, /not present on the executor daemon/);
  assert.ok(!missing.calls.some(({ args }) => args.includes("buildx")));
});

test("registry target must be allowlisted; push/login are gated off by default", async () => {
  const stub = stubBuild();
  await assert.rejects(
    buildDocker(buildBody(), buildOpts(stub, { registries: new Set() })),
    /CODER_ALLOWED_REGISTRIES/,
  );
  await assert.rejects(
    buildDocker(buildBody({ registry: { registry: "evil.example.com", repository: "x/y" } }), buildOpts(stub)),
    /allowlist/,
  );
  await assert.rejects(
    buildDocker(buildBody({
      registry: { registry: "docker.io", repository: "virgo/preview", username: "u", password: "registry-password" },
      options: { tag: "test-1", push: true },
    }), buildOpts(stub)),
    /CODER_DOCKER_PUSH_ENABLED/,
  );
  await assert.rejects(
    buildDocker(buildBody({
      registry: { registry: "docker.io", repository: "virgo/preview", username: "u", password: "registry-password" },
    }), buildOpts(stub, { pushEnabled: true })),
    /only accepted for a publishing job/,
  );
  assert.equal(stub.calls.length, 0);
});

test("publishing requires a publicly resolving registry, then logs in and pushes", async () => {
  const body = buildBody({
    registry: { registry: "ghcr.io", repository: "virgo/preview", username: "u", password: "registry-password" },
    options: { tag: "test-1", push: true },
  });
  const privateStub = stubBuild();
  const refused = await buildDocker(body, buildOpts(privateStub, {
    pushEnabled: true,
    resolveHost: async () => [{ address: "169.254.169.254" }],
  }));
  assert.equal(refused.ok, false);
  assert.match(refused.stderr, /private or reserved/);
  assert.ok(!privateStub.calls.some(({ args }) => args.includes("login")));

  const publicStub = stubBuild();
  const pushed = await buildDocker(body, buildOpts(publicStub, {
    pushEnabled: true,
    resolveHost: async () => [{ address: "140.82.112.3" }],
  }));
  assert.equal(pushed.ok, true);
  assert.equal(pushed.pushed, true);
  assert.ok(publicStub.calls.some(({ args }) => args.includes("login")));
  const build = publicStub.calls.find(({ args }) => args.includes("buildx"));
  assert.ok(build.args.includes("--push"));
  assert.ok(build.args.includes("--pull=false"));
});

test("timeout kills the whole process group and waits for close", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "virgo-coder-kill-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const marker = path.join(dir, "grandchild-ran");
  const result = await run("sh",
    ["-c", `sleep 0.3; touch ${marker} & wait`], { timeoutMs: 50 });
  assert.equal(result.timedOut, true);
  await new Promise((r) => setTimeout(r, 600));
  await assert.rejects(fs.access(marker), /ENOENT/);
});

test("dockerRun removes the named container even when spawn throws",
  async () => {
    const calls = [];
    const failing = async (command, args) => {
      calls.push(args);
      if (args[0] === "run") throw Error("spawn failed");
      return { code: 0, stdout: "", stderr: "", timedOut: false };
    };
    await assert.rejects(dockerRun(["--rm", "img"], {}, failing),
      /spawn failed/);
    const name = calls[0].find((a) => a.startsWith("--name=")).slice(7);
    assert.deepEqual(calls[1], ["rm", "-f", name]);
  });

// --- security batch 4: token expiry/scope/rate limit, bounded
// admission, minimal unauthenticated health, provenance ---
import { createExecutorGuard, createAdmission,
  executorProvenance } from "./guard.js";
const fakeReq = (auth, addr = "203.0.113.9") => ({
  headers: auth ? { authorization: auth } : {},
  socket: { remoteAddress: addr } });
test("guard: expiry, scope, rate limit, provenance", () => {
  let clock = 1_000_000;
  const expiry = new Date(clock + 60000).toISOString();
  const g = createExecutorGuard({ getToken: () => "sekret",
    getScope: () => "alpha,beta:one",
    getExpiresAt: () => expiry,
    env: {}, defaultVersion: "x-1.0", now: () => clock,
    maxFailures: 3, windowMs: 60000 });
  assert.equal(g.authenticate(fakeReq("Bearer sekret")), null);
  assert.equal(g.authenticate(fakeReq("sekret")).status, 401,
    "raw token without Bearer scheme is refused");
  assert.equal(g.authorizeScope("alpha"), null);
  assert.equal(g.authorizeScope("beta:one"), null);
  assert.equal(g.authorizeScope("gamma").status, 403);
  clock += 61000; // past expiry
  assert.match(g.authenticate(fakeReq("Bearer sekret")).error, /expired/);
  const badExpiry = createExecutorGuard({ getToken: () => "sekret",
    getExpiresAt: () => "not-a-date", env: {} });
  assert.equal(badExpiry.authenticate(fakeReq("Bearer sekret")).status,
    503, "unparseable expiry fails closed");
  const unscoped = createExecutorGuard({ getToken: () => "sekret",
    env: {} });
  assert.equal(unscoped.authorizeScope("anything"), null);
  // Rate limit: 3 failures then 429 even with the right token,
  // per-address; window expiry restores access.
  let t2 = 5_000_000;
  const rl = createExecutorGuard({ getToken: () => "sekret", env: {},
    now: () => t2, maxFailures: 3, windowMs: 60000 });
  for (let i = 0; i < 3; i++)
    assert.equal(rl.authenticate(fakeReq("Bearer wrong")).status, 401);
  const limited = rl.authenticate(fakeReq("Bearer sekret"));
  assert.equal(limited.status, 429);
  assert.ok(limited.retryAfter >= 1);
  assert.equal(rl.authenticate(fakeReq("Bearer sekret", "198.51.100.2")),
    null, "other addresses are not locked out");
  t2 += 61000;
  assert.equal(rl.authenticate(fakeReq("Bearer sekret")), null);
  // Optional-auth probes never count toward the limit.
  for (let i = 0; i < 5; i++)
    rl.authenticate(fakeReq("Bearer wrong"), { countFailure: false });
  assert.equal(rl.authenticate(fakeReq("Bearer sekret")), null);
  assert.deepEqual(executorProvenance(
    { VIRGO_EXECUTOR_IMAGE_DIGEST: "sha256:" + "b".repeat(64) }, "x-1.0"),
    { version: "x-1.0", image_digest: "sha256:" + "b".repeat(64) });
  assert.deepEqual(executorProvenance(
    { VIRGO_EXECUTOR_VERSION: "bad;version",
      VIRGO_EXECUTOR_IMAGE_DIGEST: "latest" }, "x-1.0"),
    { version: "x-1.0", image_digest: null });
  const adm = createAdmission(2);
  assert.equal(adm.tryAcquire(), true);
  assert.equal(adm.tryAcquire(), true);
  assert.equal(adm.tryAcquire(), false, "bounded: excess refused");
  adm.release();
  assert.equal(adm.tryAcquire(), true);
});
test("health minimal, route scope and expiry enforced", async () => {
  const { server } = await import("./server.js");
  process.env.CODER_EXECUTOR_TOKEN = "coder-health-token";
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const auth = { authorization: "Bearer coder-health-token",
    "content-type": "application/json" };
  try {
    assert.deepEqual(await (await fetch(baseUrl + "/health")).json(),
      { ok: true });
    const detail = await (await fetch(baseUrl + "/health",
      { headers: auth })).json();
    assert.equal(detail.executor.version, "coder-executor-0.1.0");
    const unauth = await fetch(baseUrl + "/v1/validate",
      { method: "POST", headers: { "content-type": "application/json" },
        body: "{}" });
    assert.equal(unauth.status, 401);
    process.env.CODER_EXECUTOR_TOKEN_SCOPE = "validate";
    const scoped = await fetch(baseUrl + "/v1/docker/status",
      { method: "POST", headers: auth, body: "{}" });
    assert.equal(scoped.status, 403);
    delete process.env.CODER_EXECUTOR_TOKEN_SCOPE;
    process.env.CODER_EXECUTOR_TOKEN_EXPIRES_AT =
      new Date(Date.now() - 1000).toISOString();
    const expired = await fetch(baseUrl + "/v1/validate",
      { method: "POST", headers: auth, body: "{}" });
    assert.equal(expired.status, 401);
    delete process.env.CODER_EXECUTOR_TOKEN_EXPIRES_AT;
    const big = await fetch(baseUrl + "/v1/validate", { method: "POST",
      headers: auth, body: "x".repeat(1_000_001) });
    assert.equal(big.status, 413);
  } finally {
    await new Promise((r) => server.close(r));
    delete process.env.CODER_EXECUTOR_TOKEN;
    delete process.env.CODER_EXECUTOR_TOKEN_SCOPE;
    delete process.env.CODER_EXECUTOR_TOKEN_EXPIRES_AT;
  }
});
