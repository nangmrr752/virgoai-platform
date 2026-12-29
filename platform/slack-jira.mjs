import { createHmac, timingSafeEqual } from "node:crypto";
import express from "express";
import { loadKey, seal, open } from "./settings.mjs";
import { sanitize } from "./operations.mjs";
import { effectiveOnCall, rotationSettings } from "./rotation.mjs";

// Slack app + Jira sync for incidents, per workspace. Slack: Block Kit
// incident messages with Ack / Assign to me / Resolve buttons, signed
// interaction and slash-command endpoints, thread replies. Jira: issue
// creation (manual, or auto for critical), two-way status sync (webhook +
// manual poll, plus best-effort transition push on ack/resolve) and comment
// mirroring. Secrets are sealed under SETTINGS_KEY like the notification
// channels and are never returned to the browser, logged or audited.
// Outbound calls are bounded and failures are audited, never thrown into
// incident creation.

const ELIGIBLE = `team=$1 and role!='disabled' and
 (role in ('admin','analyst') or access_grants(team,id) ? 'Security')`;
const EMOJI = { critical: "🔴", high: "🟠", medium: "🟡", low: "🔵", info: "⚪" };
const EMAIL = /^[^\s@,<>]+@[^\s@,<>]+$/;
const TIMEOUT_MS = 8000;

function bad(message, status = 400) {
  throw Object.assign(Error(message), { status, public: true });
}
const clean = (value, max) => sanitize(String(value ?? "")).slice(0, max);
const incidentUrl = (origin) =>
  origin ? origin.replace(/\/$/, "") + "/#Security" : null;
// Stored external links are rendered as hrefs (security batch 4):
// only https URLs may ever be stored or returned, so a hostile or
// corrupted upstream value (javascript:, data:, http:) cannot become
// a clickable link. Applied on store and again on read.
export function safeHttpsUrl(value) {
  if (typeof value !== "string" || value.length > 2000) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username &&
      !url.password ? url.href : null;
  } catch { return null; }
}

// ---------------------------------------------------------------- Slack ---

// Slack request signing (v0): HMAC-SHA256 over "v0:<timestamp>:<raw body>".
// Reject stale timestamps so captured requests cannot be replayed.
export function verifySlackSignature(
  secret,
  timestamp,
  rawBody,
  signature,
  nowSeconds = Math.floor(Date.now() / 1000),
) {
  if (!secret || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > 300) return false;
  const expected =
    "v0=" +
    createHmac("sha256", secret)
      .update(`v0:${timestamp}:`)
      .update(rawBody ?? "")
      .digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function parseSlashCommand(text) {
  const [word, ...rest] = String(text ?? "").trim().split(/\s+/).filter(Boolean);
  const command = (word || "status").toLowerCase();
  if (!["status", "incidents", "oncall", "help"].includes(command)) return null;
  return { command, arg: rest.join(" ") };
}

// Block Kit message for an incident event. Buttons carry the incident id in
// their value; the interaction endpoint re-checks everything server-side.
export function slackIncidentMessage(kind, team, incident, { origin = "", onCall = null, actor = null } = {}) {
  const severity = String(incident.severity || "low").toLowerCase();
  const headings = {
    created: `${EMOJI[severity] || "🔵"} ${severity.toUpperCase()} incident #${incident.id}`,
    escalated: `🚨 Escalation · ${severity.toUpperCase()} incident #${incident.id}`,
    acknowledged: `👀 Acknowledged · incident #${incident.id}`,
    assigned: `👤 Assigned · incident #${incident.id}`,
    resolved: `✅ Resolved · incident #${incident.id}`,
    reopened: `↩️ Reopened · incident #${incident.id}`,
  };
  const heading = headings[kind] || headings.created;
  const title = clean(incident.title, 180);
  const fields = [
    `*Severity*\n${severity}`,
    `*Workspace*\n${clean(team, 60)}`,
    `*Source*\n${clean(incident.source || "Virgo", 60)}`,
  ];
  if (incident.service) fields.push(`*Service*\n${clean(incident.service, 80)}`);
  if (onCall || incident.on_call)
    fields.push(`*On-call*\n${clean(incident.on_call || onCall, 120)}`);
  if (actor) fields.push(`*By*\n${clean(actor, 120)}`);
  if (incident.jira_key) fields.push(`*Jira*\n${clean(incident.jira_key, 40)}`);
  const url = incidentUrl(origin);
  const blocks = [
    { type: "header", text: { type: "plain_text", text: heading.slice(0, 150), emoji: true } },
    { type: "section", text: { type: "mrkdwn", text: `*${title}*` } },
    {
      type: "section",
      fields: fields.slice(0, 10).map((text) => ({ type: "mrkdwn", text })),
    },
  ];
  const summary = clean(incident.summary, 600);
  if (summary && kind === "created")
    blocks.push({ type: "section", text: { type: "mrkdwn", text: summary } });
  const done = kind === "resolved" || ["resolved", "closed"].includes(incident.status);
  const elements = [];
  if (!done) {
    elements.push(
      { type: "button", action_id: "virgo_ack", text: { type: "plain_text", text: "Acknowledge" }, value: String(incident.id) },
      { type: "button", action_id: "virgo_assign_me", text: { type: "plain_text", text: "Assign to me" }, value: String(incident.id) },
      { type: "button", action_id: "virgo_resolve", style: "primary", text: { type: "plain_text", text: "Resolve" }, value: String(incident.id) },
    );
  }
  if (url)
    elements.push({
      type: "button",
      action_id: "virgo_open",
      text: { type: "plain_text", text: "Open in Virgo" },
      url,
    });
  if (elements.length) blocks.push({ type: "actions", elements });
  return { text: `${heading}: ${title}`, blocks };
}

// ----------------------------------------------------------------- Jira ---

export function jiraPriority(severity) {
  return {
    critical: "Highest",
    high: "High",
    medium: "Medium",
    low: "Low",
    info: "Lowest",
  }[String(severity || "").toLowerCase()] || "Medium";
}

// Conservative status mapping. A done-category Jira status resolves an open
// incident; in-progress acknowledges it; moving back to to-do reopens only
// when the issue was previously done (a brand-new issue is to-do and must
// not reopen an incident someone already resolved in Virgo).
export function jiraStatusAction(previousCategory, nextCategory, incidentStatus) {
  const done = ["resolved", "closed"].includes(incidentStatus);
  if (nextCategory === "done" && !done) return "resolve";
  if (nextCategory === "indeterminate" && !done) return "acknowledge";
  if (nextCategory === "new" && done && previousCategory === "done")
    return "reopen";
  return null;
}

const adfDoc = (paragraphs) => ({
  type: "doc",
  version: 1,
  content: paragraphs.filter(Boolean).map((text) => ({
    type: "paragraph",
    content: [{ type: "text", text }],
  })),
});

// Plain text out of an Atlassian Document Format node (Jira Cloud comments
// and descriptions). Bounded and sanitized by the caller.
export function adfText(node, depth = 0) {
  if (!node || typeof node !== "object" || depth > 12) return "";
  if (node.type === "text") return String(node.text || "");
  if (node.type === "hardBreak") return "\n";
  const inner = (Array.isArray(node.content) ? node.content : [])
    .map((child) => adfText(child, depth + 1))
    .join(node.type === "paragraph" || node.type === "listItem" ? "" : "");
  return ["paragraph", "heading", "listItem", "blockquote"].includes(node.type)
    ? inner + "\n"
    : inner;
}

export function jiraIssuePayload(incident, config, { origin = "", evidence = [] } = {}) {
  const lines = [
    `Virgo incident #${incident.id} · severity ${incident.severity} · source ${incident.source || "Virgo"}`,
    clean(incident.summary, 1500),
    evidence.length
      ? "Evidence summary:\n" + evidence.map((e) => "- " + clean(e, 300)).join("\n")
      : "",
    incidentUrl(origin) ? "Open in Virgo: " + incidentUrl(origin) : "",
  ].filter(Boolean);
  const fields = {
    project: { key: config.project_key },
    issuetype: { name: config.issue_type || "Task" },
    summary: clean(`[Virgo #${incident.id}] ${incident.title}`, 240),
    description: config.cloud === false ? lines.join("\n\n") : adfDoc(lines),
    labels: ["virgo", "incident", "severity-" + String(incident.severity || "low").toLowerCase()],
    priority: { name: jiraPriority(incident.severity) },
  };
  return { fields };
}

// SSRF guard for the Jira base URL, consistent with existing connections:
// HTTPS only (plain HTTP solely to loopback for local/self-hosted dev), no
// credentials in the URL, and literal private/reserved IPs are refused so a
// workspace admin cannot point Virgo at the internal network. Hostnames are
// not resolved here; redirects are refused at fetch time.
export function jiraBaseUrl(value) {
  let url;
  try {
    url = new URL(String(value || "").trim());
  } catch {
    bad("Jira base URL must be a URL, e.g. https://your-team.atlassian.net");
  }
  const host = url.hostname.toLowerCase();
  const loopback = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(host);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))
    bad("Jira base URL must start with https:// (http:// is allowed only for localhost)");
  if (url.username || url.password)
    bad("Put the API token in the token field, not in the Jira base URL");
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4 && !loopback) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (
      a === 10 || a === 127 || a === 0 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      a >= 224
    )
      bad("Jira base URL must not point at a private or reserved address");
  }
  if (/^\[?(f[cd]|fe[89ab])/i.test(host))
    bad("Jira base URL must not point at a private or reserved address");
  url.search = "";
  url.hash = "";
  return url.href.replace(/\/$/, "");
}

