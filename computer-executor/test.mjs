import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { assertJob, simulate, signJob, verifyApproval } from "./server.js";
import { runBrowserJob, closeBrowser, findChromium, urlAllowed,
  resolvePinnedHosts, sessionKey, isPrivateIp } from "./browser.js";
import { runDesktopJob, closeDesktop, desktopAvailable } from "./desktop.js";
import { runTerminalJob } from "./terminal.js";
process.env.COMPUTER_ALLOW_JOB_EGRESS = "1"; // isolated fixture lab
const base = { team: "team-a", tool: "browser.navigate",
  args: { url: "https://lab.example.com/" },
  exact_hash: "a".repeat(64), observation_hash: "b".repeat(64),
  target: { id: 11, team: "team-a", name: "lab-vm-01",
    endpoint_host: "lab.example.com",
    egress_allowlist: ["lab.example.com"] },
  timeout_seconds: 30, max_output_bytes: 16384 };
test("stub executor simulates fixed catalog only", () => {
  const r = simulate(base);
  assert.equal(r.executed, true);
  assert.equal(r.stub, true);
  assert.equal(r.proof, "simulated");
  assert.equal(r.exact_hash, base.exact_hash);
  assert.throws(() => assertJob({ ...base, tool: "shell.run" }), /fixed catalog/);
  assert.throws(() => assertJob({ ...base,
    args: { url: "https://evil.example.com/" } }), /egress/);
  assert.throws(() => assertJob({ ...base, tool: "terminal.run_profile",
    args: { profile: "rm_rf" } }), /allowlisted/);
  assert.throws(() => assertJob({ ...base, tool: "terminal.run_profile",
    args: { profile: "disk_usage", command: "id" } }), /shell/);
  assert.throws(() => assertJob({ ...base, timeout_seconds: 999 }), /timeout/);
  assert.throws(() => assertJob({ ...base, tool: "browser.click", args: {} }),
    /selector/);
  assert.equal(urlAllowed("http://127.0.0.1:8080/", ["127.0.0.1"]),
    process.env.COMPUTER_ALLOW_LOOPBACK_HTTP === "1");
  assert.equal(urlAllowed("https://user:pass@lab.example.com/",
    ["lab.example.com"]), false);
});

