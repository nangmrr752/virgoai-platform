import { CommandCenter } from "./command-center.jsx";
import React, { useEffect, useState } from "react";
import { Download, Plus } from "lucide-react";
import { fmtDay, fmtMonthDay, fmtNumber, fmtPercent, plural } from "./format.js";
import { MyWork } from "./my-work.jsx";
import { Onboarding } from "./onboarding.jsx";
export function Overview({ user, org, go, fail, icons, api, openResult, t = (key) => key }) {
  const [days, period] = useState(7),
    [data, set] = useState(null),
    [filter, select] = useState("");
  useEffect(() => {
    let live = true;
    set(null);
    api("activity?days=" + days)
      .then((x) => live && set(x))
      .catch((e) => {
        if (live) {
          fail(e);
          set([]);
        }
      });
    return () => {
      live = false;
    };
  }, [days]);
  const modules = Object.keys(icons).filter((m) => user.modules.includes(m));
  const rows = (data || []).filter((r) => !filter || r.module === filter);
  const sum = (list, k = "total") => list.reduce((s, r) => s + r[k], 0);
  const total = sum(rows),
    failed = sum(rows, "failures");
  const today = new Date().toISOString().slice(0, 10);
  const points = Array.from({ length: days }, (_, i) => {
    const date = new Date(Date.parse(today) - (days - 1 - i) * 86400000)
      .toISOString()
      .slice(0, 10);
    const list = rows.filter((x) => x.day === date);
    return { date, value: sum(list), failed: sum(list, "failures") };
  });
  // Round the axis up to a clean, even number.
  const max = Math.max(2, ...points.map((p) => p.value)),
    unit = 10 ** Math.floor(Math.log10(max));
  const top =
    [1, 2, 3, 4, 5, 6, 8, 10].map((n) => n * unit).find((n) => n >= max && n % 2 === 0) ||
    max * 2;
  const step = days === 7 ? 1 : days / 6;
  const byModule = [...new Set(rows.map((r) => r.module))]
    .map((name) => {
      const list = rows.filter((r) => r.module === name);
      return { name, total: sum(list), failed: sum(list, "failures") };
    })
    .sort((a, b) => b.total - a.total);
  const csv = [
    "Date UTC,Module,Events,Failures,Mean ms",
    ...rows.map((r) =>
      [r.day, r.module, r.total, r.failures, r.latency].join(","),
    ),
  ].join("\n");
  return (
    <section className="overview stack">
      <div className="overview-head">
        <div>
          <h1>{t("overview.title")}</h1>
          <small>
            {org.name} · {user.team}
          </small>
        </div>
        <button className="primary" onClick={() => go("Chat")}>
          <Plus /> {t("overview.newChat")}
        </button>
      </div>
      <Onboarding api={api} t={t} fail={fail} />
      {user.modules.includes("Admin") && <CommandCenter user={user} api={api} t={t} />}
      <MyWork user={user} api={api} go={go} openResult={openResult} />
      <div className="row wrap page-head">
        <h2>{user.role === "admin" ? t("overview.workspaceActivity") : t("overview.myActivity")}</h2>
        <select
          className="right compact"
          value={days}
          aria-label={t("overview.reportingPeriod")}
          onChange={(e) => period(+e.target.value)}
        >
          {[7, 30, 90].map((n) => (
            <option value={n} key={n}>
              {t("overview.lastDays", { days: fmtNumber(n) })}
            </option>
          ))}
        </select>
      </div>
      <div className="kpis">
        {[
          ["Events", fmtNumber(total)],
          [
            "Success rate",
            total ? fmtPercent((total - failed) / total, 1) : "—",
          ],
          ["Failures", fmtNumber(failed)],
        ].map(([name, value]) => (
          <div key={name} className="card">
            <small>{name}</small>
            <strong>{data ? value : "…"}</strong>
          </div>
        ))}
      </div>
      <div className="activity-grid">
        <div className="card activity-chart">
          <div className="row wrap">
            <h2>Daily events</h2>
            <small className="legend">
              <i /> Succeeded <i data-failed /> Failed
            </small>
            <select
              className="right compact"
              value={filter}
              aria-label="Filter activity"
              onChange={(e) => select(e.target.value)}
            >
              <option value="">All modules</option>
              {modules.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </div>
          <div
            className="bars"
            role="img"
            aria-label={total + " events in " + days + " days, " + failed + " failed"}
          >
            <div className="bars-axis" aria-hidden="true">
              <span>{top}</span>
              <span>{top / 2}</span>
              <span>0</span>
            </div>
            <div className="bars-plot" data-days={days}>
              {points.map(({ date, value, failed }, i) => (
                <div className="bars-day" key={date}>
                  <div className="bars-stack">
                    {failed > 0 && (
                      <i data-failed style={{ height: (failed / top) * 100 + "%" }} />
                    )}
                    {value > failed && (
                      <i style={{ height: ((value - failed) / top) * 100 + "%" }} />
                    )}
                  </div>
                  <span className="bars-tip" data-edge={i < days / 2 ? "left" : "right"}>
                    <strong>{plural(value, "event")}</strong>
                    {fmtDay(date + "T12:00")} · {failed} failed
                  </span>
                  <small data-alt={((days - 1 - i) / step) % 2 === 1 || undefined}>
                    {(days - 1 - i) % step === 0 && fmtMonthDay(date + "T12:00")}
                  </small>
                </div>
              ))}
            </div>
          </div>
          <div className="row">
            <small>{total ? "Days are in UTC" : "No activity recorded"}</small>
            <a
              className="right row"
              download="virgo-activity.csv"
              href={"data:text/csv;charset=utf-8," + encodeURIComponent(csv)}
            >
              <Download />
              CSV
            </a>
          </div>
        </div>
        <div className="card activity-modules">
          <h2>By module</h2>
          {!byModule.length ? (
            <p>{data ? "No activity in this period." : "Loading…"}</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Module</th>
                  <th>Events</th>
                  <th>Failed</th>
                </tr>
              </thead>
              <tbody>
                {byModule.map((m) => (
                  <tr key={m.name}>
                    <td>
                      {m.name}
                      <i style={{ width: (m.total / byModule[0].total) * 100 + "%" }} />
                    </td>
                    <td>{m.total}</td>
                    <td data-failed={m.failed > 0 || undefined}>{m.failed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {rows.length > 0 && (
        <details className="card breakdown">
          <summary>Activity details</summary>
          <table>
            <thead>
              <tr>
                <th>Day</th>
                <th>Module</th>
                <th>Events</th>
                <th>Failed</th>
                <th>Average time</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.day + r.module}>
                  <td>{fmtDay(r.day + "T12:00")}</td>
                  <td>{r.module}</td>
                  <td>{r.total}</td>
                  <td>{r.failures}</td>
                  <td>{r.latency != null ? r.latency + " ms" : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}