// ------------------------------------------------------------- validation ---

function secretField(input, stored, secrets, field, { clear, max = 512 } = {}) {
  if (input["clear_" + field]) delete secrets[field];
  else if (typeof input[field] === "string" && input[field].trim()) {
    if (input[field].trim().length > max) bad(field + " is too long");
    secrets[field] = input[field].trim();
  }
  return secrets;
}

export function validateSlack(input = {}, storedSecrets = {}, storedConfig = {}) {
  const config = {
    enabled: input.enabled === true,
    channel_id: String(input.channel_id || "").trim(),
    channel_name: clean(input.channel_name, 80),
  };
  if (storedConfig.team_id) config.team_id = storedConfig.team_id;
  if (config.channel_id && !/^[A-Za-z0-9]{6,32}$/.test(config.channel_id))
    bad("Slack channel ID looks wrong (e.g. C0123456789 — right-click the channel in Slack for its ID)");
  const secrets = { ...storedSecrets };
  secretField(input, storedSecrets, secrets, "bot_token");
  secretField(input, storedSecrets, secrets, "signing_secret");
  if (config.enabled && (!secrets.bot_token || !config.channel_id))
    bad("Slack needs a bot token and a channel ID before it can be enabled");
  return { config, secrets };
}

export function validateJira(input = {}, storedSecrets = {}) {
  const config = {
    enabled: input.enabled === true,
    base_url: input.base_url ? jiraBaseUrl(input.base_url) : "",
    email: String(input.email || "").trim().toLowerCase(),
    project_key: String(input.project_key || "").trim().toUpperCase(),
    issue_type: clean(input.issue_type || "Task", 60) || "Task",
    cloud: input.cloud !== false,
    auto_create_critical: input.auto_create_critical === true,
    sync_comments: input.sync_comments === true,
  };
  if (config.email && !EMAIL.test(config.email)) bad("Jira email looks wrong");
  if (config.project_key && !/^[A-Z][A-Z0-9_]{1,15}$/.test(config.project_key))
    bad("Jira project key looks wrong (e.g. OPS)");
  const secrets = { ...storedSecrets };
  secretField(input, storedSecrets, secrets, "api_token", { max: 1024 });
  secretField(input, storedSecrets, secrets, "webhook_secret");
  if (config.enabled && (!config.base_url || !config.email || !config.project_key || !secrets.api_token))
    bad("Jira needs a base URL, email, project key and API token before it can be enabled");
  return { config, secrets };
}

// --------------------------------------------------------------- service ---

