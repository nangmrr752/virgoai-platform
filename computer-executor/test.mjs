import test from "node:test";
import assert from "node:assert/strict";
import { assertJob, simulate } from "./server.js";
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
  assert.equal(r.exact_hash, base.exact_hash);
  assert.throws(() => assertJob({ ...base, tool: "shell.run" }), /fixed catalog/);
  assert.throws(() => assertJob({ ...base,
    args: { url: "https://evil.example.com/" } }), /egress/);
  assert.throws(() => assertJob({ ...base, tool: "terminal.run_profile",
    args: { profile: "rm_rf" } }), /allowlisted/);
  assert.throws(() => assertJob({ ...base, tool: "terminal.run_profile",
    args: { profile: "disk_usage", command: "id" } }), /shell/);
  assert.throws(() => assertJob({ ...base, timeout_seconds: 999 }), /timeout/);
});