test("real Chromium navigate/click/type/screenshot on local fixture",
  async (t) => {
    if (!findChromium()) return t.skip("no Chromium binary available");
    process.env.COMPUTER_ALLOW_LOOPBACK_HTTP = "1";
    const fixture = http.createServer((req, res) => {
      res.setHeader("content-type", "text/html");
      res.end(`<!doctype html><title>Fixture Lab</title>
        <h1>Fixture Lab</h1>
        <img src="https://evil.example.com/track.png" alt="">
        <input id="csrf" type="hidden" value="csrf-secret-value">
        <label>Name <input id="name" type="text"></label>
        <label>Password <input id="pw" type="password"
          value="prefilled-password"></label>
        <p id="storage"></p>
        <script>
          document.getElementById('storage').textContent =
            'storage:' + (localStorage.getItem('k') || 'none');
          if (!localStorage.getItem('k'))
            localStorage.setItem('k', 'tenant-a-secret');
          try { new WebSocket('ws://127.0.0.1:${port}/ws'); }
          catch { document.title += ' ws-blocked'; }
        </script>
        <button id="go" onclick="document.getElementById('out')
          .textContent='Hello '+document.getElementById('name').value">
          Greet</button><p id="out"></p>`);
    });
    await new Promise((r) => fixture.listen(0, "127.0.0.1", r));
    const port = fixture.address().port;
    const job = (tool, args, team = "team-a") => ({ tool, args, team,
      exact_hash: "c".repeat(64), observation_hash: "d".repeat(64),
      target: { id: 5, team, name: "fixture", endpoint_host: "127.0.0.1",
        egress_allowlist: ["127.0.0.1"] },
      timeout_seconds: 30, max_output_bytes: 16384 });
    try {
      const nav = await runBrowserJob(job("browser.navigate",
        { url: `http://127.0.0.1:${port}/` }));
      assert.equal(nav.stub, false);
      assert.equal(nav.proof, "live-browser");
      assert.match(nav.observation.summary, /Fixture Lab/);
      assert.match(nav.observation.screenshot_sha256, /^[0-9a-f]{64}$/);
      assert.ok(nav.observation.screenshot_bytes > 1000);
      assert.equal(nav.observation.screenshot_width, 1280);
      assert.ok(nav.observation.blocked_egress >= 1,
        "evil subresource must be egress-blocked");
      assert.ok(!nav.output.includes("csrf-secret-value"),
        "observe must never return hidden field values");
      assert.ok(!nav.output.includes("prefilled-password"),
        "observe must never return password values");
      assert.match(nav.output, /storage:none/);
      const typed = await runBrowserJob(job("browser.type",
        { element_id: "name", text: "Soknang" }));
      assert.equal(typed.proof, "live-browser");
      assert.ok(!typed.output.includes("Soknang"),
        "typed field value must not come back in observe output");
      await assert.rejects(runBrowserJob(job("browser.type",
        { element_id: "pw", text: "hunter2" })), /password fields/);
      const clicked = await runBrowserJob(job("browser.click",
        { element_id: "go" }));
      assert.match(clicked.output, /Hello Soknang/);
      assert.match(clicked.observation.screenshot_sha256, /^[0-9a-f]{64}$/);
      assert.notEqual(clicked.observation.screenshot_sha256,
        nav.observation.screenshot_sha256);
      await assert.rejects(runBrowserJob(job("browser.navigate",
        { url: "https://evil.example.com/" })), /egress/);
      // Same team+target keeps storage; a different team gets a wiped
      // profile even for the same target name/allowlist.
      const again = await runBrowserJob(job("browser.navigate",
        { url: `http://127.0.0.1:${port}/` }));
      assert.match(again.output, /storage:tenant-a-secret/);
      const otherTeam = await runBrowserJob(job("browser.navigate",
        { url: `http://127.0.0.1:${port}/` }, "team-b"));
      assert.match(otherTeam.output, /storage:none/);
      assert.ok(!otherTeam.output.includes("tenant-a-secret"));
      await assert.rejects(runBrowserJob(job("desktop.click",
        { x: 1, y: 1 })), /not implemented|not a browser/);
    } finally {
      await closeBrowser();
      fixture.close();
      delete process.env.COMPUTER_ALLOW_LOOPBACK_HTTP;
    }
  });

test("real terminal fixed profiles, no shell", async () => {
  const job = (tool, args) => ({ tool, args,
    exact_hash: "e".repeat(64), observation_hash: "f".repeat(64),
    target: { name: "fixture" }, timeout_seconds: 30,
    max_output_bytes: 16384 });
  const disk = await runTerminalJob(job("terminal.run_profile",
    { profile: "disk_usage" }));
  assert.equal(disk.proof, "live-terminal");
  assert.match(disk.output, /Filesystem|df/);
  const info = await runTerminalJob(job("terminal.observe", {}));
  assert.equal(info.proof, "live-terminal");
  await assert.rejects(runTerminalJob(job("terminal.run_profile",
    { profile: "rm_rf" })), /allowlisted/);
  await assert.rejects(runTerminalJob(job("terminal.run_profile",
    { profile: "service_status", service: "x;id" })), /invalid/);
});

