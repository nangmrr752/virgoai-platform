import React, { useState, useEffect } from "react";
import {
  RefreshCw,
  CircleCheck,
  TriangleAlert,
  Server,
  Cpu,
} from "lucide-react";

const money = (n) =>
  n == null
    ? "Unpriced"
    : n.toLocaleString("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: 4,
      });
const count = (n) => n.toLocaleString();

export function AiOperations({ api, list, openIncident }) {
  const sources = list.filter((c) => c.kind === "prometheus");
  const [connection, select] = useState(sources[0]?.name || "");
  const [data, set] = useState(null),
    [busy, lock] = useState(false),
    [error, warn] = useState(""),
    [opening, start] = useState(false),
    [version, refresh] = useState(0);
  useEffect(() => {
    let live = true,
      timer;
    async function load() {
      lock(true);
      try {
        const result = await api(
          "operations/ai" +
            (connection ? "?connection=" + encodeURIComponent(connection) : ""),
        );
        if (live) {
          set(result);
          warn("");
        }
      } catch (e) {
        if (live) warn(e.message);
      } finally {
        if (live) {
          lock(false);
          timer = setTimeout(load, 60000);
        }
      }
    }
    load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, connection, version]);
  async function incident(name) {
    start(true);
    try {
      const result = await api("operations/ai/incident", { name });
      openIncident(result.id);
    } catch (e) {
      warn(e.message);
    } finally {
      start(false);
    }
  }
  const healthy = data?.services.filter((s) => s.status === "Connected").length;
  return (
    <div className="stack ai-ops">
      <div className="row wrap">
        <h2>AI operations center</h2>
        <button
          className="right"
          disabled={busy}
          onClick={() => refresh((v) => v + 1)}
        >
          <RefreshCw size={16} />
          {busy ? "Checking…" : "Refresh"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {data && (
        <>
          <small>
            {data.team} · Discovery checked{" "}
            {new Date(data.checked).toLocaleTimeString()} · Updates every minute
          </small>
          <div className="ai-stats">
            {[
              [
                "Available services",
                healthy + " / " + data.services.length,
                healthy === data.services.length
                  ? "All checks passed"
                  : "Check service alerts",
              ],
              [
                "Tokens this month",
                count(data.tokens),
                count(data.projectedTokens) + " projected",
              ],
              [
                "Estimated cost",
                money(data.cost),
                data.unpriced
                  ? count(data.unpriced) + " requests without rates"
                  : money(data.projectedCost) + " projected",
              ],
              [
                "Successful retries",
                count(data.traffic.recovered),
                count(data.traffic.failures) + " failed attempts in 24h",
              ],
            ].map(([label, value, note]) => (
              <div className="card stack" key={label}>
                <small>{label}</small>
                <strong>{value}</strong>
                <small>{note}</small>
              </div>
            ))}
          </div>
          <GatewayStatus data={data} />
          {data.activity && <ActivityPanel activity={data.activity} />}
          <div className="ai-panes">
            <section className="card stack">
              <h3 className="row">
                <Server size={18} />
                Model discovery
              </h3>
              {data.services.map((s) => {
                const ok = s.status === "Connected";
                return (
                  <div key={JSON.stringify(s.name)} className="ai-service">
                    <div className="row wrap">
                      {ok ? (
                        <CircleCheck className="ai-ok" size={19} />
                      ) : (
                        <TriangleAlert className="ai-warn" size={19} />
                      )}
                      <strong>{s.name ?? "Deployment endpoint"}</strong>
                      <span className="right">{s.status}</span>
                    </div>
                    <small>
                      {s.issue && s.issue + " · "}{s.ms} ms ·{" "}
                      {s.name === null
                        ? "Default model list"
                        : "Routed provider"}
                    </small>
                    {!ok && openIncident && (
                      <button
                        disabled={opening || busy}
                        onClick={() => incident(s.name)}
                      >
                        Open or create incident
                      </button>
                    )}
                  </div>
                );
              })}
              {data.more && (
                <small>Showing the first eight routed providers by name.</small>
              )}
              <small>
                Discovery checks model lists without sending prompts. Gateway
                failover can try up to three eligible providers. Private pools
                stay private.
              </small>
              <small>
                {count(data.traffic.attempts)} gateway attempts in the last 24
                hours.
              </small>
            </section>
            <section className="card stack">
              <h3 className="row">
                <Cpu size={18} />
                Infrastructure
              </h3>
              {sources.length ? (
                <label>
                  Prometheus
                  <select
                    value={connection}
                    onChange={(e) => {
                      select(e.target.value);
                      set(null);
                    }}
                  >
                    {sources.map((s) => (
                      <option key={s.name}>{s.name}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <small>
                  Connect Prometheus in Admin to see CPU, memory and GPU
                  utilization.
                </small>
              )}
              {["CPU busy", "Memory used", "GPU utilization"].map(
                (label, i) => {
                  const v = data.hardware[i];
                  return (
                    <div key={label}>
                      <div className="row wrap">
                        <span>{label}</span>
                        <strong className="right">
                          {v == null ? "Unavailable" : v.toFixed(1) + "%"}
                        </strong>
                      </div>
                      {v != null && (
                        <progress aria-label={label} value={v} max="100" />
                      )}
                    </div>
                  );
                },
              )}
              <small>
                Aggregated across the selected monitoring source. GPU metrics
                require NVIDIA DCGM.
              </small>
            </section>
          </div>
          <section className="card stack">
            <h3>Model usage this month</h3>
            {data.models.length ? (
              <div className="ai-table">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Model",
                        "Requests",
                        "Tokens",
                        "P95 latency",
                        "Cost",
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.models.map((m) => (
                      <tr key={m.model}>
                        <td>{m.model}</td>
                        <td>{count(m.requests)}</td>
                        <td>{count(m.tokens)}</td>
                        <td>{m.p95 == null ? "—" : count(m.p95) + " ms"}</td>
                        <td>{money(m.usd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <small>No requests recorded this month.</small>
            )}
            <small>
              Month-end projections use the daily average so far, including
              today, and current workspace rates in USD. Missing rates suppress
              cost totals.
            </small>
          </section>
          {data.departments?.length > 0 && (
            <section className="card stack">
              <h3>Workspace comparison</h3>
              <small>Admin view · Active workspaces this month</small>
              <div className="ai-table">
                <table>
                  <thead>
                    <tr>
                      <th>Workspace</th><th>Estimated cost</th>
                      <th>Requests</th>
                      <th>Tokens</th>
                      <th>P95 latency</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.departments.map((row) => (
                      <tr key={row.team}>
                        <td>{row.team}</td><td>{money(row.cost)}</td>
                        <td>{count(row.requests)}</td>
                        <td>{count(Number(row.tokens))}</td>
                        <td>
                          {row.p95 == null ? "—" : count(row.p95) + " ms"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function ActivityPanel({ activity }) {
  const { runs, failures, audit, incidents } = activity;
  return (
    <div className="ai-panes">
      <section className="card stack">
        <h3>Execution monitor</h3>
        <small>Active includes queued runs. Outcomes cover the last 24 hours.</small>
        {["Agents", "Studio"].map(kind => {
          const row = runs?.find(r => r.kind === kind);
          return (
            <div className="ai-service" key={kind}>
              <a href={"#" + kind}>{kind} ↗</a>
              <div className="run-counts">
                {["active", "pending", "completed", "failed"].map(key => (
                  <div key={key}>
                    <strong className={key === "failed" && row?.failed ? "ai-warn" : ""}>
                      {count(row?.[key] ?? 0)}
                    </strong>
                    {key === "pending" ? "Approval" : key}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
        <a href="#Approvals">Review approvals →</a>
        {failures?.length > 0 && (
          <details>
            <summary>Recent failures · latest {failures.length}</summary>
            <p>Check your run history before starting another run. Ask the owner to investigate other runs.</p>
            {failures.map(f => (
              <div key={f.kind + f.id} className="ai-service">
                {f.kind} #{f.id} · {new Date(f.updated).toLocaleString()}
                {f.mine && <p><a href={"#" + f.kind}>Open {f.kind} →</a></p>}
              </div>
            ))}
          </details>
        )}
      </section>
      <section className="card stack">
        <h3>Workspace activity</h3>
        <a href="#Security">{count(incidents)} open security incidents →</a>
        <small>Most recently audited modules · 24 hours</small>
        {audit?.map(e => (
          <div className="row wrap ai-service" key={e.module}>
            <strong>{e.module}</strong>
            <span>{count(e.events)} {e.events === 1 ? "event" : "events"}</span>
            <time className="right">{new Date(e.created).toLocaleTimeString()}</time>
          </div>
        )) ?? <small>No events recorded.</small>}
        <a href="#Admin">Open Admin for audit logs →</a>
      </section>
    </div>
  );
}

function GatewayStatus({ data }) {
  const failed = data.services.filter(s => s.status !== "Connected");
  const { circuits, history } = data;
  return (
    <section className="card stack gateway-status">
      <div className="row wrap">
        <h3>Gateway health</h3>
        <small className="right">Routing on this server</small>
      </div>
      <div role="status">
        {failed.map(s => (
          <div className="gateway-notice" key={JSON.stringify(s.name)}>
            <TriangleAlert size={18} />
            <div>
              <strong>{s.name ?? "Deployment endpoint"} · {s.issue || s.status}</strong>
              <p>{s.status === "Model missing"
                ? "Check the configured model IDs against the provider’s model list."
                : "Model discovery failed. Check connectivity and credentials in Admin, then refresh."}</p>
            </div>
          </div>
        ))}
        {circuits.map(c => (
          <div className="gateway-notice" key={JSON.stringify([c.name,c.model])}>
            <TriangleAlert size={18} />
            <div>
              <strong>{c.name} · {c.model} · {c.outcome}</strong>
              <p>{c.probing ? "Checking recovery." : c.until > Date.now()
                ? "Paused until " + new Date(c.until).toLocaleTimeString() + "."
                : "Waiting for the next eligible request to check recovery."}</p>
            </div>
          </div>
        ))}
        {!circuits.length && !failed.length && <span>Discovery passed. No paused routes.</span>}
      </div>
      <small>
        Requests can try up to three eligible providers. Private pools stay private.
        {data.services.length === 1 && " No routed backup detected. Configure approved providers in Admin → Providers."}
      </small>
      <details>
        <summary>Recent completion attempts · 24 hours</summary>
        {history.length ? history.map((entry,i) => (
          <div className="row wrap ai-service" key={i}>
            <span>{entry.action}</span>
            <small className="right">{new Date(entry.created).toLocaleTimeString()} · {entry.ms} ms</small>
          </div>
        )) : <p>No routed completion attempts recorded.</p>}
        <small>Up to 10 recent attempts across this workspace.</small>
      </details>
    </section>
  );
}
