import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { assertJob, simulate } from "./server.js";
import { runBrowserJob, closeBrowser, findChromium, urlAllowed }
  from "./browser.js";
const base = { tool: "browser.navigate",
  args: { url: "https://lab.example.com/" },
  exact_hash: "a".repeat(64), observation_hash: "b".repeat(64),
  target: { name: "lab-vm-01", endpoint_host: "lab.example.com",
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
        <label>Name <input id="name" type="text"></label>
        <label>Password <input id="pw" type="password"></label>
        <button id="go" onclick="document.getElementById('out')
          .textContent='Hello '+document.getElementById('name').value">
          Greet</button><p id="out"></p>`);
    });
    await new Promise((r) => fixture.listen(0, "127.0.0.1", r));
    const port = fixture.address().port;
    const job = (tool, args) => ({ tool, args,
      exact_hash: "c".repeat(64), observation_hash: "d".repeat(64),
      target: { name: "fixture", endpoint_host: "127.0.0.1",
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
      const typed = await runBrowserJob(job("browser.type",
        { element_id: "name", text: "Soknang" }));
      assert.equal(typed.proof, "live-browser");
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
      await assert.rejects(runBrowserJob(job("desktop.click",
        { x: 1, y: 1 })), /not implemented/);
    } finally {
      await closeBrowser();
      fixture.close();
      delete process.env.COMPUTER_ALLOW_LOOPBACK_HTTP;
    }
  });
