import { createHmac } from "node:crypto";
import { pinnedFetch } from "./outbound-fetch.mjs";
import { loadKey, seal, open, sendMail } from "./settings.mjs";
import { escalationSettings, validateEscalation } from "./oncall.mjs";
import {
  effectiveOnCall,
  rotationSettings,
  upcomingShifts,
  validateRotation,
} from "./rotation.mjs";

// People who may own incidents in a workspace (same rule as incident
// response): admins, analysts, or anyone granted Security.
const ELIGIBLE = `team=$1 and role!='disabled' and
 (role in ('admin','analyst') or access_grants(team,id) ? 'Security')`;

// Per-workspace incident notifications for Alertmanager-created incidents:
// Telegram, a generic JSON webhook (Slack/Discord/Teams/custom) and email
// recipients sent through the deployment-wide SMTP setting. This complements
// the deployment-wide destinations in Admin (notify.mjs, high/critical only,
// polled): workspace channels fire immediately, for every severity, only for
// their own workspace. Secrets are sealed under SETTINGS_KEY and never
// returned to the browser; delivery failures are audited, never thrown into
// the webhook response.

const EMOJI = { critical: "🔴", high: "🟠", medium: "🟡", low: "🔵", info: "⚪" };
const EMAIL = /^[^\s@,<>]+@[^\s@,<>]+$/;
const CHAT = /^(-?\d{1,20}|@[A-Za-z0-9_]{5,64})$/;

function bad(message) {
  throw Object.assign(Error(message), { status: 400, public: true });
}

// HTTPS everywhere; plain HTTP only to loopback, for local receivers in dev.
export function notificationUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    bad("Webhook URL must be a URL");
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))
    bad("Webhook URL must start with https:// (http:// is allowed only for localhost)");
  if (url.username || url.password)
    bad("Put credentials in the signing secret, not in the webhook URL");
  return url.href;
}

// Split and validate a settings save. Blank secret fields keep the saved
// value; clear_<field> removes it. The on-call rotation shares the config
// column but is saved through its own route, so it is carried over from the
// stored config rather than rebuilt here. Returns { config, secrets }.
export function validateNotifications(input = {}, stored = {}, storedConfig = {}) {
  const config = {
    notify_created: input.notify_created !== false,
    notify_resolved: input.notify_resolved !== false,
    ...validateEscalation(input),
  };
  if (storedConfig?.rotation) config.rotation = storedConfig.rotation;
  const chat = typeof input.telegram_chat_id === "string" ? input.telegram_chat_id.trim() : "";
  if (chat) {
    if (!CHAT.test(chat)) bad("Telegram chat ID looks wrong (a number, or @channel)");
    config.telegram_chat_id = chat;
  }
  const emails = String(input.email_to || "")
    .split(",").map((x) => x.trim()).filter(Boolean);
  if (emails.length > 10 || emails.some((x) => !EMAIL.test(x)))
    bad("Email recipients must be up to 10 comma-separated addresses");
  if (emails.length) config.email_to = emails.join(", ");
  const secrets = { ...stored };
  for (const field of ["telegram_bot_token", "webhook_url", "webhook_signing_secret"]) {
    const raw = input[field];
    if (input["clear_" + field]) delete secrets[field];
    else if (typeof raw === "string" && raw.trim()) {
      if (raw.trim().length > 4096) bad(field + " is too long");
      secrets[field] = field === "webhook_url" ? notificationUrl(raw.trim()) : raw.trim();
    }
  }
  if (secrets.telegram_bot_token && !config.telegram_chat_id)
    bad("Telegram needs a chat ID as well as a bot token");
  return { config, secrets };
}

// onCall is the rotation holder's email when known; an incident the webhook
// auto-assigned carries its own on_call, which wins over a fresh lookup.
export function incidentMessage(kind, team, incident, alert, origin = "", onCall = null) {
  const resolved = kind === "resolved";
  const holder = incident.on_call || onCall || null;
  const title = resolved
    ? `✅ Resolved incident #${incident.id}: ${incident.title}`
    : `${EMOJI[incident.severity] || "🔵"} ${String(incident.severity).toUpperCase()} incident #${incident.id}: ${incident.title}`;
  const text = [
    `Workspace ${team} · source ${incident.source || "Alertmanager"}` +
      (alert?.name ? ` · alert ${alert.name}` : ""),
    holder ? `On-call: ${holder}` : "",
    incident.summary || "",
  ].filter(Boolean).join("\n");
  return {
    event: resolved ? "incident.resolved" : "incident.created",
    title,
    text,
    url: origin ? origin.replace(/\/$/, "") + "/#Security" : undefined,
    data: {
      incident_id: Number(incident.id),
      severity: incident.severity,
      status: resolved ? "resolved" : "open",
      source: incident.source || "Alertmanager",
      team,
      alertname: alert?.name || null,
      fingerprint: alert?.fingerprint || null,
      on_call: holder,
      assigned_to: incident.assigned_to ?? null,
    },
  };
}

