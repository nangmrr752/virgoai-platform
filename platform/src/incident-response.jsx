import { fmtDate, plural, fmtShort } from "./format.js";
import {IncidentRunbooks} from "./runbooks.jsx";
import {Remediation} from "./remediation.jsx";
import {Commander} from "./commander.jsx";
import React, { useEffect, useState } from "react";
import { Download, Clock3, MessagesSquare, SquareKanban, ExternalLink, RefreshCw } from "lucide-react";
import "./incident-response.css";

const date = (value) => (value ? fmtDate(value) : "—");
// Only https external links are ever rendered as hrefs.
const safeHref = (value) => {
  try { const u = new URL(value); return u.protocol === "https:" ? u.href : null; }
  catch { return null; }
};
const local = (value) =>
  value
    ? new Date(Date.parse(value) - new Date(value).getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16)
    : "";
const finished = (i) => ["resolved", "closed"].includes(i.status);
export function deadline(i, now = Date.now()) {
  if (!i.due_at) return "No target";
  const due = Date.parse(i.due_at);
  if (finished(i))
    return !i.resolved_at
      ? "Unknown"
      : Date.parse(i.resolved_at) <= due
        ? "Met"
        : "Missed";
  return due < now ? "Overdue" : "Due " + fmtShort(i.due_at);
}
function timeline(d) {
  if (Array.isArray(d.timeline) && d.timeline.length)
    return [...d.timeline].sort(
      (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
    );
  const items = [
    {
      created_at: d.incident.created_at,
      action: "Incident opened",
      body: d.incident.source,
    },
    ...d.journal,
  ];
  for (const t of d.triage) {
    if (t.created_at)
      items.push({
        created_at: t.created_at,
        action: "AI triage #" + t.id,
        body: t.summary,
      });
    if (t.decided_at)
      items.push({
        created_at: t.decided_at,
        action: "Triage #" + t.id + " " + t.status,
        body: t.recommendation,
      });
  }
  return items.sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
  );
}
function report(d) {
  const i = d.incident;
  const lines = [
    "Incident #" + i.id + " · " + i.title,
    "Generated " + new Date().toISOString(),
    "Status · " +
      i.status +
      " · Severity " +
      i.severity +
      " · " +
      (i.priority ? "P" + i.priority : "No priority"),
    "Owner · " +
      (d.owners.find((o) => o.id === i.assigned_to)?.email ||
        "Unassigned or unavailable"),
    "Created · " + i.created_at,
    "Resolution target · " + (i.due_at || "None") + " · " + deadline(i),
    "Resolved · " + (i.resolved_at || "—"),
    "Resolution notes · " + (i.resolution || "None recorded"),
    "",
    "AI root cause assessments (advisory, up to 10 latest)",
    ...d.triage.map(
      (t) =>
        "#" +
        t.id +
        " · " +
        t.status +
        " · " +
        t.model +
        "\n" +
        t.root_cause +
        "\nRecommendation · " +
        t.recommendation,
    ),
    "",
    "Evidence (up to 100 latest)",
    ...d.events.map(
      (e) =>
        "#" +
        e.id +
        " · " +
        e.source +
        " · " +
        (e.occurred_at || e.first_seen) +
        "\n" +
        e.message +
        "\n" +
        JSON.stringify(e.resource),
    ),
    "",
    "Linked recovery runs (latest 20)",
    ...(d.recovery||[]).flatMap(r=>[
      "#"+r.id+" · "+r.title+" v"+r.version+" · "+r.environment+" · "+(r.kind||"Manual")+" · "+r.status,
      ...["initial","final"].map(k=>k+" · "+(r[k]?r[k].at+" · "+r[k].summary:"No reading recorded"))
    ]),
    "",
    "Remediation tasks",
    ...d.tasks.map((t) => "#" + t.id + " · " + t.status + " · " + t.plan),
    "",
    "Timeline (UTC)",
    ...timeline(d)
      .reverse()
      .map((x) =>
        [x.created_at, x.email, x.action, x.body].filter(Boolean).join(" · "),
      ),
  ];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }),
  );
  a.download = "incident-" + i.id + ".txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function Deployments({ api, add, busy }) {
  const [choices, set] = useState([]),
    [connection, pick] = useState(""),
    [list, load] = useState([]),
    [error, warn] = useState("");
  useEffect(() => {
    api("operations/connections")
      .then((rows) => set(rows.filter((r) => r.kind === "gitlab_ci")))
      .catch((e) => warn(e.message));
  }, []);
  useEffect(() => {
    if (!connection) return;
    let ignore = false;
    api("operations/gitlab?connection=" + encodeURIComponent(connection))
      .then((data) => {
        if (!ignore) {
          load(data.deployments || []);
          if (!data.deployments?.length) warn("No deployments available.");
        }
      })
      .catch((e) => {
        if (!ignore) warn(e.message);
      });
    return () => {
      ignore = true;
    };
  }, [connection]);
  return (
    <>
      <label>
        GitLab project
        <select
          required
          value={connection}
          onChange={(e) => {
            pick(e.target.value);
            load([]);
            warn("");
          }}
        >
          <option value="">Choose a project</option>
          {choices.map((c) => (
            <option key={c.name} value={c.name}>{c.name}</option>
          ))}
        </select>
      </label>
      {!choices.length && <small>No GitLab project configured.</small>}
      {error && <small role="alert">{error}</small>}
      {list.length > 0 && (
        <label>
          Deployment
          <select name="deployment" required>
            {list.map((d) => (
              <option value={d.id} key={d.id}>
                #{d.id} · {d.title} · {d.ref} · {d.status}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        disabled={busy || !list.length}
        type="button"
        onClick={(e) =>
          add({
            action: "deployment",
            connection,
            deployment: Number(e.currentTarget.form.elements.deployment.value),
          })
        }
      >
        Attach deployment
      </button>
    </>
  );
}
function Postmortem({ detail: d, api, refresh }) {
  const i = d.incident;
  const pm = d.postmortem;
  const [busy, lock] = useState(false),
    [error, warn] = useState(""),
    [message, say] = useState(""),
    [preview, showPreview] = useState(false);
  const [body, setBody] = useState(pm?.body || "");
  const [status, setStatus] = useState(pm?.status || "draft");
  useEffect(() => {
    setBody(pm?.body || "");
    setStatus(pm?.status || "draft");
  }, [pm?.id, pm?.updated_at]);
  async function act(path, data, note) {
    lock(true);
    warn("");
    say("");
    try {
      await api("security/incidents/" + i.id + "/postmortem" + path, data);
      await refresh(i.id);
      say(note);
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <section className="stack postmortem">
      <h3>Postmortem</h3>
      {error && <span role="alert">{error}</span>}
      {message && <small role="status">{message}</small>}
      {!pm ? (
        <>
          <small>
            Draft a blameless postmortem from the timeline, evidence and
            resolution notes. Uses the workspace model when reachable;
            otherwise a clearly labelled template with root cause left
            unconfirmed.
          </small>
          <button
            className="primary"
            disabled={busy}
            onClick={() => act("/generate", {}, "Postmortem draft created.")}
          >
            {busy ? "Drafting…" : "Draft postmortem"}
          </button>
        </>
      ) : (
        <>
          <small>
            {pm.status} ·{" "}
            {pm.source === "ai"
              ? "AI draft" + (pm.model ? " · " + pm.model : "")
              : pm.source === "template"
                ? "Template draft (no model reachable)"
                : "Manual draft"}{" "}
            · by {pm.author_email || "unknown"}
            {pm.editor_email && pm.editor_email !== pm.author_email
              ? " · edited by " + pm.editor_email
              : ""}
            {pm.knowledge_id
              ? " · published to Knowledge #" + pm.knowledge_id
              : ""}
          </small>
          <div className="row wrap">
            <button disabled={busy} onClick={() => showPreview(!preview)}>
              {preview ? "Edit" : "Preview"}
            </button>
            <button
              disabled={busy}
              onClick={() => act("/generate", {}, "Postmortem re-drafted.")}
            >
              Re-draft
            </button>
          </div>
          {preview ? (
            <pre className="postmortem-preview">{body}</pre>
          ) : (
            <label>
              Postmortem (Markdown)
              <textarea
                rows={16}
                maxLength={50000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </label>
          )}
          <div className="row wrap">
            <label>
              Status
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="draft">Draft</option>
                <option value="final">Final</option>
              </select>
            </label>
            <button
              disabled={busy || !body.trim()}
              onClick={() => act("", { body, status }, "Postmortem saved.")}
            >
              Save postmortem
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                act("/publish", {}, "Published to workspace Knowledge.")
              }
            >
              {pm.knowledge_id ? "Update Knowledge document" : "Publish to Knowledge"}
            </button>
          </div>
          <h4>Action items</h4>
          {(d.postmortem_actions || []).map((a) => (
            <label className="row wrap" key={a.id}>
              <input
                type="checkbox"
                checked={a.done}
                disabled={busy}
                onChange={(e) =>
                  act(
                    "/actions/" + a.id + "/toggle",
                    { done: e.target.checked },
                    "Action item updated.",
                  )
                }
              />
              <span>
                {a.title}
                {a.owner_email ? " · " + a.owner_email : ""}
                {a.due_at ? " · due " + String(a.due_at).slice(0, 10) : ""}
              </span>
            </label>
          ))}
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = e.currentTarget.elements;
              act(
                "/actions",
                {
                  title: f.title.value,
                  owner_email: f.owner.value || undefined,
                  due_at: f.due.value || undefined,
                },
                "Action item added.",
              );
              e.currentTarget.reset();
            }}
          >
            <label>
              New action item
              <input name="title" required maxLength={300} />
            </label>
            <label>
              Owner email (optional)
              <input name="owner" type="email" maxLength={200} />
            </label>
            <label>
              Due date (optional)
              <input name="due" type="date" />
            </label>
            <button disabled={busy}>Add action item</button>
          </form>
        </>
      )}
    </section>
  );
}

function RecoveryEvidence({ runs, refresh }) {
  const [selected, choose] = useState("");
  const run = runs.find((r) => String(r.id) === selected) || runs[0];
  if (!run) return null;
  return (
    <section className="stack recovery-evidence">
      <div className="row wrap">
        <h3>Recovery evidence</h3>
        <button
          className="right"
          aria-label="Refresh recovery evidence"
          title="Refresh recovery evidence"
          onClick={refresh}
        >
          <RefreshCw size={16} />
        </button>
      </div>
      {runs.length > 1 && (
        <select
          aria-label="Recovery run"
          value={run.id}
          onChange={(e) => choose(e.target.value)}
        >
          {runs.map((r) => (
            <option key={r.id} value={r.id}>
              #{r.id} · {r.environment} · {r.status.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      )}
      <strong>
        #{run.id} · {run.title} · v{run.version}
      </strong>
      <small>
        {run.environment} · {run.kind || "Manual"} ·{" "}
        {run.status.replaceAll("_", " ")}
      </small>
      {run.kind ? (
        <>
          <div className="recovery-pair">
            {["initial", "final"].map((key) => (
              <div key={key}>
                <small>
                  {key === "initial" ? "Initial check" : "Final check"}
                </small>
                <strong>{run[key]?.summary || "No reading recorded"}</strong>
                {run[key] && <small>{date(run[key].at)}</small>}
              </div>
            ))}
          </div>
          <small>
            These readings come from the same connection. Verify service health
            before resolving the incident.
          </small>
        </>
      ) : (
        <small>Manual run. No infrastructure readings were requested.</small>
      )}
    </section>
  );
}

function RootCause({ detail: d, api }) {
  const i = d.incident;
  const [analyses, setAnalyses] = useState(null);
  const [busy, lock] = useState(false);
  const [error, warn] = useState("");
  const [showEvidence, setShowEvidence] = useState(false);
  async function load() {
    try {
      const r = await api("security/incidents/" + i.id + "/root-cause");
      setAnalyses(r.analyses || []);
    } catch (e) {
      warn(e.message);
      setAnalyses([]);
    }
  }
  useEffect(() => { load(); }, [i.id]);
  async function act(path, data) {
    lock(true); warn("");
    try {
      await api("security/incidents/" + i.id + "/root-cause" + path, data);
      await load();
    } catch (e) { warn(e.message); } finally { lock(false); }
  }
  const latest = analyses?.[0];
  const signalByRef = new Map((latest?.signals || []).map((s) => [s.ref, s]));
  return (
    <section className="stack root-cause">
      <h3>Root-cause copilot</h3>
      {error && <span role="alert">{error}</span>}
      <small>
        Gathers timeline, related incidents, SLO, alerts, logs and recent
        builds, scores correlation signals, then ranks hypotheses that cite
        the evidence. Hypotheses stay unconfirmed until you verify them.
      </small>
      <div className="row wrap">
        <button className="primary" disabled={busy}
          onClick={() => act("/generate", {})}>
          {busy ? "Analysing…" : latest ? "Re-analyse" : "Analyse root cause"}
        </button>
        {latest && (
          <small>
            v{latest.version} · {latest.source === "ai" ? "AI · " + (latest.model || "") : "Template (no model reachable)"}
            {" · "}{date(latest.created_at)}
            {analyses.length > 1 ? " · " + analyses.length + " versions" : ""}
          </small>
        )}
      </div>
      {latest && (
        <>
          <p>{latest.summary}</p>
          {(latest.hypotheses || []).map((h, n) => (
            <div className="response-entry" key={n}>
              <strong>{n + 1}. {h.title}</strong>
              <small>Confidence {Math.round((h.confidence || 0) * 100)}% · unconfirmed</small>
              <p>
                Supporting: {(h.supporting || []).map((r) => "[" + r + "]").join(" ") || "—"}
                {(h.contradicting || []).length > 0 &&
                  " · Contradicting: " + h.contradicting.map((r) => "[" + r + "]").join(" ")}
              </p>
              {(h.next_checks || []).length > 0 && (
                <ul>
                  {h.next_checks.map((c, k) => <li key={k}>{c}</li>)}
                </ul>
              )}
            </div>
          ))}
          <div className="row wrap">
            <button disabled={busy} onClick={() => setShowEvidence(!showEvidence)}>
              {showEvidence ? "Hide evidence" : "Show evidence (" + (latest.evidence || []).length + ")"}
            </button>
            <button disabled={busy || latest.feedback === "helpful"}
              onClick={() => act("/" + latest.id + "/feedback", { feedback: "helpful" })}>
              Helpful
            </button>
            <button disabled={busy || latest.feedback === "not_helpful"}
              onClick={() => act("/" + latest.id + "/feedback", { feedback: "not_helpful" })}>
              Not helpful
            </button>
            {latest.feedback && <small>Feedback: {latest.feedback.replace("_", " ")}</small>}
          </div>
          {showEvidence && (latest.evidence || []).map((e) => (
            <div className="response-entry" key={e.ref}>
              <strong>[{e.ref}] {e.title}</strong>
              <small>
                {e.kind} · {e.source || ""} · {date(e.at)}
                {signalByRef.get(e.ref)
                  ? " · signal " + signalByRef.get(e.ref).score +
                    (signalByRef.get(e.ref).reasons.length
                      ? " (" + signalByRef.get(e.ref).reasons.join("; ") + ")"
                      : "")
                  : ""}
              </small>
              {e.excerpt && <p>{e.excerpt}</p>}
            </div>
          ))}
          {(latest.sources || []).length > 0 && (
            <small>
              Sources: {latest.sources.map((s) => s.kind + " " + s.name + " (" + s.status + ")").join(" · ")}
            </small>
          )}
        </>
      )}
    </section>
  );
}


function Integrations({ detail: d, api, refresh }) {
  const i = d.incident;
  const [links, setLinks] = useState(null),
    [busy, lock] = useState(false),
    [note, setNote] = useState(""),
    [error, warn] = useState("");
  async function load() {
    try {
      setLinks(await api("security/incidents/" + i.id + "/integrations"));
    } catch {
      setLinks(null);
    }
  }
  useEffect(() => {
    load();
  }, [i.id, i.updated_at]);
  async function act(path, done) {
    lock(true);
    warn("");
    setNote("");
    try {
      const result = await api("security/incidents/" + i.id + "/integrations/" + path, {});
      setNote(done(result));
      await load();
      await refresh(i.id);
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  if (!links || (!links.slack.configured && !links.jira.configured && !links.jira.key && !links.slack.posted))
    return null;
  return (
    <section className="stack response-integrations">
      <h3>Slack &amp; Jira</h3>
      {error && <span role="alert">{error}</span>}
      {note && <small role="status">{note}</small>}
      <div className="row wrap">
        <MessagesSquare size={16} />
        {safeHref(links.slack.permalink) ? (
          <a href={safeHref(links.slack.permalink)} target="_blank" rel="noreferrer">
            Slack thread <ExternalLink size={13} />
          </a>
        ) : (
          <small>
            {links.slack.posted
              ? "Posted to Slack" + (links.slack.channel ? " (" + links.slack.channel + ")" : "")
              : links.slack.configured
                ? "Slack is connected; this incident has no Slack message yet."
                : "Slack is not configured."}
          </small>
        )}
      </div>
      <div className="row wrap">
        <SquareKanban size={16} />
        {links.jira.key ? (
          <>
            <a href={safeHref(links.jira.url) || undefined} target="_blank" rel="noreferrer">
              {links.jira.key} <ExternalLink size={13} />
            </a>
            <small>
              {links.jira.status ? "Jira status: " + links.jira.status : "Linked"}
              {links.jira.synced_at
                ? " · synced " + fmtDate(links.jira.synced_at)
                : ""}
            </small>
            <button
              disabled={busy}
              onClick={() =>
                act("jira/sync", (r) =>
                  "Synced " + r.key + ": " + (r.status || "unknown status") +
                  (r.applied ? " · incident " + r.applied : "") +
                  (r.comments ? " · " + plural(r.comments, "new comment") : "") + ".",
                )
              }
            >
              <RefreshCw size={14} /> Sync now
            </button>
          </>
        ) : links.jira.configured ? (
          <>
            <small>No Jira issue linked yet.</small>
            <button
              disabled={busy}
              onClick={() =>
                act("jira/create", (r) =>
                  r.existing ? r.key + " was already linked." : "Created " + r.key + ".",
                )
              }
            >
              Create Jira issue
            </button>
          </>
        ) : (
          <small>Jira is not configured.</small>
        )}
      </div>
    </section>
  );
}
export function Response({ detail: d, user, api, refresh, openIncident }) {
  const i = d.incident;
  const admin = user.role === "admin",
    done = finished(i);
  const [busy, lock] = useState(false),
    [error, warn] = useState(""),
    [action, choose] = useState("note"),
    [message, say] = useState("");
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  async function save(data, path = "response", form) {
    lock(true);
    warn("");
    say("");
    try {
      await api("security/incidents/" + i.id + "/" + path, data);
      form?.reset();
      if (path === "status" || form) choose("note");
      await refresh(i.id);
      say("Incident updated.");
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  const active = d.tasks.filter((t) =>
    ["pending", "approved"].includes(t.status),
  );
  return (
    <div className="sc-tab response stack">
      <div className="row wrap">
        <strong>
          {i.status.replaceAll("_", " ")} · {i.severity} ·{" "}
          {i.priority ? "P" + i.priority : "No priority"}
        </strong>
        <span
          className={
            "response-due" +
            (["Overdue", "Missed"].includes(deadline(i, now)) ? " ops-warn" : "")
          }
        >
          <Clock3 size={15} /> {deadline(i, now)}
        </span>
      </div>
      {error && <span role="alert">{error}</span>}
      {message && <small role="status">{message}</small>}
      {admin && !done ? (
        <form
          className="response-assign"
          key={i.updated_at}
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget.elements;
            save({
              action: "assign",
              owner: Number(f.owner.value) || null,
              priority: Number(f.priority.value) || null,
              due: f.due.value ? new Date(f.due.value).toISOString() : null,
            });
          }}
        >
          <label>
            Owner
            <select name="owner" defaultValue={i.assigned_to || ""}>
              <option value="">Unassigned</option>
              {d.owners.map((o) => (
                <option value={o.id} key={o.id}>
                  {o.email}
                </option>
              ))}
            </select>
          </label>
          <label>
            Priority
            <select name="priority" defaultValue={i.priority || ""}>
              <option value="">No priority</option>
              {[1, 2, 3, 4].map((n) => (
                <option value={n} key={n}>
                  P{n}
                  {n === 1 ? " · Highest" : n === 4 ? " · Lowest" : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            Deadline (local time)
            <input
              type="datetime-local"
              name="due"
              defaultValue={local(i.due_at)}
            />
          </label>
          <button disabled={busy}>Save assignment</button>
        </form>
      ) : (
        <div>
          <strong>Owner</strong>
          <p>
            {d.owners.find((o) => o.id === i.assigned_to)?.email ||
              "Unassigned or unavailable"}
          </p>
          <small>Deadline · {date(i.due_at)}</small>
        </div>
      )}
      {!done && (
        <div className="row wrap">
          {i.acknowledged_at ? (
            <small>
              Acknowledged{" "}
              {d.owners.find((o) => o.id === i.acknowledged_by)?.email || ""}{" "}
              · {date(i.acknowledged_at)}
              {i.escalation_count > 0 &&
                ` · after ${i.escalation_count} escalation${i.escalation_count === 1 ? "" : "s"}`}
            </small>
          ) : (
            <>
              <small>
                Not acknowledged
                {i.escalation_count > 0 &&
                  ` · escalated ${i.escalation_count} time${i.escalation_count === 1 ? "" : "s"}`}
                {i.next_escalation_at &&
                  ` · next escalation ${date(i.next_escalation_at)}`}
              </small>
              <button disabled={busy} onClick={() => save({ action: "acknowledge" })}>
                Acknowledge
              </button>
            </>
          )}
        </div>
      )}
      {done && (
        <div>
          <strong>Resolution</strong>
          <p>{i.resolution || "No notes recorded."}</p>
        </div>
      )}
      <div className="response-columns">
      <div className="stack">
      <RecoveryEvidence runs={d.recovery||[]} refresh={()=>refresh(i.id)}/>
      <Commander detail={d} api={api} user={user} refresh={refresh} />
      <RootCause detail={d} api={api} />
      <IncidentRunbooks api={api} detail={d} user={user} refresh={refresh} openIncident={openIncident}/>
      <Integrations detail={d} api={api} refresh={refresh} />
      {done && <Postmortem detail={d} api={api} refresh={refresh} />}
      <Remediation detail={d} api={api} user={user} />
      {active.map((t) => (
        <section className="stack response-task" key={t.id}>
          <strong>
            Task #{t.id} · {t.status}
          </strong>
          <p>{t.plan}</p>
          {t.status === "pending" && (
            <small>
              A different administrator must review this plan in Approvals. No
              actions run automatically.
            </small>
          )}
          {(admin || i.assigned_to === user.id) && (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                save({
                  action: e.nativeEvent.submitter.value,
                  task: t.id,
                  body: e.currentTarget.elements.body.value,
                });
              }}
            >
              <label>
                Outcome or cancellation reason
                <textarea name="body" required maxLength={2000} />
              </label>
              <div className="row wrap">
                {t.status === "approved" && (
                  <button disabled={busy} value="complete">
                    Record completion
                  </button>
                )}
                <button disabled={busy} value="cancel">
                  Cancel task
                </button>
              </div>
            </form>
          )}
        </section>
      ))}
      </div>
      <div className="stack">
      <form
        className="stack response-panel"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (action === "deployment") return;
          const body = form.elements.body.value;
          if (action === "resolve") {
            save({ status: "resolved", resolution: body }, "status");
            return;
          }
          save(
            action === "link"
              ? { action, related: body.trim() }
              : { action, body },
            "response",
            form,
          );
        }}
      >
        <label>
          Update
          <select
            value={action}
            onChange={(e) => choose(e.target.value)}
            disabled={busy}
          >
            <option value="note">Investigation note</option>
            {!done && (
              <>
                <option value="link">Link related incident</option>
                {user.modules.includes("Operations") && (
                  <option value="deployment">Attach GitLab deployment</option>
                )}
                <option value="propose">Propose manual remediation</option>
                {admin && <option value="resolve">Resolve with notes</option>}
              </>
            )}
          </select>
        </label>
        {action === "deployment" ? (
          <Deployments api={api} busy={busy} add={save} />
        ) : (
          <>
            {action === "propose" && (
              <small>
                Include verification and rollback steps. A different
                administrator must approve this manual plan.
              </small>
            )}
            {action === "link" ? (
              <label>
                Related incident ID
                <input
                  name="body"
                  required
                  inputMode="numeric"
                  pattern="[0-9]+"
                />
              </label>
            ) : (
              <label>
                {action === "resolve"
                  ? "Resolution notes"
                  : action === "propose"
                    ? "Remediation plan"
                    : "Note"}
                <textarea
                  key={action}
                  name="body"
                  required
                  rows={3}
                  maxLength={2000}
                  placeholder="Omit passwords, tokens and sensitive data"
                />
              </label>
            )}
            <button className="primary" disabled={busy}>
              {
                {
                  note: "Add note",
                  link: "Link incident",
                  propose: "Request approval",
                  resolve: "Resolve incident",
                }[action]
              }
            </button>
          </>
        )}
      </form>
      <section className="stack response-panel">
      <h3>Investigation timeline</h3>
      {timeline(d).map((x, n) => (
        <div className="response-entry" key={n}>
          <strong>{x.action}</strong>
          <small>
            {date(x.created_at)} · {x.actor || x.email || "Security"}
          </small>
          <p>{x.body}</p>
          {x.action === "Linked incident" && (
            <button
              onClick={() =>
                openIncident({ id: x.body.slice(1).split(" ")[0] })
              }
            >
              Open related incident
            </button>
          )}
        </div>
      ))}
      <button disabled={busy} onClick={() => report(d)}>
        <Download size={16} />
        Download report
      </button>
      <small>
        Includes evidence and investigation notes. Review before sharing.
      </small>
      </section>
      </div>
      </div>
    </div>
  );
}
