import React, { useEffect, useState } from "react";
import {
  Activity,
  ClipboardCheck,
  Cpu,
  Headphones,
  RefreshCw,
  Workflow,
  ChartColumn,
} from "lucide-react";
import { fmtNumber as number, fmtTime } from "./format.js";
import "./command-center.css";

function Metric({ icon: Icon, label, value, note, attention }) {
  return (
    <div className="cc-metric" data-attention={attention || undefined}>
      <div>
        <Icon size={17} aria-hidden="true" />
        {label}
      </div>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}

export function CommandCenter({ api, user, t }) {
  const [snapshot, set] = useState(null),
    [models, discovered] = useState(null),
    [team, select] = useState(""),
    [error, fail] = useState(false),
    [busy, loading] = useState(true),
    [revision, reload] = useState(0);
  useEffect(() => {
    let live = true,
      pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      loading(true);
      const stats = api("admin/command-center")
        .then((data) => {
          if (live) {
            set(data);
            fail(false);
          }
        })
        .catch(() => {
          if (live) fail(true);
        });
      const list = api("admin/models")
        .then((data) => {
          if (live) discovered(data.length);
        })
        .catch(() => {
          if (live) discovered(-1);
        });
      await Promise.all([stats, list]);
      pending = false;
      if (live) loading(false);
    }
    refresh();
    const timer = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [revision]);
  const teams = snapshot?.teams || [],
    selected = teams.find((x) => x.team === team);
  const visible = selected ? [selected] : teams;
  const sum = (key) =>
    visible.reduce((total, row) => total + Number(row[key]), 0);
  const approvals = (row) => row.reviews + row.pending;
  const reached = (row) =>
    Number(row.budget) > 0 && Number(row.tokens) >= Number(row.budget);
  const text = (key, values) => t("center." + key, values);
  const local = selected?.team === user.team;
  return (
    <div className="cc-panel card" role="region" aria-labelledby="cc-title">
      <div className="cc-head">
        <div>
          <h2 id="cc-title">{text("title")}</h2>
          <small>
            {snapshot
              ? text("updated", { time: fmtTime(snapshot.at) })
              : busy
                ? text("loading")
                : text("unavailable")}
          </small>
        </div>
        <div className="cc-controls">
          <select
            aria-label={text("scope")}
            value={selected?.team || ""}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">{text("all")}</option>
            {teams.map((x) => (
              <option key={x.team} value={x.team}>{x.team}</option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy}
            aria-label={text("refresh")}
            onClick={() => reload((n) => n + 1)}
          >
            <RefreshCw size={17} />
          </button>
        </div>
      </div>
      {error && <p role="alert">{text(snapshot ? "stale" : "unavailable")}</p>}
      <div className="cc-grid">
        <Metric
          icon={Cpu}
          label={text("models")}
          value={models === null || models < 0 ? "—" : number(models)}
          note={text(
            models === null
              ? "loading"
              : models < 0
                ? "modelError"
                : "discovered",
          )}
          attention={models !== null && models <= 0}
        />
        {snapshot && (
          <>
            <Metric
              icon={Activity}
              label={text("health")}
              value={
                sum("monitors")
                  ? number(sum("monitors") - sum("down") - sum("stale")) +
                    " / " +
                    number(sum("monitors"))
                  : "—"
              }
              note={
                sum("monitors")
                  ? text("status", {
                      down: number(sum("down")),
                      stale: number(sum("stale")),
                    })
                  : text("none")
              }
              attention={sum("down") + sum("stale") > 0}
            />
            <Metric
              icon={Headphones}
              label={text("tickets")}
              value={number(sum("tickets"))}
              note={text("late", { n: number(sum("overdue")) })}
              attention={sum("overdue") > 0}
            />
            <Metric
              icon={ClipboardCheck}
              label={text("pending")}
              value={number(sum("reviews") + sum("pending"))}
              note={text("split", {
                desk: number(sum("reviews")),
                studio: number(sum("pending")),
              })}
            />
            <Metric
              icon={Workflow}
              label={text("failed")}
              value={number(sum("failed"))}
              note={text("period")}
              attention={sum("failed") > 0}
            />
            <Metric
              icon={ChartColumn}
              label={text("tokens")}
              value={number(sum("tokens"))}
              note={
                selected
                  ? Number(selected.budget)
                    ? text("limit", { n: number(selected.budget) })
                    : text("unlimited")
                  : text("limits", {
                      n: number(visible.filter(reached).length),
                    })
              }
              attention={visible.some(reached)}
            />
          </>
        )}
      </div>
      <div className="cc-links">
        <a href="#Admin/models">{text("modelLink")}</a>
        <a href="#Admin/usage">{text("usage")}</a>
        {local && (
          <>
            <a href="#Observe/uptime">{text("uptime")}</a>
            <a href="#Respond/service-desk">{text("desk")}</a>
          </>
        )}
        <a href="#Respond/approvals">{text("mine")}</a>
      </div>
      {teams.length > 1 && (
        <details>
          <summary>{text("compare", { n: number(teams.length) })}</summary>
          <div
            className="cc-table"
            tabIndex={0}
            role="region"
            aria-label={text("scope")}
          >
            <table>
              <thead>
                <tr>
                  {[
                    "scope",
                    "down",
                    "unknown",
                    "lateHeader",
                    "pending",
                    "lastDay",
                    "tokens",
                  ].map((k) => (
                    <th key={k} scope="col">
                      {text(k)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {teams.map((x) => (
                  <tr key={x.team} data-selected={selected === x || undefined}>
                    <th scope="row">{x.team}</th>
                    {[
                      x.down,
                      x.stale,
                      x.overdue,
                      approvals(x),
                      x.failed,
                      x.tokens,
                    ].map((n, i) => (
                      <td key={i}>{number(n)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