export function escalationMessage(team, incident, level, origin = "", onCall = null) {
  const ageMin = Math.max(
    1,
    Math.round((Date.now() - Date.parse(incident.created_at)) / 60000),
  );
  return {
    event: "incident.escalated",
    title: `🚨 ESCALATION ${level} · unacknowledged ${String(incident.severity).toUpperCase()} incident #${incident.id}: ${incident.title}`,
    text: [
      `Workspace ${team} · source ${incident.source || "Virgo"} · open ${ageMin} min with no acknowledgement or owner`,
      onCall ? `On-call: ${onCall}` : "",
      incident.summary || "",
      "Acknowledge or assign the incident in Virgo to stop escalations.",
    ].filter(Boolean).join("\n"),
    url: origin ? origin.replace(/\/$/, "") + "/#Security" : undefined,
    data: {
      incident_id: Number(incident.id),
      severity: incident.severity,
      status: "open",
      source: incident.source || null,
      team,
      escalation_level: level,
      age_minutes: ageMin,
      on_call: onCall || null,
    },
  };
}

export function createIncidentNotifier({
  one,
  rows,
  settings,
  origin = "",
  env = process.env,
  fetchImpl = null,
  mailImpl = sendMail,
}) {
  // Multi-row reads (eligible people); fall back to one() for narrow tests.
  const all =
    rows ||
    (async (...args) => {
      const row = await one(...args);
      return row ? [row] : [];
    });
  const key = loadKey(env.SETTINGS_KEY);
  const aad = (team) => "workspace_notifications\n" + team;

  async function load(team) {
    const row = await one(
      "select config,secrets,key_id from workspace_notifications where team=$1",
      team,
    );
    if (!row) return null;
    let secrets = {};
    if (row.secrets) {
      if (!key || row.key_id !== key.id)
        throw Object.assign(
          Error("Saved notification secrets need the SETTINGS_KEY they were encrypted with"),
          { status: 409, public: true },
        );
      secrets = open(key, row.secrets, aad(team));
    }
    return { config: row.config || {}, secrets };
  }

  async function audit(team, action) {
    await one(
      "insert into audit_log(person,team,module,action) values(null,$1,'Operations',$2) returning id",
      team,
      action.slice(0, 240),
    ).catch(() => {});
  }

  async function send(channel, saved, msg) {
    const line = msg.title + (msg.text ? "\n" + msg.text : "") + (msg.url ? "\n" + msg.url : "");
    if (channel === "email") {
      const smtp = await settings?.read("smtp").catch(() => null);
      if (!smtp?.host) return "skipped (no SMTP configured)";
      const to = String(saved.config.email_to || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (!to.length) return "skipped (no recipients)";
      await mailImpl(smtp, to, msg);
      return "sent";
    }
    const [to, body, headers] =
      channel === "telegram"
        ? [
            "https://api.telegram.org/bot" +
              encodeURIComponent(saved.secrets.telegram_bot_token) + "/sendMessage",
            JSON.stringify({
              chat_id: saved.config.telegram_chat_id,
              text: line.slice(0, 4000),
              disable_web_page_preview: true,
            }),
            {},
          ]
        : [
            saved.secrets.webhook_url,
            // "text" is the Slack-compatible field; the rest is structured.
            JSON.stringify({ text: line, event: msg.event, title: msg.title, url: msg.url, data: msg.data, sent: new Date().toISOString() }),
            {},
          ];
    if (channel === "webhook" && saved.secrets.webhook_signing_secret)
      headers["x-virgo-signature"] =
        "sha256=" + createHmac("sha256", saved.secrets.webhook_signing_secret).update(body).digest("hex");
    const request = {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "VirgoAI", ...headers },
      body,
      redirect: "error",
    };
    const r = fetchImpl
      ? await fetchImpl(to, { ...request, signal: AbortSignal.timeout(10000) })
      : await pinnedFetch(to, { ...request, timeoutMs: 10000,
          maxBodyBytes: 262144, label: "Notification destination",
          env: channel === "webhook" ? env : {} });
    await r.body?.cancel();
    return "HTTP " + r.status;
  }

  const channels = (saved) => [
    ...(saved.secrets.telegram_bot_token && saved.config.telegram_chat_id ? ["telegram"] : []),
    ...(saved.secrets.webhook_url ? ["webhook"] : []),
    ...(saved.config.email_to ? ["email"] : []),
  ];

  async function eligiblePeople(team) {
    return all(
      "select id,email from people where " + ELIGIBLE + " order by email",
      team,
    );
  }

  // The rotation holder right now as { id, email }, or null when the
  // rotation is off, not started, or the holder is no longer eligible.
  // config may be passed when the caller already loaded it.
  async function currentOnCall(team, config) {
    const stored =
      config ??
      (await one(
        "select config from workspace_notifications where team=$1",
        team,
      ))?.config;
    const rotation = rotationSettings(stored || {});
    const id = rotation ? effectiveOnCall(rotation) : null;
    if (!id) return null;
    const person = await one(
      "select id,email from people where " + ELIGIBLE + " and id=$2",
      team,
      id,
    );
    return person ? { id: person.id, email: person.email } : null;
  }

  // Rotation view for Operations: settings, who may join, who holds it now
  // and the next shifts. Reads config only, so unreadable notification
  // secrets never block the roster.
  async function rotationStatus(team, admin) {
    const row = await one(
      "select config from workspace_notifications where team=$1",
      team,
    ).catch(() => null);
    const rotation = rotationSettings(row?.config || {});
    const members = await eligiblePeople(team).catch(() => []);
    const emailOf = new Map(members.map((p) => [p.id, p.email]));
    const holderId = rotation ? effectiveOnCall(rotation) : null;
    return {
      admin,
      rotation,
      members,
      current:
        holderId && emailOf.has(holderId)
          ? { id: holderId, email: emailOf.get(holderId) }
          : null,
      upcoming: rotation
        ? upcomingShifts(rotation).map((shift) => ({
            user_id: shift.user_id,
            email: emailOf.get(shift.user_id) || null,
            from: shift.from_date,
            to: shift.to_date,
            override: shift.override,
          }))
        : [],
    };
  }

  // Save the rotation into config only (jsonb_set), leaving channels and
  // sealed secrets untouched — no decrypt/re-seal round trip.
  async function saveRotation(team, userId, input) {
    const members = await eligiblePeople(team);
    const rotation = validateRotation(
      input,
      new Set(members.map((p) => p.id)),
    );
    await one(
      `insert into workspace_notifications(team,config,updated_by)
       values($1,jsonb_build_object('rotation',$2::jsonb),$3)
       on conflict(team) do update set
         config=jsonb_set(coalesce(workspace_notifications.config,'{}'::jsonb),
                          '{rotation}',$2::jsonb),
         updated_by=excluded.updated_by,updated_at=now()
       returning team`,
      team,
      JSON.stringify(rotation),
      userId,
    );
    return rotation;
  }

  // Fire-and-forget from the webhook: bounded, audited, never throws.
  async function notify(team, events) {
    if (!events?.length) return;
    let saved;
    try {
      saved = await load(team);
    } catch {
      await audit(team, "Incident notification failed (secrets unreadable)");
      return;
    }
    if (!saved || !channels(saved).length) return;
    // Naming the holder is best-effort: a lookup failure omits the line.
    const holder = await currentOnCall(team, saved.config).catch(() => null);
    for (const { kind, incident, alert } of events) {
      if (kind === "created" && saved.config.notify_created === false) continue;
      if (kind === "resolved" && saved.config.notify_resolved === false) continue;
      const msg = incidentMessage(kind, team, incident, alert, origin, holder?.email);
      const results = await Promise.all(
        channels(saved).map(async (channel) => {
          try {
            return `${channel} ${await send(channel, saved, msg)}`;
          } catch (e) {
            return `${channel} failed (${e.cause?.code || e.name})`;
          }
        }),
      );
      await audit(
        team,
        `Incident notification · ${kind} #${incident.id} · ${results.join(" · ")}`,
      );
    }
  }

  // On-call escalation reuses the same channels, regardless of the
  // created/resolved toggles. Audited, never throws.
  async function escalate(team, incident, level) {
    let saved;
    try {
      saved = await load(team);
    } catch {
      await audit(team, `Incident escalation failed #${incident.id} (secrets unreadable)`);
      return;
    }
    if (!saved || !channels(saved).length) {
      await audit(team, `Incident escalation ${level} #${incident.id} · no channels configured`);
      return;
    }
    const holder = await currentOnCall(team, saved.config).catch(() => null);
    const msg = escalationMessage(team, incident, level, origin, holder?.email);
    const results = await Promise.all(
      channels(saved).map(async (channel) => {
        try {
          return `${channel} ${await send(channel, saved, msg)}`;
        } catch (e) {
          return `${channel} failed (${e.cause?.code || e.name})`;
        }
      }),
    );
    await audit(team, `Incident escalation ${level} #${incident.id} · ${results.join(" · ")}`);
  }

  async function status(team, admin) {
    const saved = await load(team).catch(() => null);
    const smtp = await settings?.read("smtp").catch(() => null);
    return {
      admin,
      encryption: !!key,
      escalation: escalationSettings(saved?.config),
      notify_created: saved?.config.notify_created !== false,
      notify_resolved: saved?.config.notify_resolved !== false,
      telegram: {
        configured: !!(saved?.secrets.telegram_bot_token && saved?.config.telegram_chat_id),
        chat_id: saved?.config.telegram_chat_id || "",
      },
      webhook: {
        configured: !!saved?.secrets.webhook_url,
        signing: !!saved?.secrets.webhook_signing_secret,
      },
      email: {
        configured: !!saved?.config.email_to,
        to: saved?.config.email_to || "",
        smtp: !!smtp?.host,
      },
    };
  }

  async function save(team, userId, input) {
    const existing = await load(team);
    const { config, secrets } = validateNotifications(
      input,
      existing?.secrets || {},
      existing?.config || {},
    );
    const hasSecrets = Object.keys(secrets).length > 0;
    if (hasSecrets && !key)
      throw Object.assign(
        Error("Set SETTINGS_KEY on the server to save notification secrets"),
        { status: 409, public: true },
      );
    await one(
      `insert into workspace_notifications(team,config,secrets,key_id,updated_by) values($1,$2,$3,$4,$5)
       on conflict(team) do update set config=excluded.config,secrets=excluded.secrets,
         key_id=excluded.key_id,updated_by=excluded.updated_by,updated_at=now()
       returning team`,
      team,
      config,
      hasSecrets ? seal(key, secrets, aad(team)) : null,
      hasSecrets ? key.id : null,
      userId,
    );
    return channels({ config, secrets });
  }

  async function test(team, channel) {
    const saved = await load(team);
    if (!saved || !channels(saved).includes(channel))
      throw Object.assign(Error("Save this channel first"), { status: 409, public: true });
    const msg = {
      event: "virgo.test",
      title: "Test notification",
      text: `Virgo AI test notification for workspace ${team}.`,
      url: origin ? origin.replace(/\/$/, "") + "/#Operations" : undefined,
      data: { team },
    };
    const result = await send(channel, saved, msg);
    if (/^HTTP [^2]/.test(result) || result.startsWith("skipped"))
      throw Object.assign(Error("Destination answered " + result), { status: 502, public: true });
    return result;
  }

  return {
    notify,
    escalate,
    status,
    save,
    test,
    rotationStatus,
    saveRotation,
    currentOnCall,
  };
}

