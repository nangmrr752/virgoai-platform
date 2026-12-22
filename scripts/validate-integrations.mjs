#!/usr/bin/env node
// Live-validation harness. No credentials are read from files or printed.
// Set only the env vars for the service you own, then run:
//   node scripts/validate-integrations.mjs [--failover] [--post]
// --failover needs no credentials: two local stub model servers prove
// primary-500 -> secondary-200 through the real gateway code.
// --post additionally sends one Slack test message / creates no Jira issue.
import http from "node:http";

const post = process.argv.includes("--post");
const results = [];
const record = (name, ok, detail) => results.push({ name, ok, detail });
const env = (k) => process.env[k]?.trim() || "";

async function call(name, url, opts = {}, check) {
  try {
    const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10000), ...opts });
    const text = (await res.text()).slice(0, 200000);
    let json = null; try { json = JSON.parse(text); } catch {}
    const verdict = check(res, json, text);
    record(name, verdict === true, verdict === true ? `HTTP ${res.status}` : String(verdict));
  } catch (e) { record(name, false, e.name === "TimeoutError" ? "timeout" : "connection failed"); }
}

if (env("SLACK_BOT_TOKEN")) {
  const h = { Authorization: `Bearer ${env("SLACK_BOT_TOKEN")}`, "Content-Type": "application/json" };
  await call("slack auth.test", "https://slack.com/api/auth.test", { method: "POST", headers: h, body: "{}" },
    (r, j) => (j?.ok ? true : `slack error: ${j?.error || r.status}`));
  if (post && env("SLACK_CHANNEL"))
    await call("slack chat.postMessage", "https://slack.com/api/chat.postMessage",
      { method: "POST", headers: h, body: JSON.stringify({ channel: env("SLACK_CHANNEL"), text: "Virgo live-validation test message" }) },
      (r, j) => (j?.ok && j.ts ? true : `slack error: ${j?.error || r.status}`));
}
if (env("JIRA_BASE_URL") && env("JIRA_EMAIL") && env("JIRA_API_TOKEN")) {
  const base = env("JIRA_BASE_URL").replace(/\/+$/, "");
  const h = { Authorization: "Basic " + Buffer.from(`${env("JIRA_EMAIL")}:${env("JIRA_API_TOKEN")}`).toString("base64"), Accept: "application/json" };
  await call("jira myself", `${base}/rest/api/3/myself`, { headers: h },
    (r, j) => (r.ok && j?.accountId ? true : `HTTP ${r.status}`));
  if (env("JIRA_PROJECT"))
    await call("jira project", `${base}/rest/api/3/project/${encodeURIComponent(env("JIRA_PROJECT"))}`, { headers: h },
      (r, j) => (r.ok && j?.key ? true : `HTTP ${r.status}`));
}
if (env("SERVICENOW_ARTICLE_URL") && env("SERVICENOW_TOKEN"))
  await call("servicenow kb article", env("SERVICENOW_ARTICLE_URL") + "?sysparm_fields=text",
    { headers: { Authorization: `Bearer ${env("SERVICENOW_TOKEN")}`, Accept: "application/json" } },
    (r, j) => (r.ok && typeof j?.result?.text === "string" ? true : `HTTP ${r.status} / missing result.text`));
if (env("SPLUNK_BASE_URL") && env("SPLUNK_TOKEN") && env("SPLUNK_INDEX"))
  await call("splunk export", env("SPLUNK_BASE_URL").replace(/\/+$/, "") + "/services/search/v2/jobs/export",
    { method: "POST", headers: { Authorization: `Bearer ${env("SPLUNK_TOKEN")}` },
      body: new URLSearchParams({ search: `search index="${env("SPLUNK_INDEX")}" | head 1`, output_mode: "json", preview: "false" }) },
    (r, j, t) => (r.ok && t.trim().split("\n").every((l) => { try { JSON.parse(l); return true; } catch { return false; } }) ? true : `HTTP ${r.status} / non-JSON lines`));

if (process.argv.includes("--failover") || !results.length) {
  const { gateway } = await import("../platform/gateway.mjs");
  const mk = (status, body) => new Promise((resolve) => {
    const s = http.createServer((req, res) => { res.writeHead(status, { "content-type": "application/json" }); res.end(body); });
    s.listen(0, "127.0.0.1", () => resolve(s));
  });
  const primary = await mk(500, '{"error":"primary down"}');
  const secondary = await mk(200, JSON.stringify({ id: "chatcmpl-test", choices: [{ message: { role: "assistant", content: "secondary ok" } }] }));
  const cfg = (port) => ({ team: "General", type: "openai-compatible", base_url: `http://127.0.0.1:${port}/v1`, models: "test-model", route: true, api_key: "" });
  const entries = [
    { name: "primary", enabled: true, config: cfg(primary.address().port), revision: "1" },
    { name: "secondary", enabled: true, config: cfg(secondary.address().port), revision: "1" },
  ];
  const events = [];
  const route = gateway({
    rows: async () => entries,
    settings: { read: async (kind, name) => ({ ...entries.find((e) => e.name === name).config, enabled: true, revision: "1" }) },
    ai: { enforce: async (user, path, data) => data },
    check: (ok, msg, code) => { if (!ok) throw Object.assign(Error(msg), { code }); },
    event: async (ctx, kind, detail) => events.push(detail),
  });
  try {
    const res = await route({ model: "test-model", messages: [{ role: "user", content: "ping" }] }, null, { team: "General" });
    const body = await res.json();
    const ok = res.ok && body.choices?.[0]?.message?.content === "secondary ok" && events.length === 2;
    record("model-pool failover (local stubs)", ok, events.join(" | ") || "no attempts recorded");
  } catch (e) { record("model-pool failover (local stubs)", false, e.message); }
  primary.close(); secondary.close();
}

for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}  ${r.detail}`);
if (!results.length) console.log("No credentials set and --failover not given; nothing validated.");
process.exit(results.every((r) => r.ok) && results.length ? 0 : 1);