test("real Xvnc desktop observe/click/type/key screenshot", async (t) => {
  if (!desktopAvailable()) return t.skip("no Xvnc binary available");
  const job = (tool, args) => ({ tool, args,
    exact_hash: "1".repeat(64), observation_hash: "2".repeat(64),
    target: { name: "fixture" }, timeout_seconds: 30,
    max_output_bytes: 16384 });
  try {
    const obs = await runDesktopJob(job("desktop.observe", {}));
    assert.equal(obs.proof, "live-desktop");
    assert.match(obs.observation.screenshot_sha256, /^[0-9a-f]{64}$/);
    assert.ok(obs.observation.screenshot_bytes > 100000);
    const click = await runDesktopJob(job("desktop.click",
      { x: 200, y: 150, button: "left" }));
    assert.equal(click.proof, "live-desktop");
    const typed = await runDesktopJob(job("desktop.type",
      { text: "Virgo!" }));
    assert.match(typed.output, /typed 6 chars/);
    const key = await runDesktopJob(job("desktop.key", { key: "Escape" }));
    assert.equal(key.proof, "live-desktop");
    await assert.rejects(runDesktopJob(job("desktop.key",
      { key: "Super_L" })), /catalog/);
  } finally { await closeDesktop(); }
});

test("signed approval required, tamper/expiry/replay refused", () => {
  process.env.COMPUTER_EXECUTOR_SIGNING_KEY = "k".repeat(32);
  const job = { ...base, call_id: 7,
    approval: { call_id: 7, approved_by: 2,
      expires_at: new Date(Date.now() + 60000).toISOString(),
      nonce: "a".repeat(32) } };
  job.approval.signature = signJob(job);
  assert.equal(verifyApproval(job), true);
  assert.throws(() => verifyApproval(job), /replay/);
  const tampered = { ...job, args: { url: "https://lab.example.com/other" },
    approval: { ...job.approval, nonce: "b".repeat(32) } };
  assert.throws(() => verifyApproval(tampered), /verification failed/);
  assert.throws(() => verifyApproval({ ...base, call_id: 7 }), /missing/);
  assert.throws(() => assertJob({ ...base, tool: "desktop.type",
    args: { text: "id\n" } }), /control characters/);
  delete process.env.COMPUTER_EXECUTOR_SIGNING_KEY;
});

test("browser DNS pinning, session key and websocket/metadata refusal",
  async () => {
    delete process.env.COMPUTER_CHROMIUM_HOST_RESOLVER_RULES;
    const pins = await resolvePinnedHosts(["lab.example.com"],
      async () => [{ address: "93.184.216.34", family: 4 }]);
    assert.deepEqual(pins, { "lab.example.com": "93.184.216.34" });
    await assert.rejects(resolvePinnedHosts(["lab.example.com"],
      async () => [{ address: "93.184.216.34", family: 4 },
        { address: "169.254.169.254", family: 4 }]), /rebinding/);
    await assert.rejects(resolvePinnedHosts(["lab.example.com"],
      async () => [{ address: "fd00:ec2::254", family: 6 }]),
      /private\/reserved/);
    await assert.rejects(resolvePinnedHosts(["10.0.0.5"]),
      /private\/reserved/);
    assert.equal(isPrivateIp("fd00:ec2::254"), true);
    assert.equal(urlAllowed("wss://lab.example.com/socket",
      ["lab.example.com"]), false);
    assert.equal(urlAllowed("https://[fd00:ec2::254]/",
      ["fd00:ec2::254"]), false);
    const a = sessionKey(base, ["lab.example.com"], pins);
    assert.notEqual(a, sessionKey({ ...base, team: "team-b",
      target: { ...base.target, team: "team-b" } },
      ["lab.example.com"], pins));
    assert.notEqual(a, sessionKey({ ...base,
      target: { ...base.target, id: 12 } }, ["lab.example.com"], pins));
    assert.equal(a, sessionKey(base, ["lab.example.com"], pins));
    // Team/target identity is mandatory inside the signed browser job.
    assert.throws(() => assertJob({ ...base, team: undefined,
      target: { ...base.target, team: undefined } }), /team and target id/);
    assert.throws(() => assertJob({ ...base,
      target: { ...base.target, id: undefined } }), /team and target id/);
  });