export function installNotificationAdmin(app, { check, allow, event, notifier }) {
  const base = "/api/operations/notifications";
  // On-call rotation: Operations users see the roster; admins edit it.
  app.get("/api/operations/oncall", allow("Operations"), async (req, res) => {
    res.json(await notifier.rotationStatus(req.user.team, req.user.role === "admin"));
  });
  app.post("/api/operations/oncall", allow("Operations"), async (req, res) => {
    check(req.user.role === "admin", "Administrator access required", 403);
    const rotation = await notifier.saveRotation(
      req.user.team,
      req.user.id,
      req.body || {},
    );
    await event(
      req,
      "Operations",
      rotation.enabled
        ? `Saved on-call rotation (${rotation.period}, ${rotation.members.length} member${rotation.members.length === 1 ? "" : "s"}${rotation.auto_assign ? ", auto-assign" : ""})`
        : "Saved on-call rotation (disabled)",
    );
    res.json(
      await notifier.rotationStatus(req.user.team, req.user.role === "admin"),
    );
  });
  app.get(base, allow("Operations"), async (req, res) => {
    res.json(await notifier.status(req.user.team, req.user.role === "admin"));
  });
  app.post(base, allow("Operations"), async (req, res) => {
    check(req.user.role === "admin", "Administrator access required", 403);
    const channels = await notifier.save(req.user.team, req.user.id, req.body || {});
    await event(
      req,
      "Operations",
      "Saved incident notification settings" +
        (channels.length ? " (" + channels.join(", ") + ")" : " (no channels)"),
    );
    res.json({ ok: true, channels });
  });
  app.post(base + "/test", allow("Operations"), async (req, res) => {
    check(req.user.role === "admin", "Administrator access required", 403);
    const channel = req.body?.channel;
    check(["telegram", "webhook", "email"].includes(channel), "Invalid channel", 400);
    try {
      const result = await notifier.test(req.user.team, channel);
      await event(req, "Operations", `Tested incident notification ${channel}: ${result}`);
      res.json({ ok: true, channel, result });
    } catch (e) {
      await event(req, "Operations", `Test of incident notification ${channel} failed`);
      // Never echo the destination's error text: it can contain the secret URL.
      res.status(e.status || 502).json({
        error: e.public ? e.message : "Could not reach the destination (" + (e.cause?.code || e.name) + ")",
      });
    }
  });
}
