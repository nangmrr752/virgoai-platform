import { fmtDate } from "./format.js";
import React, { useState, useEffect } from "react";
import { RefreshCw, ExternalLink, Sparkles, Activity, Copy, BellRing, CalendarClock, ArrowUp, ArrowDown, X, Plus, Gauge, Globe } from "lucide-react";
import "./monitoring.css";
import { SlackJiraCards } from "./slack-jira.jsx";

const fmt = (n) =>
  n == null ? "—" : n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const stamp = (t) =>
  fmtDate(t * 1000);
function summarize(metric) {
  const samples = metric.values?.filter((v) => v !== null) || [];
  return {
    current: metric.values?.at(-1),
    peak: samples.length ? Math.max(...samples) : null,
    avg: samples.length
      ? samples.reduce((a, b) => a + b, 0) / samples.length
      : null,
    count: samples.length,
  };
}
function Trend({ metric }) {
  const { current, peak, avg, count } = summarize(metric);
  const max = Math.max(peak || 0, metric.unit === "%" ? 100 : 0.01);
  const high = metric.unit === "%" && current >= 85;
  const path = metric.values
    ?.map((v, i, all) =>
      v == null
        ? ""
        : (all[i - 1] == null ? "M" : "L") +
          i * 4 +
          "," +
          (54 - (v / max) * 50) +
          "h0.1",
    )
    .join(" ");
  return (
    <div className={"card monitor-chart" + (high ? " high" : "")}>
      <small>{metric.label}</small>
      <div>
        <strong>{fmt(current)}</strong> {metric.unit}
      </div>
      {count ? (
        <>
          <svg
            role="img"
            aria-label={metric.label + " trend, " + count + " samples"}
            viewBox="0 0 241 58"
            preserveAspectRatio="none"
          >
            <path
              d="M0 4H241 M0 29H241 M0 54H241"
              stroke="var(--line)"
              strokeDasharray="3 3"
            />
            <path
              d={path}
              stroke="currentColor"
              fill="none"
              strokeLinecap="round"
              strokeWidth="2.4"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <small>
            Avg&nbsp;{fmt(avg)}{" "}
            <span className="monitor-peak">Peak&nbsp;{fmt(peak)}</span>
            {count < 61 ? " · " + count + "/61" : ""}
          </small>
        </>
      ) : (
        <p>{metric.values ? "No samples" : "Query unavailable"}</p>
      )}
    </div>
  );
}
function summary(data, source) {
  const alerts = data.alerts;
  return [
    source +
      " · " +
      new Date(data.start * 1000).toISOString() +
      " – " +
      new Date(data.end * 1000).toISOString(),
    ...data.series.map((m) => {
      const { current, peak, avg, count } = summarize(m);
      return (
        m.label +
        " (" +
        m.unit +
        "): current " +
        fmt(current) +
        ", average " +
        fmt(avg) +
        ", peak " +
        fmt(peak) +
        ", samples " +
        count +
        "/61"
      );
    }),
    alerts
      ? alerts.firing +
        " firing, " +
        (alerts.total - alerts.firing) +
        " pending. Up to 20 alerts included."
      : "Alert data unavailable",
    ...(alerts?.items || [])
      .slice(0, 20)
      .map((a) => [a.state, a.name, a.severity, a.instance, a.since].join(" ")),
  ]
    .join("\n")
    .slice(0, 16000);
}
function Investigation({ api, model, initial }) {
  const [text, edit] = useState(initial),
    [result, set] = useState(null),
    [busy, lock] = useState(false),
    [error, warn] = useState("");
  async function analyze() {
    lock(true);
    warn("");
    set(null);
    try {
      set(await api("operations/analyze", { text, context: "monitoring" }));
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="card stack">
      <h2>Investigate with AI</h2>
      <label>
        Review the snapshot before sharing
        <textarea
          rows={8}
          maxLength={16000}
          value={text}
          disabled={busy}
          onChange={(e) => {
            edit(e.target.value);
            set(null);
          }}
        />
      </label>
      <small>
        Remove sensitive details. Only this excerpt goes to {model}. The model
        cannot run actions.
      </small>
      <button
        disabled={busy || !text.trim()}
        className="primary"
        onClick={analyze}
      >
        <Sparkles />
        {busy ? "Analyzing…" : "Analyze snapshot"}
      </button>
      {error && <span role="alert">{error}</span>}
      {result && <pre>{result.answer}</pre>}
    </div>
  );
}
function AlertIncident({ api, source, alert, openIncident }) {
  const [incident, link] = useState(alert.incident),
    [busy, lock] = useState(false),
    [error, warn] = useState("");
  if (incident)
    return (
      <button onClick={() => openIncident(incident.id)}>
        Incident #{incident.id} · {incident.status.replaceAll("_", " ")}
      </button>
    );
  if (alert.state !== "firing" || !Number.isFinite(Date.parse(alert.since)))
    return null;
  async function create() {
    const notify = ["critical", "high"].includes(alert.incidentSeverity)
      ? " Configured incident notifications may be sent."
      : "";
    if (
      !confirm(
        "Create a " +
          alert.incidentSeverity +
          " severity incident for " +
          alert.name +
          " in Security? This records the connection, instance, severity and start time." +
          notify,
      )
    )
      return;
    lock(true);
    warn("");
    try {
      link(
        await api(
          "operations/prometheus/incident?connection=" +
            encodeURIComponent(source),
          { key: alert.key },
        ),
      );
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <button onClick={create} disabled={busy}>
        {busy ? "Verifying…" : "Create incident"}
      </button>
      {error && <small role="alert">{error}</small>}
    </>
  );
}
function Snapshot({ api, source, hours, model, openIncident }) {
  const [data, set] = useState(null),
    [error, warn] = useState(""),
    [review, show] = useState(false);
  useEffect(() => {
    api(
      "operations/prometheus?connection=" +
        encodeURIComponent(source) +
        "&hours=" +
        hours,
    )
      .then(set)
      .catch((e) => warn(e.message));
  }, []);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p role="status">Reading metrics…</p>;
  const { alerts, series } = data;
  const pressure = series.filter(
    (m) => m.unit === "%" && summarize(m).avg >= 85,
  );
  return (
    <>
      <div className="monitor-summary">
        <small>
          {stamp(data.start)} – {stamp(data.end)}
        </small>
        <strong className={alerts?.firing ? "ops-warn" : ""}>
          {alerts
            ? alerts.firing +
              " firing · " +
              (alerts.total - alerts.firing) +
              " pending"
            : "Alerts unavailable"}
        </strong>
      </div>
      <div className="monitor-charts">
        {series.map((m) => (
          <Trend key={m.label} metric={m} />
        ))}
      </div>
      {pressure.length > 0 && (
        <div className="card stack">
          <strong>Capacity review</strong>
          {pressure.map((m) => (
            <p key={m.label}>
              {m.label} averaged {fmt(summarize(m).avg)}% across available
              samples.{" "}
              {m.label === "CPU busy"
                ? "Check per-node saturation and workload requests before adding cores."
                : m.label === "Memory used"
                  ? "Review working sets and eviction events before increasing memory."
                  : "Identify the affected mount and check growth and retention before expanding storage."}
            </p>
          ))}
        </div>
      )}
      <section className="card stack">
        <div className="row wrap">
          <h2>Active alerts</h2>
          <button
            className="right"
            aria-expanded={review}
            onClick={() => show(!review)}
          >
            <Sparkles />
            {review ? "Close review" : "Investigate with AI"}
          </button>
        </div>
        {review && (
          <Investigation
            api={api}
            model={model}
            initial={summary(data, source)}
          />
        )}
        {!alerts ? (
          <p>Check access to Prometheus alerts.</p>
        ) : !alerts.total ? (
          <p>No pending or firing alerts.</p>
        ) : (
          <>
            {alerts.total > 50 && (
              <small>Showing 50 of {alerts.total} alerts</small>
            )}
            {alerts.items.map((a, i) => (
              <div key={i} className="monitor-alert">
                <b className={a.state === "firing" ? "ops-warn" : ""}>
                  {a.state}
                </b>
                <div>
                  <strong>{a.name}</strong>
                  <small>{a.instance}</small>
                </div>
                <small>
                  {a.severity}{" "}
                  {a.since && " · since " + fmtDate(a.since)}
                </small>
                {openIncident && (
                  <AlertIncident
                    api={api}
                    source={source}
                    alert={a}
                    openIncident={openIncident}
                  />
                )}
              </div>
            ))}
          </>
        )}
      </section>
    </>
  );
}
function Dashboards({ source, api }) {
  const [list, set] = useState(null),
    [error, warn] = useState(""),
    [query, filter] = useState("");
  useEffect(() => {
    api("operations/grafana?connection=" + encodeURIComponent(source))
      .then(set)
      .catch((e) => warn(e.message));
  }, []);
  const visible = list?.filter((d) =>
    d.title.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <section className="card stack">
      <h2>Grafana dashboards</h2>
      {error ? (
        <span role="alert">{error}</span>
      ) : !list ? (
        <small>Loading dashboards…</small>
      ) : (
        <>
          <input
            aria-label="Find dashboard"
            placeholder="Find a dashboard"
            type="search"
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
          <small>
            Showing {visible.length} of {list.length} loaded · Up to 100
            dashboards · Opens in Grafana
          </small>
          <div className="link-grid">
          {visible.map((d) => (
            <a
              className="row"
              key={d.href}
              href={d.href}
              target="_blank"
              rel="noopener noreferrer"
            >
              {d.title}
              <ExternalLink size={16} />
            </a>
          ))}
          </div>
        </>
      )}
    </section>
  );
}
function AlertmanagerCard({ api }) {
  const [status, setStatus] = useState(null),
    [token, setToken] = useState(""),
    [busy, lock] = useState(false),
    [copied, setCopied] = useState(""),
    [error, warn] = useState("");
  async function load() {
    try {
      setStatus(await api("operations/alertmanager"));
    } catch (e) {
      warn(e.message);
    }
  }
  useEffect(() => {
    load();
  }, []);
  async function act(action) {
    const prompts = {
      rotate:
        "Rotate the Alertmanager webhook token? The current token stops working immediately; update alertmanager.yml with the new one.",
      revoke:
        "Revoke the Alertmanager webhook token? Alertmanager deliveries will be rejected until a new token is generated.",
    };
    if (prompts[action] && !confirm(prompts[action])) return;
    lock(true);
    warn("");
    try {
      const result = await api("operations/alertmanager", { action });
      setToken(result.token || "");
      await load();
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  function copy(label, text) {
    navigator.clipboard?.writeText(text);
    setCopied(label);
  }
  if (!status && !error) return null;
  const snippet = status
    ? [
        "receivers:",
        "  - name: virgo",
        "    webhook_configs:",
        "      - url: " + status.endpoint,
        "        send_resolved: true",
        "        http_config:",
        "          authorization:",
        "            type: Bearer",
        "            credentials: <paste token here>",
      ].join("\n")
    : "";
  return (
    <section className="card stack monitor-webhook">
      <div className="row wrap">
        <h2>
          <BellRing /> Alertmanager webhook
        </h2>
        {status && (
          <small className="right">
            {status.configured
              ? "Configured" +
                (status.last_used_at
                  ? " · last delivery " +
                    fmtDate(status.last_used_at)
                  : " · no deliveries yet")
              : "Not configured"}
          </small>
        )}
      </div>
      <p>
        Firing alerts create Security incidents automatically — no need to open
        this dashboard. Repeat deliveries update the open incident instead of
        duplicating it, and a resolved alert auto-resolves its incident while
        it is still unassigned.
      </p>
      {error && <span role="alert">{error}</span>}
      {token && (
        <div className="monitor-token">
          <strong>Copy this token now. It is shown once.</strong>
          <pre>{token}</pre>
          <div className="row wrap">
            <button onClick={() => copy("token", token)}>
              <Copy /> {copied === "token" ? "Copied" : "Copy token"}
            </button>
            <button onClick={() => setToken("")}>Dismiss</button>
          </div>
        </div>
      )}
      {status?.admin && (
        <div className="row wrap">
          {!status.configured ? (
            <button
              className="primary"
              disabled={busy}
              onClick={() => act("generate")}
            >
              Generate token
            </button>
          ) : (
            <>
              <button disabled={busy} onClick={() => act("rotate")}>
                Rotate token
              </button>
              <button disabled={busy} onClick={() => act("revoke")}>
                Revoke token
              </button>
            </>
          )}
        </div>
      )}
      {status && !status.admin && (
        <small>
          A workspace administrator manages the webhook token.
        </small>
      )}
      {status && (
        <details>
          <summary>alertmanager.yml receiver</summary>
          <pre>{snippet}</pre>
          <button onClick={() => copy("snippet", snippet)}>
            <Copy /> {copied === "snippet" ? "Copied" : "Copy snippet"}
          </button>
        </details>
      )}
    </section>
  );
}

function NotificationsCard({ api }) {
  const [status, setStatus] = useState(null),
    [form, setForm] = useState({}),
    [busy, lock] = useState(false),
    [note, setNote] = useState(""),
    [error, warn] = useState("");
  async function load() {
    try {
      const next = await api("operations/notifications");
      setStatus(next);
      setForm({
        telegram_chat_id: next.telegram.chat_id,
        email_to: next.email.to,
        notify_created: next.notify_created,
        notify_resolved: next.notify_resolved,
        escalation_enabled: next.escalation?.enabled || false,
        escalation_timeout_minutes: next.escalation?.timeoutMinutes || 15,
        escalation_max: next.escalation?.max || 5,
      });
    } catch (e) {
      warn(e.message);
    }
  }
  useEffect(() => {
    load();
  }, []);
  const set = (name) => (e) =>
    setForm({ ...form, [name]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  async function save() {
    lock(true);
    warn("");
    setNote("");
    try {
      const result = await api("operations/notifications", form);
      setNote(
        result.channels.length
          ? "Saved. Active channels: " + result.channels.join(", ") + "."
          : "Saved. No channels configured yet.",
      );
      await load();
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  async function remove(channel) {
    const clears = {
      telegram: { clear_telegram_bot_token: true, telegram_chat_id: "" },
      webhook: { clear_webhook_url: true, clear_webhook_signing_secret: true },
      email: { email_to: "" },
    }[channel];
    lock(true);
    warn("");
    try {
      await api("operations/notifications", { ...form, ...clears });
      setNote("Removed " + channel + " notifications.");
      await load();
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  async function test(channel) {
    lock(true);
    warn("");
    setNote("");
    try {
      const result = await api("operations/notifications/test", { channel });
      setNote("Test sent via " + channel + " (" + result.result + ").");
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  if (!status && !error) return null;
  const channel = (name, label, configured) => (
    <div className="row wrap">
      <strong>{label}</strong>
      <small>{configured ? "Configured" : "Not configured"}</small>
      {status?.admin && (
        <>
          <button disabled={busy || !configured} onClick={() => test(name)}>
            Send test
          </button>
          <button disabled={busy || !configured} onClick={() => remove(name)}>
            Remove
          </button>
        </>
      )}
    </div>
  );
  return (
    <section className="card stack monitor-webhook">
      <h2>
        <BellRing /> Incident notifications
      </h2>
      <p>
        When Alertmanager creates an incident in this workspace, notify your
        team right away — Telegram, a webhook (Slack, Discord, Teams or your
        own receiver), or email. Repeat deliveries do not re-notify.
      </p>
      {error && <span role="alert">{error}</span>}
      {note && <small>{note}</small>}
      {status && !status.encryption && (
        <small>
          Set SETTINGS_KEY on the server before saving bot tokens or webhook
          URLs; they are stored encrypted and never shown again.
        </small>
      )}
      {status && (
        <>
          {channel("telegram", "Telegram", status.telegram.configured)}
          {channel("webhook", "Webhook", status.webhook.configured)}
          {channel("email", "Email", status.email.configured)}
          {!status.email.smtp && (
            <small>
              Email needs the deployment SMTP setting (Admin → Notifications);
              recipients below are used once it is configured.
            </small>
          )}
        </>
      )}
      {status?.admin ? (
        <>
          <div className="monitor-notify-grid">
            <label>
              Telegram bot token
              <input
                type="password"
                autoComplete="off"
                placeholder={status.telegram.configured ? "Saved — leave blank to keep" : "From @BotFather"}
                value={form.telegram_bot_token || ""}
                onChange={set("telegram_bot_token")}
              />
            </label>
            <label>
              Telegram chat ID
              <input
                placeholder="-1001234567890 or @channel"
                value={form.telegram_chat_id || ""}
                onChange={set("telegram_chat_id")}
              />
            </label>
            <label>
              Webhook URL
              <input
                type="password"
                autoComplete="off"
                placeholder={status.webhook.configured ? "Saved — leave blank to keep" : "https://hooks.slack.com/…"}
                value={form.webhook_url || ""}
                onChange={set("webhook_url")}
              />
            </label>
            <label>
              Webhook signing secret (optional)
              <input
                type="password"
                autoComplete="off"
                placeholder={status.webhook.signing ? "Saved — leave blank to keep" : "HMAC-SHA256 header"}
                value={form.webhook_signing_secret || ""}
                onChange={set("webhook_signing_secret")}
              />
            </label>
            <label>
              Email recipients
              <input
                placeholder="oncall@example.org, secops@example.org"
                value={form.email_to || ""}
                onChange={set("email_to")}
              />
            </label>
          </div>
          <div className="row wrap">
            <label>
              <input type="checkbox" checked={form.notify_created !== false} onChange={set("notify_created")} />{" "}
              Notify on new incident
            </label>
            <label>
              <input type="checkbox" checked={form.notify_resolved !== false} onChange={set("notify_resolved")} />{" "}
              Notify on auto-resolve
            </label>
            <button className="primary" disabled={busy} onClick={save}>
              Save notifications
            </button>
          </div>
          <h3>On-call escalation</h3>
          <p>
            If an incident stays unacknowledged and unassigned, re-notify the
            channels above every ack timeout, up to the cap. Acknowledging or
            assigning the incident in Security stops escalation.
          </p>
          <div className="row wrap">
            <label>
              <input type="checkbox" checked={!!form.escalation_enabled} onChange={set("escalation_enabled")} />{" "}
              Escalate unacknowledged incidents
            </label>
            <label>
              Ack timeout (minutes)
              <input type="number" min="1" max="1440" value={form.escalation_timeout_minutes ?? 15} onChange={set("escalation_timeout_minutes")} />
            </label>
            <label>
              Max escalations
              <input type="number" min="1" max="20" value={form.escalation_max ?? 5} onChange={set("escalation_max")} />
            </label>
          </div>
          <small>
            Bot tokens and webhook URLs are encrypted at rest and never
            displayed again; leave them blank to keep the saved value.
          </small>
        </>
      ) : (
        status && (
          <small>
            A workspace administrator manages notification channels.
            {status.escalation?.enabled &&
              ` On-call escalation is on: every ${status.escalation.timeoutMinutes} min, up to ${status.escalation.max} times.`}
          </small>
        )
      )}
    </section>
  );
}
function RotationCard({ api }) {
  const [status, setStatus] = useState(null),
    [form, setForm] = useState(null),
    [addId, setAddId] = useState(""),
    [busy, lock] = useState(false),
    [note, setNote] = useState(""),
    [error, warn] = useState("");
  const today = () => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10);
  };
  function apply(next) {
    setStatus(next);
    const rotation = next.rotation;
    setForm({
      enabled: !!rotation?.enabled,
      auto_assign: !!rotation?.auto_assign,
      period: rotation?.period || "weekly",
      start_date: rotation?.start_date || today(),
      timezone:
        rotation?.timezone ||
        Intl.DateTimeFormat().resolvedOptions().timeZone ||
        "UTC",
      members: rotation?.members || [],
      overrides: rotation?.overrides || [],
    });
  }
  async function load() {
    try {
      apply(await api("operations/oncall"));
    } catch (e) {
      warn(e.message);
    }
  }
  useEffect(() => {
    load();
  }, []);
  async function save() {
    lock(true);
    warn("");
    setNote("");
    try {
      apply(await api("operations/oncall", form));
      setNote("Rotation saved.");
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  if (!status && !error) return null;
  const emailOf = (id) =>
    status?.members.find((p) => p.id === id)?.email || "#" + id + " (not eligible)";
  const move = (index, delta) => {
    const members = [...form.members];
    const [id] = members.splice(index, 1);
    members.splice(index + delta, 0, id);
    setForm({ ...form, members });
  };
  const setOverride = (index, field, value) =>
    setForm({
      ...form,
      overrides: form.overrides.map((entry, i) =>
        i === index
          ? { ...entry, [field]: field === "user_id" ? Number(value) : value }
          : entry,
      ),
    });
  return (
    <section className="card stack monitor-webhook">
      <h2>
        <CalendarClock /> On-call rotation
      </h2>
      <p>
        One roster for this workspace: members take turns daily or weekly,
        handing over at local midnight. Incident notifications name the
        current holder, and date overrides cover swaps and holidays.
      </p>
      {error && <span role="alert">{error}</span>}
      {note && <small>{note}</small>}
      {status && (
        <div className="row wrap">
          <span className="monitor-oncall-chip">
            {status.current
              ? "On-call now: " + status.current.email
              : status.rotation?.enabled
                ? "No one on-call right now"
                : "Rotation is off"}
          </span>
          {status.rotation?.enabled && (
            <small>
              {status.rotation.period} · {status.rotation.timezone}
              {status.rotation.auto_assign ? " · auto-assign on" : ""}
            </small>
          )}
        </div>
      )}
      {status?.upcoming?.length > 0 && (
        <ul className="monitor-rotation-list">
          {status.upcoming.map((shift, i) => (
            <li key={i}>
              <strong>{shift.email || "#" + shift.user_id}</strong>{" "}
              <small>
                {shift.from} → {shift.to}
                {shift.override ? " · override" : ""}
              </small>
            </li>
          ))}
        </ul>
      )}
      {status?.admin && form ? (
        <>
          <div className="row wrap">
            <label>
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
              />{" "}
              Rotation enabled
            </label>
            <label>
              <input
                type="checkbox"
                checked={form.auto_assign}
                onChange={(e) => setForm({ ...form, auto_assign: e.target.checked })}
              />{" "}
              Auto-assign new Alertmanager incidents to the holder
            </label>
          </div>
          <small>
            With auto-assign on, new incidents are owned from the start, so
            escalation will not fire for them and they will not auto-resolve
            when the alert clears — the owner closes them.
          </small>
          <div className="monitor-notify-grid">
            <label>
              Period
              <select
                value={form.period}
                onChange={(e) => setForm({ ...form, period: e.target.value })}
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
              </select>
            </label>
            <label>
              Start date
              <input
                type="date"
                value={form.start_date}
                onChange={(e) => setForm({ ...form, start_date: e.target.value })}
              />
            </label>
            <label>
              Timezone
              <input
                placeholder="Asia/Phnom_Penh"
                value={form.timezone}
                onChange={(e) => setForm({ ...form, timezone: e.target.value })}
              />
            </label>
          </div>
          <h3>Members (in order)</h3>
          {form.members.length ? (
            <ol className="monitor-rotation-list">
              {form.members.map((id, i) => (
                <li key={id} className="row wrap">
                  <span>
                    {i + 1}. {emailOf(id)}
                  </span>
                  <button
                    disabled={busy || i === 0}
                    aria-label={"Move " + emailOf(id) + " earlier"}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    disabled={busy || i === form.members.length - 1}
                    aria-label={"Move " + emailOf(id) + " later"}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown />
                  </button>
                  <button
                    disabled={busy}
                    aria-label={"Remove " + emailOf(id)}
                    onClick={() =>
                      setForm({
                        ...form,
                        members: form.members.filter((m) => m !== id),
                      })
                    }
                  >
                    <X />
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <small>
              No members yet. Eligible members are admins, analysts and people
              granted Security.
            </small>
          )}
          <div className="row wrap">
            <label>
              Add member
              <select value={addId} onChange={(e) => setAddId(e.target.value)}>
                <option value="">Choose a person…</option>
                {status.members
                  .filter((p) => !form.members.includes(p.id))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.email}
                    </option>
                  ))}
              </select>
            </label>
            <button
              disabled={busy || !addId}
              onClick={() => {
                setForm({ ...form, members: [...form.members, Number(addId)] });
                setAddId("");
              }}
            >
              <Plus /> Add
            </button>
          </div>
          <h3>Date overrides</h3>
          {form.overrides.length ? (
            <ul className="monitor-rotation-list">
              {form.overrides.map((entry, i) => (
                <li key={i} className="row wrap">
                  <select
                    aria-label="Override person"
                    value={entry.user_id}
                    onChange={(e) => setOverride(i, "user_id", e.target.value)}
                  >
                    {status.members.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.email}
                      </option>
                    ))}
                    {!status.members.some((p) => p.id === entry.user_id) && (
                      <option value={entry.user_id}>{emailOf(entry.user_id)}</option>
                    )}
                  </select>
                  <input
                    type="date"
                    aria-label="Override from"
                    value={entry.from}
                    onChange={(e) => setOverride(i, "from", e.target.value)}
                  />
                  <input
                    type="date"
                    aria-label="Override to"
                    value={entry.to}
                    onChange={(e) => setOverride(i, "to", e.target.value)}
                  />
                  <button
                    disabled={busy}
                    aria-label="Remove override"
                    onClick={() =>
                      setForm({
                        ...form,
                        overrides: form.overrides.filter((_, j) => j !== i),
                      })
                    }
                  >
                    <X />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <small>No overrides. The last override covering a date wins.</small>
          )}
          <div className="row wrap">
            <button
              disabled={busy || !status.members.length}
              onClick={() =>
                setForm({
                  ...form,
                  overrides: [
                    ...form.overrides,
                    {
                      user_id: form.members[0] || status.members[0]?.id,
                      from: today(),
                      to: today(),
                    },
                  ],
                })
              }
            >
              <Plus /> Add override
            </button>
            <button className="primary" disabled={busy} onClick={save}>
              Save rotation
            </button>
          </div>
        </>
      ) : (
        status && <small>A workspace administrator manages the rotation.</small>
      )}
    </section>
  );
}
function SloSparkline({ trend }) {
  const points = (trend || []).filter((s) => s.budget_remaining != null);
  if (points.length < 2) return null;
  const values = points.map((s) => Math.max(-20, Math.min(100, s.budget_remaining)));
  const path = values
    .map(
      (v, i) =>
        (i ? "L" : "M") +
        ((i / (values.length - 1)) * 238 + 1).toFixed(1) +
        "," +
        (34 - ((v + 20) / 120) * 30).toFixed(1),
    )
    .join(" ");
  return (
    <svg
      className="slo-spark"
      role="img"
      aria-label={"Error budget trend, " + points.length + " snapshots"}
      viewBox="0 0 240 38"
      preserveAspectRatio="none"
    >
      <path d="M0 29H240" stroke="var(--line)" strokeDasharray="3 3" />
      <path
        d={path}
        stroke="currentColor"
        fill="none"
        strokeLinecap="round"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

const SLO_EMPTY = {
  name: "",
  service: "",
  connection: "",
  target: "99.9",
  window_days: "30",
  query: "avg_over_time(up{job=\"my-service\"}[{{window}}])",
  burn_warning: "2",
  burn_critical: "6",
  budget_low: "25",
  alert_enabled: false,
};

function SloSection({ api, openIncident }) {
  const [data, setData] = useState(null),
    [form, setForm] = useState(null),
    [busy, lock] = useState(false),
    [note, setNote] = useState(""),
    [error, warn] = useState("");
  async function load(refresh) {
    try {
      setData(await api("operations/slos" + (refresh ? "?refresh=1" : "")));
    } catch (e) {
      warn(e.message);
    }
  }
  useEffect(() => {
    load(false);
  }, []);
  const set = (name) => (e) =>
    setForm({
      ...form,
      [name]: e.target.type === "checkbox" ? e.target.checked : e.target.value,
    });
  async function save() {
    lock(true);
    warn("");
    setNote("");
    try {
      await api("operations/slos", {
        action: form.id ? "update" : "create",
        ...form,
        target: Number(form.target),
        window_days: Number(form.window_days),
        burn_warning: Number(form.burn_warning),
        burn_critical: Number(form.burn_critical),
        budget_low: Number(form.budget_low),
      });
      setForm(null);
      setNote("SLO saved.");
      await load(true);
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  async function remove(slo) {
    if (!confirm("Delete SLO " + slo.name + "? Its snapshots are deleted too."))
      return;
    lock(true);
    warn("");
    try {
      await api("operations/slos", { action: "delete", id: slo.id });
      await load(true);
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  if (!data && !error) return null;
  const pctText = (n, digits = 2) =>
    n == null ? "—" : n.toFixed(digits) + "%";
  return (
    <section className="card stack monitor-webhook">
      <div className="row wrap">
        <h2>
          <Gauge /> SLOs &amp; error budgets
        </h2>
        <span className="right row">
          <button disabled={busy} onClick={() => load(true)}>
            <RefreshCw /> Recheck
          </button>
          {data?.admin && !form && (
            <button
              className="primary"
              disabled={busy || !data.connections.length}
              onClick={() =>
                setForm({ ...SLO_EMPTY, connection: data.connections[0] || "" })
              }
            >
              <Plus /> New SLO
            </button>
          )}
        </span>
      </div>
      <details>
        <summary>How SLO queries and alerting work</summary>
        <p>Each SLO runs one PromQL ratio query (good / total, 0–1) against this
        workspace&apos;s Prometheus connection. Put <code>{"{{window}}"}</code>{" "}
        where the range belongs: Virgo substitutes the SLO window for the
        budget and 6h for the burn rate. With alerting on, a budget below its
        threshold or a critical burn rate opens one Security incident and
        notifies the workspace channels; it auto-resolves on recovery while
        unassigned.</p>
      </details>
      {error && <span role="alert">{error}</span>}
      {note && <small>{note}</small>}
      {data && !data.connections.length && (
        <small>
          Add a Prometheus connection for this workspace in Connect →
          Infrastructure first, then define SLOs against it.
        </small>
      )}
      {data && !data.slos.length && !form && data.connections.length > 0 && (
        <small>No SLOs defined yet{data.admin ? " — create the first one above." : "."}</small>
      )}
      {data?.slos.length > 0 && (
        <div className="slo-grid">
          {data.slos.map((slo) => {
            const check = slo.check;
            const budget = check.budget_remaining;
            return (
              <article key={slo.id} className={"card stack slo-card slo-" + check.status}>
                <div className="row wrap">
                  <strong>{slo.name}</strong>
                  <span className="slo-status">{check.status}</span>
                </div>
                <small>
                  {slo.service} · target {slo.target}% over {slo.window_days}d ·{" "}
                  {slo.connection}
                  {slo.alert_enabled ? " · alerting on" : ""}
                </small>
                {check.status === "error" ? (
                  <p role="alert">{check.error}</p>
                ) : (
                  <>
                    <div className="slo-figures">
                      <span>
                        <strong>{pctText(check.sli * 100, 3)}</strong>
                        <small>SLI</small>
                      </span>
                      <span>
                        <strong>{pctText(budget)}</strong>
                        <small>budget left</small>
                      </span>
                      <span>
                        <strong>
                          {check.burn_rate == null
                            ? "—"
                            : check.burn_rate.toFixed(2) + "×"}
                        </strong>
                        <small>burn (6h)</small>
                      </span>
                    </div>
                    <div
                      className="slo-bar"
                      role="img"
                      aria-label={"Error budget remaining " + pctText(budget)}
                    >
                      <span
                        style={{
                          width: Math.max(0, Math.min(100, budget)) + "%",
                        }}
                      />
                    </div>
                    <SloSparkline trend={slo.trend} />
                  </>
                )}
                <small>
                  Checked {fmtDate(check.checked_at)}
                </small>
                <div className="row wrap">
                  {check.incident && openIncident && (
                    <button onClick={() => openIncident(check.incident.id)}>
                      Incident #{check.incident.id} ·{" "}
                      {check.incident.status.replaceAll("_", " ")}
                    </button>
                  )}
                  {data.admin && (
                    <>
                      <button
                        disabled={busy}
                        onClick={() =>
                          setForm({
                            ...slo,
                            target: String(slo.target),
                            window_days: String(slo.window_days),
                            burn_warning: String(slo.burn_warning),
                            burn_critical: String(slo.burn_critical),
                            budget_low: String(slo.budget_low),
                          })
                        }
                      >
                        Edit
                      </button>
                      <button disabled={busy} onClick={() => remove(slo)}>
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {data?.admin && form && (
        <div className="stack">
          <h3>{form.id ? "Edit SLO" : "New SLO"}</h3>
          <div className="monitor-notify-grid">
            <label>
              Name
              <input
                placeholder="API availability"
                value={form.name}
                onChange={set("name")}
              />
            </label>
            <label>
              Service
              <input
                placeholder="api"
                value={form.service}
                onChange={set("service")}
              />
            </label>
            <label>
              Prometheus connection
              <select value={form.connection} onChange={set("connection")}>
                {data.connections.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </label>
            <label>
              Target %
              <input
                type="number"
                step="0.001"
                min="50"
                max="99.999"
                value={form.target}
                onChange={set("target")}
              />
            </label>
            <label>
              Window
              <select value={form.window_days} onChange={set("window_days")}>
                <option value="7">7 days</option>
                <option value="30">30 days</option>
              </select>
            </label>
            <label>
              Budget-low threshold % remaining
              <input
                type="number"
                step="1"
                min="1"
                max="100"
                value={form.budget_low}
                onChange={set("budget_low")}
              />
            </label>
            <label>
              Burn warning ×
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={form.burn_warning}
                onChange={set("burn_warning")}
              />
            </label>
            <label>
              Burn critical ×
              <input
                type="number"
                step="0.1"
                min="0.2"
                value={form.burn_critical}
                onChange={set("burn_critical")}
              />
            </label>
          </div>
          <label>
            PromQL ratio query (0–1, must contain {"{{window}}"})
            <textarea
              rows={3}
              maxLength={1000}
              value={form.query}
              onChange={set("query")}
            />
          </label>
          <small>
            Example:{" "}
            <code>
              {"sum(rate(http_requests_total{status!~\"5..\"}[{{window}}])) / sum(rate(http_requests_total[{{window}}]))"}
            </code>
          </small>
          <label>
            <input
              type="checkbox"
              checked={form.alert_enabled}
              onChange={set("alert_enabled")}
            />{" "}
            Open an incident when the budget drops below the threshold or burn
            goes critical
          </label>
          <div className="row wrap">
            <button className="primary" disabled={busy} onClick={save}>
              {busy ? "Saving…" : "Save SLO"}
            </button>
            <button disabled={busy} onClick={() => setForm(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {data && !data.admin && (
        <small>A workspace administrator manages SLO definitions.</small>
      )}
    </section>
  );
}

function StatusPageCard({ api }) {
  const [data, setData] = useState(null),
    [page, setPage] = useState(null),
    [service, setService] = useState(null),
    [windowForm, setWindowForm] = useState(null),
    [busy, lock] = useState(false),
    [note, setNote] = useState(""),
    [error, warn] = useState("");
  function apply(next) {
    setData(next);
    setPage({
      slug: next.page?.slug || "",
      enabled: !!next.page?.enabled,
      title: next.page?.title || "Service status",
      description: next.page?.description || "",
    });
  }
  async function load() {
    try { apply(await api("operations/status-page")); }
    catch (e) { warn(e.message); }
  }
  useEffect(() => { load(); }, []);
  async function act(body, message) {
    lock(true); warn(""); setNote("");
    try {
      await api("operations/status-page", body);
      setNote(message);
      setService(null); setWindowForm(null);
      await load();
    } catch (e) { warn(e.message); }
    finally { lock(false); }
  }
  if (!data && !error) return null;
  const admin = data?.admin;
  const localInput = (date) =>
    new Date(date.getTime() - date.getTimezoneOffset() * 60000)
      .toISOString().slice(0, 16);
  return (
    <section className="card stack monitor-webhook">
      <h2><Globe /> Public status page</h2>
      <p>
        An opt-in public page showing your services, active incidents and
        maintenance — titles and times only, never internal evidence or
        assignees. Service status comes from a manual override, an active
        maintenance window, the linked SLO, then matching open incidents.
      </p>
      {error && <span role="alert">{error}</span>}
      {note && <small>{note}</small>}
      {data?.page && (
        <div className="row wrap">
          <span className="monitor-oncall-chip">
            {data.page.enabled ? "Live" : "Saved but disabled"} · /status/{data.page.slug}
          </span>
          {data.page.enabled && (
            <a href={data.public_url} target="_blank" rel="noreferrer">
              Open public page <ExternalLink size={14} />
            </a>
          )}
          <button type="button" onClick={() => {
            navigator.clipboard?.writeText(data.public_url);
            setNote("Public link copied.");
          }}><Copy size={14} /> Copy link</button>
        </div>
      )}
      {admin && page && (
        <>
          <div className="monitor-notify-grid">
            <label>Slug
              <input value={page.slug} placeholder="acme-status"
                onChange={(e) => setPage({ ...page, slug: e.target.value })} />
            </label>
            <label>Title
              <input value={page.title}
                onChange={(e) => setPage({ ...page, title: e.target.value })} />
            </label>
            <label>Description
              <input value={page.description}
                onChange={(e) => setPage({ ...page, description: e.target.value })} />
            </label>
            <label className="monitor-check">
              <input type="checkbox" checked={page.enabled}
                onChange={(e) => setPage({ ...page, enabled: e.target.checked })} />
              Page is public
            </label>
          </div>
          <div className="row">
            <button type="button" disabled={busy}
              onClick={() => act({ action: "save-page", ...page }, "Status page saved.")}>
              Save status page
            </button>
          </div>
        </>
      )}
      {data && (
        <>
          <h3>Services</h3>
          {data.services.length ? (
            <ul className="monitor-rotation-list">
              {data.services.map((s) => (
                <li key={s.id}>
                  <strong>{s.name}</strong>
                  {s.description ? " — " + s.description : ""}
                  {s.slo_name ? " · SLO " + s.slo_name : ""}
                  {s.manual_status ? " · manual: " + s.manual_status : ""}
                  {admin && (
                    <>
                      {" "}<button type="button" disabled={busy}
                        onClick={() => setService({ ...s, slo_id: s.slo_id || "", manual_status: s.manual_status || "" })}>
                        Edit
                      </button>
                      {" "}<button type="button" disabled={busy}
                        onClick={() => confirm("Delete service " + s.name + "?") &&
                          act({ action: "delete-service", id: s.id }, "Service deleted.")}>
                        Delete
                      </button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          ) : <p>No services yet. Add the services customers care about.</p>}
          {admin && !service && (
            <div className="row">
              <button type="button" disabled={busy}
                onClick={() => setService({ name: "", description: "", slo_id: "", manual_status: "", sort: data.services.length })}>
                <Plus size={14} /> Add service
              </button>
            </div>
          )}
          {admin && service && (
            <>
              <div className="monitor-notify-grid">
                <label>Name
                  <input value={service.name}
                    onChange={(e) => setService({ ...service, name: e.target.value })} />
                </label>
                <label>Description
                  <input value={service.description}
                    onChange={(e) => setService({ ...service, description: e.target.value })} />
                </label>
                <label>Linked SLO
                  <select value={service.slo_id}
                    onChange={(e) => setService({ ...service, slo_id: e.target.value })}>
                    <option value="">None</option>
                    {data.slos.map((s) => (
                      <option key={s.id} value={s.id}>{s.name} ({s.service})</option>
                    ))}
                  </select>
                </label>
                <label>Manual status override
                  <select value={service.manual_status}
                    onChange={(e) => setService({ ...service, manual_status: e.target.value })}>
                    <option value="">Automatic</option>
                    {["operational", "degraded", "partial", "major", "maintenance"].map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="row">
                <button type="button" disabled={busy}
                  onClick={() => act({
                    action: service.id ? "update-service" : "create-service",
                    ...service,
                    slo_id: service.slo_id || null,
                    manual_status: service.manual_status || null,
                  }, "Service saved.")}>
                  Save service
                </button>
                <button type="button" disabled={busy} onClick={() => setService(null)}>Cancel</button>
              </div>
            </>
          )}
          <h3>Maintenance windows</h3>
          {data.maintenance.length ? (
            <ul className="monitor-rotation-list">
              {data.maintenance.map((m) => (
                <li key={m.id}>
                  <strong>{m.title}</strong>
                  {m.service ? " · " + m.service : " · all services"}
                  {" · " + m.state + " · " +
                    fmtDate(m.starts_at) + " – " +
                    fmtDate(m.ends_at)}
                  {admin && (
                    <>{" "}<button type="button" disabled={busy}
                      onClick={() => act({ action: "delete-maintenance", id: m.id }, "Maintenance deleted.")}>
                      Delete
                    </button></>
                  )}
                </li>
              ))}
            </ul>
          ) : <p>No maintenance scheduled.</p>}
          {admin && !windowForm && (
            <div className="row">
              <button type="button" disabled={busy}
                onClick={() => {
                  const start = new Date(Date.now() + 3600_000);
                  setWindowForm({
                    title: "", service_id: "",
                    starts_at: localInput(start),
                    ends_at: localInput(new Date(start.getTime() + 3600_000)),
                  });
                }}>
                <Plus size={14} /> Schedule maintenance
              </button>
            </div>
          )}
          {admin && windowForm && (
            <>
              <div className="monitor-notify-grid">
                <label>Title
                  <input value={windowForm.title}
                    onChange={(e) => setWindowForm({ ...windowForm, title: e.target.value })} />
                </label>
                <label>Service
                  <select value={windowForm.service_id}
                    onChange={(e) => setWindowForm({ ...windowForm, service_id: e.target.value })}>
                    <option value="">All services</option>
                    {data.services.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </label>
                <label>Starts
                  <input type="datetime-local" value={windowForm.starts_at}
                    onChange={(e) => setWindowForm({ ...windowForm, starts_at: e.target.value })} />
                </label>
                <label>Ends
                  <input type="datetime-local" value={windowForm.ends_at}
                    onChange={(e) => setWindowForm({ ...windowForm, ends_at: e.target.value })} />
                </label>
              </div>
              <div className="row">
                <button type="button" disabled={busy}
                  onClick={() => act({
                    action: "create-maintenance",
                    ...windowForm,
                    service_id: windowForm.service_id || null,
                    starts_at: new Date(windowForm.starts_at).toISOString(),
                    ends_at: new Date(windowForm.ends_at).toISOString(),
                  }, "Maintenance scheduled.")}>
                  Save maintenance
                </button>
                <button type="button" disabled={busy} onClick={() => setWindowForm(null)}>Cancel</button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

function SetupCards({ api }) {
  return (
    <div className="stack monitor-settings">
      <details><summary>Notifications and on-call escalation</summary>
        <NotificationsCard api={api} />
      </details>
      <details><summary>On-call rotation</summary>
        <RotationCard api={api} />
      </details>
      <details><summary>Alertmanager</summary>
        <AlertmanagerCard api={api} />
      </details>
      <details><summary>Slack and Jira</summary>
        <SlackJiraCards api={api} />
      </details>
      <details><summary>Public status page</summary>
        <StatusPageCard api={api} />
      </details>
    </div>
  );
}
export function Monitoring({ api, list, model, openIncident }) {
  const names = (kind) =>
    list.filter((c) => c.kind === kind).map((c) => c.name);
  const sources = names("prometheus"),
    dashboards = names("grafana");
  const [source, choose] = useState(sources[0]),
    [dashboard, pick] = useState(dashboards[0]),
    [hours, range] = useState(1),
    [version, refresh] = useState(0);
  if (!source && !dashboard)
    return (
      <section className="stack monitor">
        <section className="card stack">
          <h2>
            <Activity /> Connect monitoring
          </h2>
          <p>
            In Connect → Infrastructure, add a Prometheus or Grafana connection
            for this workspace. Use a dedicated read-only service token.
          </p>
        </section>
        <SloSection api={api} openIncident={openIncident} />
        <SetupCards api={api} />
      </section>
    );
  return (
    <section className="stack monitor">
      <div className="ops-controls">
        {source && (
          <>
            <label>
              Prometheus
              <select value={source} onChange={(e) => choose(e.target.value)}>
                {sources.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
            <div className="row">
              {[1, 6, 24].map((n) => (
                <button
                  key={n}
                  aria-pressed={n === hours}
                  onClick={() => range(n)}
                >
                  {n}h
                </button>
              ))}
            </div>
          </>
        )}
        <button onClick={() => refresh((v) => v + 1)}>
          <RefreshCw />
          Refresh
        </button>
      </div>
      {source && (
        <Snapshot
          openIncident={openIncident}
          key={JSON.stringify([source, hours, version])}
          source={source}
          api={api}
          hours={hours}
          model={model}
        />
      )}
      {dashboard && (
        <>
          <label>
            Grafana
            <select value={dashboard} onChange={(e) => pick(e.target.value)}>
              {dashboards.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <Dashboards
            key={dashboard + ":" + version}
            source={dashboard}
            api={api}
          />
        </>
      )}
      <SloSection api={api} openIncident={openIncident} />
      <SetupCards api={api} />
    </section>
  );
}
