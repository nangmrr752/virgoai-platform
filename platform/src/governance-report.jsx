import React, { useEffect, useState } from "react";
import { Download } from "lucide-react";
import "./governance-report.css";

const number = (n) => Number(n).toLocaleString();
const money = (n) =>
  n === null
    ? "Unpriced"
    : n.toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: n > 0 && n < 0.01 ? 6 : 2,
      });
const notes = [
  "UTC calendar days through the report snapshot.",
  "USD estimates use current workspace prices. Missing rates are excluded.",
  "Endpoint classes describe configured addresses. Unknown means no classification was recorded.",
  "Studio uses the owner's current workspace. Agent permissions reflect current configuration.",
  "Runs and approvals reflect current status for records created in the selected period.",
];
function summary(r) {
  const counts = (values) =>
    Object.entries(values)
      .map(([name, n]) => number(n) + " " + name.replaceAll("_", " "))
      .join(", ") || "No activity";
  const t = r.totals;
  return [
    "Virgo AI governance · " + r.team,
    r.start + " to " + r.end,
    "Policy revision " + r.policyRevision,
    "",
    "Usage",
    number(t.requests) +
      " requests · " +
      number(t.tokens) +
      " tokens · " +
      number(t.estimated) +
      " requests with estimated tokens",
    "Estimated cost · " +
      (t.requests ? money(t.usd) : "No usage") +
      " · " +
      number(t.unpriced) +
      " unpriced requests",
    ...r.endpoints.map(
      (e) =>
        e.label +
        " · " +
        number(e.requests) +
        " requests · " +
        number(e.tokens) +
        " tokens",
    ),
    "",
    "Data protection · current mode " + r.dlpMode,
    number(r.blocks.masked) + " masked requests",
    number(r.blocks.sensitive) + " sensitive or unsupported inputs blocked",
    number(r.blocks.confidential) + " confidential requests blocked",
    "",
    "Oversight",
    r.blocks.total +
      " policy blocks including " +
      r.blocks.credentials +
      " suspected credentials",
    r.agents.length +
      " active agents · " +
      r.agents.filter((a) => a.require_approval).length +
      " configured to require approval · " +
      r.agents.filter((a) => a.allow_delegation).length +
      " can delegate",
    "Agent approval requests · " + counts(r.approvals),
    "",
    "Operations",
    "Studio · " + counts(r.automation),
    "Incident recovery runs · " + counts(r.recovery),
    r.incidents.resolved +
      " incidents resolved" +
      (r.incidents.minutes === null
        ? ""
        : " · median " + r.incidents.minutes + " minutes"),
    "",
    ...notes,
  ].join("\n");
}
function download(report, brief = false) {
  const a = document.createElement("a");
  const content = brief
    ? summary(report)
    : JSON.stringify({ ...report, notes }, null, 2);
  a.href = URL.createObjectURL(
    new Blob([content], {
      type: brief ? "text/plain;charset=utf-8" : "application/json",
    }),
  );
  a.download =
    "governance-" +
    report.end.slice(0, 10) +
    "-" +
    report.days +
    "d" +
    (brief ? ".txt" : ".json");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function Trend({ report }) {
  const [index, highlight] = useState(null);
  const data = Array.from({ length: report.days }, (_, i) => {
    const day = new Date(Date.parse(report.start) + 86400000 * i)
      .toISOString()
      .slice(0, 10);
    return (
      report.daily.find((d) => d.day === day) || { day, tokens: 0, requests: 0 }
    );
  });
  const max = Math.max(1, ...data.map((d) => Number(d.tokens)));
  const selected = data[index] || data.at(-1);
  return (
    <div className="card stack">
      <div className="row wrap">
        <strong>Daily tokens</strong>
        <small className="right">
          {selected.day} · {number(selected.tokens)} tokens ·{" "}
          {number(selected.requests)} requests
        </small>
      </div>
      <div
        className="gov-bars"
        role="group"
        aria-label="Daily token totals in UTC"
      >
        {data.map((d, i) => (
          <button
            key={d.day}
            tabIndex={d === selected ? 0 : -1}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                event.preventDefault();
                const next =
                  event.key === "ArrowRight"
                    ? event.currentTarget.nextElementSibling
                    : event.currentTarget.previousElementSibling;
                next?.focus();
              }
            }}
            onFocus={() => highlight(i)}
            onMouseEnter={() => highlight(i)}
            onClick={() => highlight(i)}
            aria-label={d.day + " · " + number(d.tokens) + " tokens"}
            aria-pressed={d === selected}
          >
            <span style={{ height: (100 * Number(d.tokens)) / max + "%" }} />
          </button>
        ))}
      </div>
      <div className="row">
        <small>{data[0].day}</small>
        <small className="right">{data.at(-1).day} UTC</small>
      </div>
    </div>
  );
}
function Outcome({ title, counts }) {
  return (
    <div className="gov-outcome">
      <strong>{title}</strong>
      {Object.entries(counts).length ? (
        Object.entries(counts).map(([label, value]) => (
          <div className="row" key={label}>
            <span>{label.replaceAll("_", " ")}</span>
            <b className="right">{number(value)}</b>
          </div>
        ))
      ) : (
        <small>No activity recorded</small>
      )}
    </div>
  );
}
function Dashboard({ report: r }) {
  const [group, select] = useState("models");
  const t = r.totals;
  const finished = (r.automation.completed || 0) + (r.automation.failed || 0);
  return (
    <>
      <div className="gov-cards">
        {[
          [
            "Requests",
            number(t.requests),
            number(t.estimated) + " with estimated tokens",
          ],
          ["Tokens", number(t.tokens), r.models.length + " models"],
          [
            "Estimated cost",
            t.requests ? money(t.usd) : "—",
            number(t.unpriced) + " unpriced requests",
          ],
          [
            "Policy blocks",
            number(r.blocks.total),
            number(r.blocks.credentials) + " suspected credentials",
          ],
        ].map(([label, value, detail]) => (
          <div className="card" key={label}>
            <small>{label}</small>
            <strong>{value}</strong>
            <small>{detail}</small>
          </div>
        ))}
      </div>
      <section className="card stack">
        <div className="row wrap">
          <h2>Data protection</h2>
          <span className="tag right">Current mode · {r.dlpMode}</span>
        </div>
        <div className="gov-cards">
          {[
            ["Masked requests", r.blocks.masked],
            ["Sensitive or unsupported inputs blocked", r.blocks.sensitive],
            ["Confidential requests blocked", r.blocks.confidential],
            ["Credential blocks", r.blocks.credentials],
          ].map(([label, value]) => (
            <div className="gov-outcome" key={label}>
              <strong>{number(value)}</strong>
              <small>{label}</small>
            </div>
          ))}
        </div>
        <small>
          Counts include each provider attempt during this period. A single
          conversation can trigger several checks.
        </small>
      </section>
      {t.requests ? (
        <Trend report={r} />
      ) : (
        <p>No model usage recorded during this period.</p>
      )}
      <section className="card stack">
        <div className="row wrap">
          <h2>Usage breakdown</h2>
          <select
            aria-label="Group usage by"
            className="right"
            value={group}
            onChange={(e) => select(e.target.value)}
          >
            <option value="models">Models</option>
            <option value="people">Accounts</option>
            <option value="endpoints">Endpoint type</option>
          </select>
        </div>
        {r[group].map((row) => (
          <div className="gov-usage" key={row.label}>
            <div className="row wrap">
              <strong>{row.label}</strong>
              <b className="right">
                {money(row.usd)}
                {row.unpriced && row.usd !== null ? " (partial)" : ""}
              </b>
            </div>
            <progress
              max={t.tokens || 1}
              value={row.tokens}
              aria-label={row.label + " token share"}
            />
            <small>
              {number(row.tokens)} tokens · {number(row.requests)} requests
            </small>
          </div>
        ))}
        <small>
          Estimates use current USD rates. Missing rates are excluded. Private
          and external describe endpoint addresses. Older usage may be
          unclassified.
        </small>
      </section>
      <section className="card stack">
        <h2>Operations and recovery</h2>
        <div className="gov-grid">
          <Outcome title="Studio runs" counts={r.automation} />
          <Outcome title="Linked recovery runs" counts={r.recovery} />
          <Outcome title="Agent tool approvals" counts={r.approvals} />
          <Outcome
            title="Incident resolution"
            counts={
              r.incidents.resolved
                ? {
                    Resolved: r.incidents.resolved,
                    "Median minutes": r.incidents.minutes,
                  }
                : {}
            }
          />
        </div>
        {finished > 0 && (
          <strong>
            {Math.round((100 * (r.automation.completed || 0)) / finished)}%
            Studio success · {number(finished)} completed or failed runs
          </strong>
        )}
        <small>
          Runs and requests are grouped by creation date and current status.
          Studio uses the owner’s current workspace. Resolution time covers
          incidents resolved in this period.
        </small>
      </section>
      <section className="card stack">
        <h2>Active agent permissions · {r.agents.length}</h2>
        {r.agents.map((a) => (
          <details key={a.name}>
            <summary>
              {a.name} · {a.audience} · {a.tools.length} tools
            </summary>
            <p>
              Approval required by agent setting ·{" "}
              {a.require_approval ? "Yes" : "No"}
              <br />
              Delegation · {a.allow_delegation ? "Allowed" : "Off"}
            </p>
            <small>{a.tools.join(", ") || "No tools assigned"}</small>
          </details>
        ))}
        <small>
          Current settings. Workspace and tool rules may impose additional
          restrictions.
        </small>
      </section>
      <div className="row wrap">
        <button onClick={() => download(r, true)}>
          <Download size={16} /> Executive summary
        </button>
        <button onClick={() => download(r)}>
          <Download size={16} /> Export JSON
        </button>
        <small>
          Only JSON includes account emails and agent permissions. Keep it
          private.
        </small>
      </div>
    </>
  );
}
export function GovernanceReport({ team, api }) {
  const [days, range] = useState(30),
    [report, set] = useState(null),
    [error, warn] = useState("");
  useEffect(() => {
    let active = true;
    api(
      "admin/governance/report?team=" +
        encodeURIComponent(team) +
        "&days=" +
        days,
    )
      .then((r) => {
        if (active) set(r);
      })
      .catch((e) => {
        if (active) warn(e.message);
      });
    return () => {
      active = false;
    };
  }, [team, days]);
  return (
    <div className="gov-report stack">
      <div className="row wrap">
        <h2>Workspace activity</h2>
        <div className="tabs right">
          {[7, 30, 90].map((n) => (
            <button
              key={n}
              aria-pressed={days === n}
              onClick={() => {
                if (n !== days) {
                  set(null);
                  warn("");
                  range(n);
                }
              }}
            >
              {n} days
            </button>
          ))}
        </div>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : report ? (
        <Dashboard report={report} />
      ) : (
        <small>Loading activity…</small>
      )}
    </div>
  );
}