export function createSlackJira({
  pool,
  one,
  rows,
  origin = "",
  env = process.env,
  fetchImpl = fetch,
}) {
  const key = loadKey(env.SETTINGS_KEY);
  // Deployment-level override so tests/self-hosted Slack-compatible gateways
  // can point elsewhere; never workspace-configurable (SSRF).
  const slackApi = (env.SLACK_API_BASE || "https://slack.com/api").replace(/\/$/, "");
  const aad = (team, kind) => "workspace_integrations\n" + kind + "\n" + team;

  async function load(team) {
    const row = await one(
      "select * from workspace_integrations where team=$1",
      team,
    );
    const part = (kind) => {
      const config = row?.[kind + "_config"] || {};
      let secrets = {};
      if (row?.[kind + "_secrets"]) {
        if (!key || row[kind + "_key_id"] !== key.id)
          throw Object.assign(
            Error("Saved integration secrets need the SETTINGS_KEY they were encrypted with"),
            { status: 409, public: true },
          );
        secrets = open(key, row[kind + "_secrets"], aad(team, kind));
      }
      return { config, secrets };
    };
    return { slack: part("slack"), jira: part("jira") };
  }

  async function audit(team, action, person = null) {
    await one(
      "insert into audit_log(person,team,module,action) values($1,$2,'Operations',$3) returning id",
      person,
      team,
      action.slice(0, 240),
    ).catch(() => {});
  }

  async function journal(run, incidentId, author, action, body) {
    await run(
      "insert into incident_journal(incident_id,author,action,body) values($1,$2,$3,$4) returning id",
      incidentId,
      author,
      action,
      clean(body, 2000),
    );
  }

  // ---- outbound HTTP, bounded; error text never carries secrets ----
  async function slackCall(saved, method, payload) {
    const r = await fetchImpl(slackApi + "/" + method, {
      method: "POST",
      headers: {
        "content-type": "application/json; charset=utf-8",
        authorization: "Bearer " + saved.secrets.bot_token,
        "user-agent": "VirgoAI",
      },
      body: JSON.stringify(payload),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = await r.json().catch(() => null);
    if (!r.ok || data?.ok === false)
      throw Object.assign(
        Error("Slack answered " + (data?.error || "HTTP " + r.status)),
        { status: 502, public: true },
      );
    return data || {};
  }

  // Read-only Slack methods take query parameters (their documented form).
  async function slackGet(saved, method, params) {
    const r = await fetchImpl(
      slackApi + "/" + method + "?" + new URLSearchParams(params),
      {
        headers: {
          authorization: "Bearer " + saved.secrets.bot_token,
          "user-agent": "VirgoAI",
        },
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    const data = await r.json().catch(() => null);
    if (!r.ok || data?.ok === false)
      throw Object.assign(
        Error("Slack answered " + (data?.error || "HTTP " + r.status)),
        { status: 502, public: true },
      );
    return data || {};
  }

  async function jiraCall(saved, method, path, payload) {
    const { config, secrets } = saved;
    const base = jiraBaseUrl(config.base_url);
    const r = await fetchImpl(base + path, {
      method,
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        authorization:
          "Basic " + Buffer.from(config.email + ":" + secrets.api_token).toString("base64"),
        "user-agent": "VirgoAI",
      },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) {
      const detail = clean(
        (data?.errorMessages || []).join("; ") ||
          Object.values(data?.errors || {}).join("; "),
        300,
      );
      throw Object.assign(
        Error("Jira answered HTTP " + r.status + (detail ? ": " + detail : "")),
        { status: 502, public: true, jiraStatus: r.status, jiraDetail: detail },
      );
    }
    return data || {};
  }
  const jiraApi = (saved) =>
    "/rest/api/" + (saved.config.cloud === false ? "2" : "3");

  const slackReady = (s) => !!(s.config.enabled && s.secrets.bot_token && s.config.channel_id);
  const jiraReady = (j) =>
    !!(j.config.enabled && j.config.base_url && j.config.email && j.config.project_key && j.secrets.api_token);

  async function currentOnCall(team) {
    const stored = await one(
      "select config from workspace_notifications where team=$1",
      team,
    ).catch(() => null);
    const rotation = rotationSettings(stored?.config || {});
    const id = rotation ? effectiveOnCall(rotation) : null;
    if (!id) return null;
    const person = await one(
      "select id,email from people where " + ELIGIBLE + " and id=$2",
      team,
      id,
    ).catch(() => null);
    return person ? { id: person.id, email: person.email } : null;
  }

  // Post (or thread-reply) a Slack incident message. Stores channel/ts/
  // permalink on first post so later updates thread under it. Never throws.
  async function postSlack(team, saved, kind, incident, actor = null) {
    if (!slackReady(saved)) return "skipped";
    try {
      const holder = await currentOnCall(team).catch(() => null);
      const msg = slackIncidentMessage(kind, team, incident, {
        origin,
        onCall: holder?.email,
        actor,
      });
      const payload = { channel: saved.config.channel_id, ...msg };
      const threadTs = incident.slack_ts;
      if (threadTs && kind !== "created") payload.thread_ts = threadTs;
      const data = await slackCall(saved, "chat.postMessage", payload);
      if (!threadTs && data.ts) {
        let permalink = null;
        try {
          const link = await slackGet(saved, "chat.getPermalink", {
            channel: data.channel || saved.config.channel_id,
            message_ts: data.ts,
          });
          permalink = safeHttpsUrl(link.permalink);
        } catch {}
        await one(
          "update security_incidents set slack_channel=$1,slack_ts=$2,slack_permalink=$3 where id=$4 and slack_ts is null returning id",
          data.channel || saved.config.channel_id,
          data.ts,
          permalink,
          incident.id,
        ).catch(() => {});
      }
      return "sent";
    } catch (e) {
      return "failed (" + (e.public ? e.message : e.cause?.code || e.name) + ")";
    }
  }

  // ---- incident lifecycle hooks (fire-and-forget from callers) ----
  async function notifyEvents(team, events) {
    if (!events?.length) return;
    let saved;
    try {
      saved = await load(team);
    } catch {
      await audit(team, "Slack/Jira notification failed (secrets unreadable)");
      return;
    }
    for (const { kind, incident } of events) {
      // Re-read: notify payloads are partial; thread/link state lives in DB.
      const full =
        (await one("select * from security_incidents where id=$1 and team=$2", incident.id, team).catch(() => null)) ||
        incident;
      if (slackReady(saved.slack)) {
        const result = await postSlack(team, saved.slack, kind, full);
        await audit(team, `Slack incident message · ${kind} #${full.id} · ${result}`);
      }
      if (
        kind === "created" &&
        jiraReady(saved.jira) &&
        saved.jira.config.auto_create_critical &&
        full.severity === "critical" &&
        !full.jira_key
      ) {
        try {
          const created = await createJiraIssue(team, full.id, null);
          await audit(team, `Jira auto-created ${created.key} for critical incident #${full.id}`);
        } catch (e) {
          await audit(team, `Jira auto-create failed for incident #${full.id} (${e.public ? e.message : e.name})`);
        }
      }
    }
  }

  async function escalate(team, incident, level) {
    let saved;
    try {
      saved = await load(team);
    } catch {
      return;
    }
    if (!slackReady(saved.slack)) return;
    const full =
      (await one("select * from security_incidents where id=$1 and team=$2", incident.id, team).catch(() => null)) ||
      incident;
    const result = await postSlack(team, saved.slack, "escalated", full, `escalation ${level}`);
    await audit(team, `Slack escalation ${level} #${full.id} · ${result}`);
  }

  // Ack/assign/resolve/reopen/note from the Virgo UI (or Slack/Jira below):
  // thread-reply in Slack, mirror notes to Jira (opt-in), and push a
  // best-effort Jira transition on ack/resolve. Never throws.
  async function incidentChanged(team, incidentId, kind, { actor = null, note = null } = {}) {
    try {
      const saved = await load(team);
      const incident = await one(
        "select * from security_incidents where id=$1 and team=$2",
        incidentId,
        team,
      );
      if (!incident) return;
      if (kind !== "note" && slackReady(saved.slack) && incident.slack_ts) {
        const result = await postSlack(team, saved.slack, kind, incident, actor);
        await audit(team, `Slack incident update · ${kind} #${incident.id} · ${result}`);
      }
      if (!jiraReady(saved.jira) || !incident.jira_key) return;
      if (kind === "note" && saved.jira.config.sync_comments && note) {
        const body = clean(`Virgo note${actor ? " by " + actor : ""}:\n${note}`, 4000);
        const comment = await jiraCall(
          saved.jira,
          "POST",
          `${jiraApi(saved.jira)}/issue/${encodeURIComponent(incident.jira_key)}/comment`,
          { body: saved.jira.config.cloud === false ? body : adfDoc(body.split("\n")) },
        );
        if (comment.id)
          await one(
            "insert into incident_jira_comments(incident_id,jira_comment_id) values($1,$2) on conflict do nothing returning incident_id",
            incident.id,
            String(comment.id),
          ).catch(() => {});
        await audit(team, `Jira comment mirrored · ${incident.jira_key} · incident #${incident.id}`);
      }
      if (kind === "acknowledged" || kind === "resolved")
        await pushJiraTransition(team, saved.jira, incident, kind).catch(async (e) => {
          await audit(team, `Jira transition push failed · ${incident.jira_key} (${e.public ? e.message : e.name})`);
        });
    } catch (e) {
      await audit(team, `Slack/Jira incident update failed #${incidentId} (${e.name})`).catch(() => {});
    }
  }

  async function pushJiraTransition(team, saved, incident, kind) {
    const want = kind === "resolved" ? "done" : "indeterminate";
    if (incident.jira_status_category === want) return;
    const data = await jiraCall(
      saved,
      "GET",
      `${jiraApi(saved)}/issue/${encodeURIComponent(incident.jira_key)}/transitions`,
    );
    const target = (data.transitions || []).find(
      (t) => t.to?.statusCategory?.key === want,
    );
    if (!target) return; // Workflow has no such transition; poll/webhook still sync.
    await jiraCall(
      saved,
      "POST",
      `${jiraApi(saved)}/issue/${encodeURIComponent(incident.jira_key)}/transitions`,
      { transition: { id: target.id } },
    );
    await one(
      "update security_incidents set jira_status=$1,jira_status_category=$2,jira_synced_at=now() where id=$3 returning id",
      target.to?.name || null,
      want,
      incident.id,
    ).catch(() => {});
    await audit(team, `Jira transition pushed · ${incident.jira_key} → ${target.to?.name || want} · incident #${incident.id}`);
  }

  // ---- Jira issue creation (deduped; advisory lock serializes creators) ----
  async function createJiraIssue(team, incidentId, user) {
    const saved = await load(team);
    if (!jiraReady(saved.jira))
      bad("Jira is not configured and enabled for this workspace", 409);
    const client = await pool.connect();
    try {
      await client.query("begin");
      const run = async (sql, ...params) => (await client.query(sql, params)).rows[0];
      await run("select pg_advisory_xact_lock(hashtext($1))", "jira-create:" + incidentId);
      const incident = await run(
        "select * from security_incidents where id=$1 and team=$2 for update",
        incidentId,
        team,
      );
      if (!incident) bad("Incident not found in this workspace", 404);
      if (incident.jira_key) {
        await client.query("commit");
        return { key: incident.jira_key, url: incident.jira_url, existing: true };
      }
      const evidence = (
        await client.query(
          `select e.summary from security_incident_events x
           join security_events e on e.id=x.event_id
           where x.incident_id=$1 order by e.id desc limit 5`,
          [incident.id],
        )
      ).rows.map((r) => r.summary);
      const payload = jiraIssuePayload(incident, saved.jira.config, { origin, evidence });
      let created;
      try {
        created = await jiraCall(saved.jira, "POST", jiraApi(saved.jira) + "/issue", payload);
      } catch (e) {
        // Some projects do not expose priority on the create screen.
        if (e.jiraStatus === 400 && /priority/i.test(e.jiraDetail || "")) {
          delete payload.fields.priority;
          created = await jiraCall(saved.jira, "POST", jiraApi(saved.jira) + "/issue", payload);
        } else throw e;
      }
      if (!created.key) bad("Jira did not return an issue key", 502);
      const url = jiraBaseUrl(saved.jira.config.base_url) + "/browse/" + created.key;
      await run(
        "update security_incidents set jira_key=$1,jira_url=$2,jira_synced_at=now(),updated_at=now() where id=$3",
        created.key,
        url,
        incident.id,
      );
      await journal(run, incident.id, user?.id ?? null, "Jira issue created", created.key + " · " + url);
      await client.query("commit");
      await audit(team, `Jira issue ${created.key} created for incident #${incident.id}`, user?.id ?? null);
      return { key: created.key, url, existing: false };
    } catch (e) {
      await client.query("rollback").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  // Apply a status action coming from Jira/Slack with the same semantics as
  // the UI: ack stamps who/when and stops escalation, resolve records the
  // resolution, reopen clears ack/escalation state. Journal + audit always.
  async function applyAction(team, incidentId, action, { person = null, label, resolution = null }) {
    const client = await pool.connect();
    try {
      await client.query("begin");
      const run = async (sql, ...params) => (await client.query(sql, params)).rows[0];
      const i = await run(
        "select * from security_incidents where id=$1 and team=$2 for update",
        incidentId,
        team,
      );
      if (!i) {
        await client.query("rollback");
        return null;
      }
      const done = ["resolved", "closed"].includes(i.status);
      let body = null;
      if (action === "acknowledge" && !done && !i.acknowledged_at) {
        await run(
          "update security_incidents set acknowledged_by=$1,acknowledged_at=now(),next_escalation_at=null,updated_at=now() where id=$2",
          person?.id ?? null,
          i.id,
        );
        body = "Acknowledged by " + label;
      } else if (action === "assign" && !done && person) {
        await run(
          "update security_incidents set assigned_to=$1,next_escalation_at=null,updated_at=now() where id=$2",
          person.id,
          i.id,
        );
        body = "Assigned to " + label;
      } else if (action === "resolve" && !done && (await run(
        "select id from incident_tasks where incident_id=$1 and status in ('pending','approved') limit 1",
        i.id,
      ))) {
        // Same guard as the UI: outstanding remediation blocks resolution.
        await client.query("rollback");
        return { incident: i, applied: false, reason: "outstanding_tasks" };
      } else if (action === "resolve" && !done) {
        await run(
          `update security_incidents set status='resolved',resolved_at=now(),
           resolution=coalesce($1,resolution),next_escalation_at=null,updated_at=now() where id=$2`,
          resolution,
          i.id,
        );
        body = "Resolved by " + label + (resolution ? " · " + resolution : "");
      } else if (action === "reopen" && done) {
        await run(
          `update security_incidents set status='open',resolved_at=null,resolution=null,
           acknowledged_by=null,acknowledged_at=null,escalation_count=0,
           last_escalated_at=null,next_escalation_at=null,updated_at=now() where id=$1`,
          i.id,
        );
        body = "Reopened by " + label;
      }
      if (body)
        await journal(
          run,
          i.id,
          person?.id ?? null,
          { acknowledge: "Acknowledged", assign: "Response updated", resolve: "Status changed", reopen: "Status changed" }[action],
          body,
        );
      await client.query("commit");
      if (body) await audit(team, `${body} · incident #${i.id}`, person?.id ?? null);
      return { incident: i, applied: !!body, body };
    } catch (e) {
      await client.query("rollback").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  // Mirror Jira comments into the journal, deduped by comment id (comments
  // Virgo pushed are pre-recorded, so their echoes land here as duplicates).
  async function mirrorJiraComments(incident, comments) {
    let added = 0;
    for (const comment of comments || []) {
      if (!comment?.id) continue;
      const text = clean(
        typeof comment.body === "string" ? comment.body : adfText(comment.body),
        1800,
      ).trim();
      if (!text) continue;
      const inserted = await one(
        "insert into incident_jira_comments(incident_id,jira_comment_id) values($1,$2) on conflict do nothing returning incident_id",
        incident.id,
        String(comment.id),
      ).catch(() => null);
      if (!inserted) continue;
      const author = clean(comment.author?.displayName || comment.author?.emailAddress || "Jira", 120);
      await one(
        "insert into incident_journal(incident_id,author,action,body) values($1,null,'Jira comment',$2) returning id",
        incident.id,
        clean(`${incident.jira_key} · ${author}: ${text}`, 2000),
      ).catch(() => {});
      added++;
    }
    return added;
  }

  // Pull Jira status + comments for a linked incident and apply the
  // conservative mapping. Used by "Sync now" and after webhook deliveries.
  async function syncJira(team, incidentId, user = null) {
    const saved = await load(team);
    if (!jiraReady(saved.jira))
      bad("Jira is not configured and enabled for this workspace", 409);
    const incident = await one(
      "select * from security_incidents where id=$1 and team=$2",
      incidentId,
      team,
    );
    if (!incident) bad("Incident not found in this workspace", 404);
    if (!incident.jira_key) bad("No Jira issue is linked to this incident yet", 409);
    const issue = await jiraCall(
      saved.jira,
      "GET",
      `${jiraApi(saved.jira)}/issue/${encodeURIComponent(incident.jira_key)}?fields=status,comment`,
    );
    const statusName = issue.fields?.status?.name || null;
    const category = issue.fields?.status?.statusCategory?.key || null;
    const action = jiraStatusAction(
      incident.jira_status_category,
      category,
      incident.status,
    );
    let applied = null;
    if (action) {
      const result = await applyAction(team, incident.id, action, {
        label: `Jira (${incident.jira_key} → ${statusName || category})`,
        resolution: action === "resolve" ? `Resolved in Jira (${incident.jira_key})` : null,
      });
      applied = result?.applied ? action : null;
    }
    const comments = await mirrorJiraComments(
      incident,
      issue.fields?.comment?.comments || [],
    );
    await one(
      "update security_incidents set jira_status=$1,jira_status_category=$2,jira_synced_at=now() where id=$3 returning id",
      statusName,
      category,
      incident.id,
    );
    await audit(
      team,
      `Jira sync · ${incident.jira_key} · status ${statusName || "unknown"}${applied ? " · incident " + applied : ""} · ${comments} new comment${comments === 1 ? "" : "s"}`,
      user?.id ?? null,
    );
    if (applied)
      incidentChanged(team, incident.id, applied === "acknowledge" ? "acknowledged" : applied === "resolve" ? "resolved" : "reopened", {
        actor: `Jira ${incident.jira_key}`,
      }).catch(() => {});
    return { key: incident.jira_key, status: statusName, category, applied, comments };
  }

  // ---------------------------------------------------------- Slack in ----
  async function slackWorkspace(slackTeamId) {
    const candidates = await rows(
      "select team from workspace_integrations where slack_secrets is not null",
    ).catch(() => []);
    const loaded = [];
    for (const { team } of candidates) {
      const saved = await load(team).catch(() => null);
      if (saved?.slack.secrets.signing_secret) loaded.push({ team, saved });
    }
    return (
      loaded.find((x) => slackTeamId && x.saved.slack.config.team_id === slackTeamId) ||
      (loaded.length === 1 ? loaded[0] : null)
    );
  }

  async function slackPerson(team, saved, slackUserId) {
    // Map by email when the Slack profile exposes one (users:read.email);
    // otherwise the caller records the Slack user id in the journal.
    try {
      const data = await slackGet(saved, "users.info", { user: slackUserId });
      const email = data.user?.profile?.email?.toLowerCase();
      const name = data.user?.profile?.real_name || data.user?.name || null;
      if (email) {
        const person = await one(
          "select id,email,role from people where " + ELIGIBLE + " and lower(email)=$2",
          team,
          email,
        );
        if (person) return { person, label: person.email, slackName: name };
      }
      return { person: null, label: name ? `${name} (Slack ${slackUserId})` : `Slack user ${slackUserId}`, slackName: name };
    } catch {
      return { person: null, label: `Slack user ${slackUserId}`, slackName: null };
    }
  }

  async function handleInteraction(payload, found) {
    const action = payload.actions?.[0];
    const incidentId = Number(action?.value);
    const kind = {
      virgo_ack: "acknowledge",
      virgo_assign_me: "assign",
      virgo_resolve: "resolve",
    }[action?.action_id];
    if (!kind || !Number.isSafeInteger(incidentId) || incidentId <= 0)
      return { text: "That button is no longer valid." };
    if (!found) return { text: "Slack is not configured for a Virgo workspace." };
    const { team, saved } = found;
    const incident = await one(
      "select * from security_incidents where id=$1 and team=$2",
      incidentId,
      team,
    );
    if (!incident) return { text: "Incident #" + incidentId + " was not found in this workspace." };
    const { person, label } = await slackPerson(team, saved.slack, payload.user?.id);
    if (kind === "assign" && !person)
      return { text: "Virgo could not match your Slack profile email to a workspace member, so it cannot assign the incident to you. Ask an admin to check your email in both systems." };
    if (kind === "resolve" && person?.role !== "admin")
      return { text: "Only a workspace administrator can resolve an incident from Slack. Acknowledge or assign it instead, or resolve it in Virgo." };
    const result = await applyAction(team, incident.id, kind, {
      person,
      label: label + " via Slack",
      resolution: kind === "resolve" ? "Resolved from Slack by " + label : null,
    });
    const fresh = await one("select * from security_incidents where id=$1", incident.id);
    const changeKind = { acknowledge: "acknowledged", assign: "assigned", resolve: "resolved" }[kind];
    if (result?.applied)
      incidentChanged(team, incident.id, changeKind, { actor: label }).catch(() => {});
    if (!result?.applied && result?.reason === "outstanding_tasks")
      return { text: "Incident #" + incident.id + " has outstanding remediation tasks. Complete or cancel them in Virgo before resolving." };
    const msg = slackIncidentMessage(changeKind, team, fresh || incident, {
      origin,
      actor: label,
    });
    return {
      replace_original: true,
      text: msg.text + (result?.applied ? "" : " (already in that state)"),
      blocks: msg.blocks,
    };
  }

  async function handleSlash(form, found) {
    const parsed = parseSlashCommand(form.text);
    if (!found)
      return { response_type: "ephemeral", text: "Slack is not configured for a Virgo workspace." };
    const { team } = found;
    if (!parsed)
      return { response_type: "ephemeral", text: "Usage: /virgo status | incidents | oncall" };
    if (parsed.command === "help")
      return { response_type: "ephemeral", text: "Usage: /virgo status | incidents | oncall" };
    if (parsed.command === "oncall") {
      const holder = await currentOnCall(team);
      return {
        response_type: "ephemeral",
        text: holder
          ? `On-call for ${team}: ${holder.email}`
          : `No on-call rotation is active for ${team}.`,
      };
    }
    if (parsed.command === "incidents") {
      const open = await rows(
        `select id,title,severity,status from security_incidents
         where team=$1 and status in ('open','triaged','awaiting_approval')
         order by case severity when 'critical' then 0 when 'high' then 1
           when 'medium' then 2 when 'low' then 3 else 4 end, id desc limit 5`,
        team,
      );
      return {
        response_type: "ephemeral",
        text: open.length
          ? open.map((i) => `${EMOJI[i.severity] || "🔵"} #${i.id} ${clean(i.title, 120)} (${i.severity}, ${i.status.replaceAll("_", " ")})`).join("\n") +
            (incidentUrl(origin) ? "\n" + incidentUrl(origin) : "")
          : `No open incidents in ${team}. 🎉`,
      };
    }
    const counts = await rows(
      `select severity,count(*)::int total from security_incidents
       where team=$1 and status in ('open','triaged','awaiting_approval')
       group by severity`,
      team,
    );
    const bySeverity = Object.fromEntries(counts.map((c) => [c.severity, c.total]));
    const total = counts.reduce((n, c) => n + c.total, 0);
    const holder = await currentOnCall(team);
    return {
      response_type: "ephemeral",
      text:
        `${team}: ${total} open incident${total === 1 ? "" : "s"}` +
        (total
          ? " (" + ["critical", "high", "medium", "low", "info"].filter((s) => bySeverity[s]).map((s) => `${bySeverity[s]} ${s}`).join(", ") + ")"
          : "") +
        (holder ? `\nOn-call: ${holder.email}` : "") +
        (incidentUrl(origin) ? "\n" + incidentUrl(origin) : ""),
    };
  }

  // ----------------------------------------------------------- Jira in ----
  async function handleJiraWebhook(team, secret, body) {
    const saved = await load(team).catch(() => null);
    const expected = saved?.jira.secrets.webhook_secret;
    const ok =
      expected &&
      secret &&
      Buffer.from(String(secret)).length === Buffer.from(expected).length &&
      timingSafeEqual(Buffer.from(String(secret)), Buffer.from(expected));
    if (!ok) bad("Invalid webhook secret", 401);
    const key = body?.issue?.key;
    if (!key || typeof key !== "string") return { ok: true, ignored: true };
    const incident = await one(
      "select * from security_incidents where team=$1 and jira_key=$2",
      team,
      key,
    );
    if (!incident) return { ok: true, ignored: true };
    if (body.webhookEvent === "comment_created" && body.comment)
      await mirrorJiraComments(incident, [body.comment]);
    // Status (and any missed comments) reconcile through the same pull path
    // as "Sync now", so webhook and poll can never disagree on mapping.
    const result = await syncJira(team, incident.id).catch(async (e) => {
      await audit(team, `Jira webhook sync failed · ${key} (${e.public ? e.message : e.name})`);
      return null;
    });
    await audit(team, `Jira webhook · ${body.webhookEvent || "event"} · ${key} · incident #${incident.id}`);
    return { ok: true, applied: result?.applied || null };
  }

  // ------------------------------------------------------- admin/config ----
  function status(team, admin, saved) {
    const s = saved.slack, j = saved.jira;
    return {
      admin,
      encryption: !!key,
      slack: {
        configured: slackReady(s),
        enabled: !!s.config.enabled,
        channel_id: s.config.channel_id || "",
        channel_name: s.config.channel_name || "",
        bot_token: !!s.secrets.bot_token,
        signing_secret: !!s.secrets.signing_secret,
        team_id: s.config.team_id || null,
        interactions_url: origin ? origin.replace(/\/$/, "") + "/api/webhooks/slack/interactions" : null,
        commands_url: origin ? origin.replace(/\/$/, "") + "/api/webhooks/slack/commands" : null,
      },
      jira: {
        configured: jiraReady(j),
        enabled: !!j.config.enabled,
        base_url: j.config.base_url || "",
        email: j.config.email || "",
        project_key: j.config.project_key || "",
        issue_type: j.config.issue_type || "Task",
        cloud: j.config.cloud !== false,
        auto_create_critical: !!j.config.auto_create_critical,
        sync_comments: !!j.config.sync_comments,
        api_token: !!j.secrets.api_token,
        webhook_secret: !!j.secrets.webhook_secret,
        webhook_url: origin
          ? origin.replace(/\/$/, "") + "/api/webhooks/jira?team=" + encodeURIComponent(team)
          : null,
      },
    };
  }

  async function save(team, userId, kind, input) {
    const existing = await load(team);
    const { config, secrets } =
      kind === "slack"
        ? validateSlack(input, existing.slack.secrets, existing.slack.config)
        : validateJira(input, existing.jira.secrets);
    const hasSecrets = Object.keys(secrets).length > 0;
    if (hasSecrets && !key)
      bad("Set SETTINGS_KEY on the server to save integration secrets", 409);
    await one(
      `insert into workspace_integrations(team,${kind}_config,${kind}_secrets,${kind}_key_id,updated_by)
       values($1,$2,$3,$4,$5)
       on conflict(team) do update set ${kind}_config=excluded.${kind}_config,
         ${kind}_secrets=excluded.${kind}_secrets,${kind}_key_id=excluded.${kind}_key_id,
         updated_by=excluded.updated_by,updated_at=now()
       returning team`,
      team,
      config,
      hasSecrets ? seal(key, secrets, aad(team, kind)) : null,
      hasSecrets ? key.id : null,
      userId,
    );
    return status(team, true, await load(team));
  }

  async function testSlack(team) {
    const saved = await load(team);
    if (!saved.slack.secrets.bot_token || !saved.slack.config.channel_id)
      bad("Save the Slack bot token and channel ID first", 409);
    const auth = await slackCall(saved.slack, "auth.test", {});
    if (auth.team_id && saved.slack.config.team_id !== auth.team_id) {
      // Learn the Slack workspace id so signed callbacks route to this team.
      await one(
        `update workspace_integrations
         set slack_config=jsonb_set(slack_config,'{team_id}',$2::jsonb),updated_at=now()
         where team=$1 returning team`,
        team,
        JSON.stringify(auth.team_id),
      ).catch(() => {});
    }
    await slackCall(saved.slack, "chat.postMessage", {
      channel: saved.slack.config.channel_id,
      text: `✅ Virgo test message for workspace ${team}. Incident messages will appear in this channel.`,
    });
    return { team: auth.team || null, user: auth.user || null };
  }

  async function testJira(team) {
    const saved = await load(team);
    if (!jiraReady(saved.jira) && !(saved.jira.config.base_url && saved.jira.secrets.api_token))
      bad("Save the Jira base URL, email and API token first", 409);
    const me = await jiraCall(saved.jira, "GET", jiraApi(saved.jira) + "/myself");
    let project = null;
    if (saved.jira.config.project_key) {
      const found = await jiraCall(
        saved.jira,
        "GET",
        jiraApi(saved.jira) + "/project/" + encodeURIComponent(saved.jira.config.project_key),
      );
      project = found.name || found.key || null;
    }
    return { user: me.displayName || me.emailAddress || null, project };
  }

  async function incidentLinks(team, incidentId) {
    const incident = await one(
      "select * from security_incidents where id=$1 and team=$2",
      incidentId,
      team,
    );
    if (!incident) bad("Incident not found in this workspace", 404);
    const saved = await load(team).catch(() => null);
    return {
      slack: {
        configured: saved ? slackReady(saved.slack) : false,
        permalink: safeHttpsUrl(incident.slack_permalink),
        channel: incident.slack_channel || null,
        posted: !!incident.slack_ts,
      },
      jira: {
        configured: saved ? jiraReady(saved.jira) : false,
        key: incident.jira_key || null,
        url: safeHttpsUrl(incident.jira_url),
        status: incident.jira_status || null,
        synced_at: incident.jira_synced_at || null,
        auto_create_critical: !!saved?.jira.config.auto_create_critical,
      },
    };
  }

  return {
    load,
    status: async (team, admin) => status(team, admin, await load(team).catch(() => ({ slack: { config: {}, secrets: {} }, jira: { config: {}, secrets: {} } }))),
    save,
    testSlack,
    testJira,
    notifyEvents,
    escalate,
    incidentChanged,
    createJiraIssue,
    syncJira,
    incidentLinks,
    slackWorkspace,
    handleInteraction,
    handleSlash,
    handleJiraWebhook,
    audit,
  };
}

// --------------------------------------------------------------- routes ----

// Public callbacks. Installed before the session/origin middleware: Slack
// and Jira authenticate with their own signatures/secrets, verified here
// against the raw request body. Rate-limited like the Alertmanager webhook.
export function installSlackJiraWebhooks(app, { one, check, service }) {
  async function limited(key, max) {
    const { count } = await one(
      `insert into login_attempts values ($1, now(), 1)
       on conflict (key) do update set
         (window_start, count) = (select
           case when expired then now() else login_attempts.window_start end,
           case when expired then 1 else login_attempts.count + 1 end
           from (select login_attempts.window_start <= now() - interval '60 seconds' as expired) w)
       returning count`,
      key,
    );
    return count > max;
  }
  const raw = (req, _res, buf) => {
    req.rawBody = buf;
  };
  async function verifiedSlack(req, slackTeamId) {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    check(!(await limited("slack:" + ip, 240)), "Too many Slack deliveries. Wait one minute.", 429);
    const found = await service.slackWorkspace(slackTeamId);
    const ok =
      found &&
      verifySlackSignature(
        found.saved.slack.secrets.signing_secret,
        req.get("x-slack-request-timestamp"),
        req.rawBody,
        req.get("x-slack-signature"),
      );
    if (!ok) {
      if (!(await limited("slack-rejected:" + ip, 1)))
        await service.audit(found?.team || "unknown", "Slack callback rejected (invalid signature)");
      check(false, "Invalid Slack signature", 401);
    }
    return found;
  }

  app.post(
    "/api/webhooks/slack/interactions",
    express.urlencoded({ limit: "256kb", verify: raw }),
    async (req, res) => {
      let payload = null;
      try {
        payload = JSON.parse(req.body?.payload || "");
      } catch {}
      check(payload && typeof payload === "object", "Invalid Slack payload", 400);
      const found = await verifiedSlack(req, payload.team?.id);
      const responseUrl = (() => {
        try {
          const url = new URL(payload.response_url || "");
          const ok =
            process.env.SLACK_API_BASE ||
            (url.protocol === "https:" && url.hostname === "hooks.slack.com");
          return ok ? url.href : null;
        } catch {
          return null;
        }
      })();
      if (!responseUrl) {
        // No response_url (tests, some clients): answer inline.
        return res.json(await service.handleInteraction(payload, found));
      }
      // Slack expects an ack within 3 seconds; the message update (or an
      // ephemeral explanation) follows through response_url.
      res.status(200).end();
      const result = await service
        .handleInteraction(payload, found)
        .catch(() => ({ text: "Virgo could not apply that action. Open the incident in Virgo to check its state." }));
      await fetch(responseUrl, {
        method: "POST", redirect:"error",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          result.replace_original ? result : { response_type: "ephemeral", text: result.text },
        ),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }).catch(() => {});
    },
  );

  app.post(
    "/api/webhooks/slack/commands",
    express.urlencoded({ limit: "64kb", verify: raw }),
    async (req, res) => {
      const found = await verifiedSlack(req, req.body?.team_id);
      res.json(await service.handleSlash(req.body || {}, found));
    },
  );

  app.post(
    "/api/webhooks/jira",
    express.json({ limit: "512kb" }),
    async (req, res) => {
      const ip = req.ip || req.socket.remoteAddress || "unknown";
      check(!(await limited("jira:" + ip, 240)), "Too many Jira deliveries. Wait one minute.", 429);
      const team = typeof req.query.team === "string" ? req.query.team : "";
      check(team, "Missing workspace", 400);
      // Header only (security batch 4): a secret in the query string
      // lands in proxy/access logs and browser history, so the legacy
      // ?secret= form is refused outright, not merely deprecated.
      check(!req.query.secret,
        "Send the Jira webhook secret in the x-virgo-secret header, not the query string", 400);
      const secret = req.get("x-virgo-secret");
      res.json(await service.handleJiraWebhook(team, secret, req.body || {}));
    },
  );
}

export function installSlackJiraAdmin(app, { check, allow, event, service, one }) {
  const base = "/api/operations/integrations";
  app.get(base, allow("Operations"), async (req, res) => {
    res.json(await service.status(req.user.team, req.user.role === "admin"));
  });
  for (const kind of ["slack", "jira"]) {
    const label = kind === "slack" ? "Slack" : "Jira";
    app.post(`${base}/${kind}`, allow("Operations"), async (req, res) => {
      check(req.user.role === "admin", "Administrator access required", 403);
      const status = await service.save(req.user.team, req.user.id, kind, req.body || {});
      await event(
        req,
        "Operations",
        `Saved ${label} integration settings (${status[kind].enabled ? "enabled" : "disabled"})`,
      );
      res.json(status);
    });
    app.post(`${base}/${kind}/test`, allow("Operations"), async (req, res) => {
      check(req.user.role === "admin", "Administrator access required", 403);
      try {
        const result =
          kind === "slack"
            ? await service.testSlack(req.user.team)
            : await service.testJira(req.user.team);
        await event(req, "Operations", `Tested ${label} integration: ok`);
        res.json({ ok: true, ...result });
      } catch (e) {
        await event(req, "Operations", `Test of ${label} integration failed`);
        res.status(e.status || 502).json({
          error: e.public ? e.message : `Could not reach ${label} (${e.cause?.code || e.name})`,
        });
      }
    });
  }

  // Incident-detail actions: same eligibility as incident response.
  async function eligibleIncident(req) {
    check(/^[1-9][0-9]{0,17}$/.test(req.params.id), "Invalid incident ID", 400);
    const actor = await one(
      "select id,email,role from people where " + ELIGIBLE + " and id=$2",
      req.user.team,
      req.user.id,
    );
    check(actor, "Security access required", 403);
    return actor;
  }
  const incidentBase = "/api/security/incidents/:id/integrations";
  app.get(incidentBase, allow("Security"), async (req, res) => {
    await eligibleIncident(req);
    res.json(await service.incidentLinks(req.user.team, req.params.id));
  });
  app.post(incidentBase + "/jira/create", allow("Security"), async (req, res) => {
    const actor = await eligibleIncident(req);
    const result = await service.createJiraIssue(req.user.team, req.params.id, actor);
    await event(req, "Security", `Jira issue ${result.key} ${result.existing ? "already linked to" : "created for"} incident #${req.params.id}`);
    res.json({ ok: true, ...result });
  });
  app.post(incidentBase + "/jira/sync", allow("Security"), async (req, res) => {
    const actor = await eligibleIncident(req);
    const result = await service.syncJira(req.user.team, req.params.id, actor);
    await event(req, "Security", `Synced Jira ${result.key} for incident #${req.params.id}`);
    res.json({ ok: true, ...result });
  });
}
