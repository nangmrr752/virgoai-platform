import test from "node:test";
import assert from "node:assert/strict";
import { validateConfig, assertJob, simulateProfile, PROFILES } from "./agent.js";

test("relay agent config requires https and enrollment token", () => {
  assert.throws(() => validateConfig({}), /VIRGO_URL/);
  assert.throws(() => validateConfig({
    VIRGO_URL: "http://virgo.example.org", RELAY_TOKEN: "virgo_relay_x",
  }), /https/);
  assert.throws(() => validateConfig({
    VIRGO_URL: "https://virgo.example.org", RELAY_TOKEN: "nope",
  }), /enrollment token/);
  const ok = validateConfig({
    VIRGO_URL: "https://virgo.example.org/", RELAY_TOKEN: "virgo_relay_abc",
  });
  assert.equal(ok.url, "https://virgo.example.org");
  assert.equal(ok.pollSeconds, 30);
});

test("relay agent refuses shell/proxy jobs, simulates fixed profiles", () => {
  const job = { id: 7, profile: "snmp-system", port: 161, nonce: "n1",
    target: { name: "core-switch", host: "192.168.10.2" } };
  assert.equal(assertJob(job), job);
  assert.throws(() => assertJob({ ...job, command: "show run" }), /fixed read/);
  assert.throws(() => assertJob({ ...job, proxy: "10.0.0.1:8080" }), /fixed read/);
  assert.throws(() => assertJob({ ...job, profile: "exec" }), /Unknown profile/);
  const result = simulateProfile(job);
  assert.equal(result.simulated, true);
  assert.equal(result.assets[0].address, "192.168.10.2");
  assert.match(result.summary, /Simulated/);
  assert.equal(PROFILES.length, 6);
});
