import { fmtDate, plural } from "./format.js";
import { PageIntro } from "./page.jsx";
import React, { useEffect, useState } from "react";
import {
  CalendarClock, RefreshCw, ShieldAlert, Snowflake, Sparkles, Link2,
} from "lucide-react";
import "./changes.css";

const date = (v) =>
  v
    ? fmtDate(v)
    : "—";
const day = (v) =>
  new Date(v).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
const localInput = (v) => {
  const d = v ? new Date(v) : new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};

function RiskBadge({ change }) {
  return (
    <span
      className={"chg-risk chg-" + change.risk_level}
      title={"Gate: " + change.gate}
    >
      {change.risk_score} · {change.risk_level}
    </span>
  );
}

function GateBadge({ change }) {
  if (change.override)
    return (
      <span className="chg-gate chg-gate-override" title={change.override.reason}>
        {change.gate} · overridden
      </span>
    );
  return <span className={"chg-gate chg-gate-" + change.gate}>{change.gate}</span>;
}

export function Changes({ api }) {
  const [data, setData] = useState(null),
    [error, warn] = useState(""),
    [note, say] = useState(""),
    [busy, lock] = useState(false),
    [filter, setFilter] = useState("all"),
    [openId, setOpenId] = useState(null),
    [showForm, setShowForm] = useState(false),
    [showFreeze, setShowFreeze] = useState(false),
    [overrideId, setOverrideId] = useState(null),
    [overrideReason, setOverrideReason] = useState("");
  const [form, setForm] = useState({
    title: "", service: "", environment: "production", criticality: "normal",
    status: "planned", scheduled_at: localInput(), diff_files: "",
    diff_lines: "", tests_status: "unknown", rollback_plan: "",
  });
  const [freeze, setFreeze] = useState({
    name: "", service: "", starts_at: localInput(),
    ends_at: localInput(Date.now() + 86400000), reason: "",
  });

  async function load() {
    try {
      setData(await api("operations/changes"));
    } catch (e) {
      warn(e.message);
      setData({ changes: [], freezes: [], admin: false });
    }
  }
  useEffect(() => {
    load();
  }, []);

  async function act(body, okMsg) {
    lock(true);
    warn("");
    say("");
    try {
      const r = await api("operations/changes", body);
      if (r.changes) setData(r);
      else await load();
      if (body.action === "sync")
        say(
          r.sources?.length
            ? r.sources
                .map((s) =>
                  s.status === "ok"
                    ? s.kind + " " + s.name + ": " + s.created + " new, " + s.updated + " updated"
                    : s.kind + " " + s.name + ": unavailable")
                .join(" · ")
            : "No GitLab or Jenkins connection to sync from.",
        );
      else if (body.action === "link")
        say(plural(r.linked, "change–incident link") + " found.");
      else if (okMsg) say(okMsg);
      return r;
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }

  if (!data) return <p>Loading change calendar…</p>;
  const changes = data.changes || [];
  const freezes = data.freezes || [];
  const activeFreezes = freezes.filter((f) => f.active);
  const shown = changes.filter(
    (c) =>
      filter === "all" ||
      (filter === "blocked" && c.gate === "block" && !c.override) ||
      (filter === "upcoming" &&
        ["planned", "in_progress"].includes(c.status)) ||
      (filter === "deployed" && c.status === "deployed"),
  );
  const byDay = new Map();
  for (const c of shown) {
    const key = day(c.scheduled_at);
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(c);
  }
  const field = (label, node) => (
    <label>
      {label}
      {node}
    </label>
  );
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const setF = (key) => (e) => setFreeze({ ...freeze, [key]: e.target.value });

  return (
    <section className="stack chg">
      <PageIntro actions={<><span className="right row wrap">
          <button disabled={busy} onClick={() => act({ action: "sync" })}>
            <RefreshCw /> {busy ? "Working…" : "Sync GitLab / Jenkins"}
          </button>
          <button disabled={busy} onClick={() => act({ action: "link" })}>
            <Link2 /> Correlate incidents
          </button>
          <button className="primary" disabled={busy}
            onClick={() => setShowForm(!showForm)}>
            Plan a change
          </button>
        </span></>}>
        Every change is scored from diff size, criticality, recent and open
        incidents, SLO budget, on-call coverage, time window, rollback plan
        and tests. Freeze windows block; an admin override needs a reason
        and is audited.
      </PageIntro>
      
      {activeFreezes.length > 0 && (
        <div className="card chg-freeze-banner" role="alert">
          <Snowflake />
          <strong>
            Freeze active: {activeFreezes.map((f) => f.name).join(", ")}
          </strong>
          <span>
            {activeFreezes
              .map((f) => (f.service || "all services") + " until " + date(f.ends_at))
              .join(" · ")}
          </span>
        </div>
      )}
      {error && <span role="alert">{error}</span>}
      {note && <span role="status">{note}</span>}

      {showForm && (
        <form
          className="card stack chg-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await act(
              {
                action: "create", ...form,
                scheduled_at: new Date(form.scheduled_at).toISOString(),
                diff_files: form.diff_files === "" ? null : Number(form.diff_files),
                diff_lines: form.diff_lines === "" ? null : Number(form.diff_lines),
              },
              "Change planned and scored.",
            );
            if (r) setShowForm(false);
          }}
        >
          <h3>Plan a change</h3>
          <div className="chg-grid">
            {field("Title", <label className="field"><span>Deploy checkout API v2.4</span><input required maxLength={240} value={form.title} onChange={set("title")} placeholder="Deploy checkout API v2.4" /></label>)}
            {field("Service", <label className="field"><span>Checkout-api</span><input required maxLength={120} value={form.service} onChange={set("service")} placeholder="checkout-api" /></label>)}
            {field("Environment", <input maxLength={60} value={form.environment} onChange={set("environment")} />)}
            {field("Criticality", (
              <select value={form.criticality} onChange={set("criticality")}>
                {["low", "normal", "high", "critical"].map((x) => <option key={x}>{x}</option>)}
              </select>
            ))}
            {field("Scheduled", <input type="datetime-local" required value={form.scheduled_at} onChange={set("scheduled_at")} />)}
            {field("Tests", (
              <select value={form.tests_status} onChange={set("tests_status")}>
                {["passed", "failed", "unknown", "none"].map((x) => <option key={x}>{x}</option>)}
              </select>
            ))}
            {field("Changed files", <label className="field"><span>Optional</span><input type="number" min="0" value={form.diff_files} onChange={set("diff_files")} placeholder="optional" /></label>)}
            {field("Changed lines", <label className="field"><span>Optional</span><input type="number" min="0" value={form.diff_lines} onChange={set("diff_lines")} placeholder="optional" /></label>)}
          </div>
          {field("Rollback plan", <label className="field"><span>How to undo this change, step by step</span><textarea rows={2} maxLength={2000} value={form.rollback_plan} onChange={set("rollback_plan")} placeholder="How to undo this change, step by step" /></label>)}
          <div className="row wrap">
            <button className="primary" disabled={busy}>Score this change</button>
            <button type="button" disabled={busy} onClick={() => setShowForm(false)}>Cancel</button>
          </div>
        </form>
      )}

      <div className="row wrap" role="group" aria-label="Filter changes">
        {[["all", "All"], ["upcoming", "Upcoming"], ["blocked", "Blocked"], ["deployed", "Deployed"]].map(
          ([key, label]) => (
            <button key={key} aria-pressed={filter === key}
              onClick={() => setFilter(key)}>
              {label}
            </button>
          ),
        )}
        <small className="right">{plural(shown.length, "change")}</small>
      </div>

      {!shown.length && (
        <div className="card stack">
          <strong>No changes here yet</strong>
          <p>
            Plan a change, or sync GitLab pipelines/deployments and Jenkins
            builds from this workspace's connections.
          </p>
        </div>
      )}
      {[...byDay.entries()].map(([label, items]) => (
        <div key={label} className="stack">
          <h2 className="chg-day">{label}</h2>
          {items.map((c) => (
            <article key={c.id} className="card stack chg-item">
              <div className="row wrap">
                <RiskBadge change={c} />
                <strong>{c.title}</strong>
                <GateBadge change={c} />
                <small className="right">{date(c.scheduled_at)}</small>
              </div>
              <small>
                {c.service} · {c.environment} · {c.criticality} criticality ·{" "}
                {c.status.replace("_", " ")} · {c.source}
                {c.tests_status ? " · tests " + c.tests_status : ""}
                {c.diff_files != null ? " · " + plural(c.diff_files, "file") : ""}
              </small>
              {c.reasons?.length > 0 && (
                <small className="chg-reasons">{c.reasons.map((r) => r.replace(/^\[F\d+\] /, "")).join(" · ")}</small>
              )}
              {c.ai_summary && (
                <p className="chg-summary">
                  <Sparkles size={15} /> {c.ai_summary}
                  {c.ai_model ? <small> · {c.ai_model}</small> : <small> · template</small>}
                </p>
              )}
              {c.linked_incidents?.length > 0 && (
                <small className="chg-linked">
                  <ShieldAlert size={15} /> Linked incidents:{" "}
                  {c.linked_incidents
                    .map((l) => "#" + l.incident_id + " " + l.title +
                      " (" + l.minutes_before + " min after, score " + l.score + ")")
                    .join(" · ")}
                </small>
              )}
              {c.override && (
                <small>
                  Override by {c.override.by || "admin"} · {date(c.override.at)} ·{" "}
                  {c.override.reason}
                </small>
              )}
              <div className="row wrap">
                <button disabled={busy}
                  onClick={() => setOpenId(openId === c.id ? null : c.id)}>
                  {openId === c.id ? "Hide factors" : "Why this score?"}
                </button>
                <button disabled={busy}
                  onClick={() => act({ action: "summarize", id: c.id }, "Risk summary ready.")}>
                  <Sparkles /> Risk summary
                </button>
                {data.admin && c.gate !== "proceed" && !c.override && (
                  <button disabled={busy}
                    onClick={() => setOverrideId(overrideId === c.id ? null : c.id)}>
                    Override gate
                  </button>
                )}
                {data.admin && (
                  <button disabled={busy}
                    onClick={() => act({ action: "delete", id: c.id }, "Change deleted.")}>
                    Delete
                  </button>
                )}
              </div>
              {overrideId === c.id && (
                <form
                  className="row wrap"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const r = await act(
                      { action: "override", id: c.id, reason: overrideReason },
                      "Gate overridden — recorded in the audit log.",
                    );
                    if (r) { setOverrideId(null); setOverrideReason(""); }
                  }}
                >
                  <input required maxLength={1000} value={overrideReason}
                    placeholder="Why is this change safe to proceed?"
                    aria-label="Override reason"
                    onChange={(e) => setOverrideReason(e.target.value)} />
                  <button className="primary" disabled={busy}>Record override</button>
                </form>
              )}
              {openId === c.id && (
                <ul className="chg-factors">
                  {c.factors.map((f) => (
                    <li key={f.ref}>
                      <span>[{f.ref}] {f.label}</span>
                      <span>{f.detail}</span>
                      <strong className={f.points > 0 ? "ops-warn" : "ops-good"}>
                        {f.points > 0 ? "+" : ""}{f.points}
                      </strong>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}
        </div>
      ))}

      <section className="card stack">
        <div className="row wrap">
          <Snowflake />
          <h3>Freeze windows</h3>
          {data.admin && (
            <button className="right" disabled={busy}
              onClick={() => setShowFreeze(!showFreeze)}>
              New freeze
            </button>
          )}
        </div>
        {!freezes.length && <small>No freeze windows. Admins can add one for holidays or peak events.</small>}
        {freezes.map((f) => (
          <div key={f.id} className="row wrap chg-freeze">
            <strong>{f.name}</strong>
            {f.active && <span className="chg-gate chg-gate-block">active</span>}
            <span>{f.service || "all services"} · {date(f.starts_at)} → {date(f.ends_at)}</span>
            {f.reason && <small>{f.reason}</small>}
            {data.admin && (
              <button className="right" disabled={busy}
                onClick={() => act({ action: "unfreeze", id: f.id }, "Freeze removed.")}>
                Remove
              </button>
            )}
          </div>
        ))}
        {showFreeze && data.admin && (
          <form
            className="stack chg-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const r = await act(
                {
                  action: "freeze", ...freeze,
                  starts_at: new Date(freeze.starts_at).toISOString(),
                  ends_at: new Date(freeze.ends_at).toISOString(),
                },
                "Freeze window created.",
              );
              if (r) setShowFreeze(false);
            }}
          >
            <div className="chg-grid">
              {field("Name", <label className="field"><span>Khmer New Year freeze</span><input required maxLength={120} value={freeze.name} onChange={setF("name")} placeholder="Khmer New Year freeze" /></label>)}
              {field("Service (blank = all)", <input maxLength={120} value={freeze.service} onChange={setF("service")} />)}
              {field("Starts", <input type="datetime-local" required value={freeze.starts_at} onChange={setF("starts_at")} />)}
              {field("Ends", <input type="datetime-local" required value={freeze.ends_at} onChange={setF("ends_at")} />)}
            </div>
            {field("Reason", <input maxLength={1000} value={freeze.reason} onChange={setF("reason")} />)}
            <div className="row wrap">
              <button className="primary" disabled={busy}>Create freeze</button>
              <button type="button" disabled={busy} onClick={() => setShowFreeze(false)}>Cancel</button>
            </div>
          </form>
        )}
      </section>
    </section>
  );
}
