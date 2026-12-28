import { CostPlan } from "./cost-plan.jsx";
import { outlook } from "./cost-plan.js";
import { fmtDate } from "./format.js";
import React, { useState } from "react";
import { ShieldCheck, TriangleAlert } from "lucide-react";

const roles = [
  "member",
  "developer",
  "analyst",
  "builder",
  "reviewer",
  "admin",
];
const modelsText = (ids) =>
  ids?.length ? ids.join(", ") : "Inherit workspace policy";

export function risks(report) {
  const { month: m, agents } = report;
  const findings = [];
  const forecast = outlook(m, report.end);
  if (m.limit && m.tokens < m.limit * 0.8 && forecast?.tokens > m.limit)
    findings.push("Current usage is projected to exceed the monthly token limit.");
  if (m.alert && m.usd < m.alert * 0.8 && forecast?.usd > m.alert)
    findings.push("Priced usage is projected to exceed the monthly USD alert.");
  if (m.limit && m.tokens >= m.limit * 0.8)
    findings.push(
      "Monthly token usage has reached " +
        Math.floor((100 * m.tokens) / m.limit) +
        "% of the workspace limit.",
    );
  if (m.alert && m.usd >= m.alert * 0.8)
    findings.push(
      "Priced usage has reached " +
        Math.floor((100 * m.usd) / m.alert) +
        "% of the monthly USD threshold.",
    );
  if (m.unpriced)
    findings.push(
      "Missing prices for " +
        m.unpriced +
        (m.unpriced === 1 ? " model." : " models.") +
        " Estimated spend excludes that usage.",
    );
  if (report.dlpMode === "off" && !report.screening)
    findings.push(
      "Sensitive data protection and credential screening are both off.",
    );
  const broad = agents.filter(
    (a) =>
      a.tools.includes("agents.delegate") &&
      !a.delegate_ids &&
      !a.require_approval,
  );
  if (broad.length)
    findings.push(
      broad.length +
        (broad.length === 1 ? " agent can" : " agents can") +
        " select any visible specialist without per-call approval.",
    );
  return findings;
}

export function Controls({ r, api, user, models, refresh, money, openPolicy }) {
  const [role, select] = useState("member"),
    [busy, lock] = useState(false),
    [error, warn] = useState("");
  const [ids, choose] = useState([]),
    [inherit, reset] = useState(false);
  const { month: m } = r;
  const pending = r.access.filter((a) => a.status === "pending");
  const active = (name) =>
    r.access.find((a) => a.role === name && a.status === "approved");
  const findings = risks(r);
  const outstanding = r.agents.filter((a) => !a.reviewed_at);
  async function change(path, body) {
    lock(true);
    warn("");
    try {
      await api("admin/governance/" + path, { team: r.team, ...body });
      choose([]);
      reset(false);
      refresh();
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <section className="card stack gov-checks">
        <div className="row wrap">
          <h2>Policy checks</h2>
          <button className="right" onClick={openPolicy}>
            Edit policy
          </button>
        </div>
        <div className="gov-grid">
          <div className="gov-outcome">
            <small>Tokens this month</small>
            <strong>{m.tokens.toLocaleString()}</strong>
            <small>
              {m.limit
                ? "of " + m.limit.toLocaleString()
                : "No workspace limit"}
            </small>
          </div>
          <div className="gov-outcome">
            <small>Priced usage this month</small>
            <strong>{money(m.unpriced && !m.pricedModels ? null : m.usd)}</strong>
            <small>
              {m.alert ? "Alert at " + money(m.alert) : "No USD alert"}
            </small>
          </div>
          <div className="gov-outcome">
            <small>Agent reviews due</small>
            <strong>{outstanding.length}</strong>
            <small>of {r.agents.length} active agents</small>
          </div>
          <div className="gov-outcome">
            <small>Model changes</small>
            <strong>{pending.length}</strong>
            <small>Awaiting a decision</small>
          </div>
        </div>
        <CostPlan report={r} money={money} />
        {findings.map((f) => (
          <div key={f} className="gov-finding">
            <TriangleAlert size={17} />
            {f}
          </div>
        ))}
        <small>
          Month-to-date values use current prices. Alerts appear here at 80% and
          above. USD alerts do not stop inference.
        </small>
      </section>
      <section className="card stack gov-checks">
        <h2>Model access by role</h2>
        <small>
          Rules narrow access for a workspace role. Deployment and workspace
          restrictions always apply. A second administrator must approve
          changes.
        </small>
        <small>
          Blocked during this period · {r.blocks.role_blocks} by role and{" "}
          {r.blocks.workspace_blocks} by workspace model rules.
        </small>
        {error && <p role="alert">{error}</p>}
        {pending.map((p) => (
          <div className="gov-rule" key={p.id}>
            <div>
              <strong>
                #{p.id} · {p.role}
              </strong>
              <small>Current · {modelsText(active(p.role)?.models)}</small>
              <small>Proposed · {modelsText(p.models)}</small>
            </div>
            <div className="row wrap">
              {(Number(user.id) === p.requested_by
                ? ["withdrawn"]
                : ["approved", "rejected"]
              ).map((decision) => (
                <button
                  disabled={busy}
                  key={decision}
                  onClick={() => {
                    if (
                      confirm(
                        "Mark request #" +
                          p.id +
                          " for " +
                          r.team +
                          " as " +
                          decision +
                          "?",
                      )
                    )
                      change("access/" + p.id, { decision });
                  }}
                >
                  {
                    {
                      withdrawn: "Withdraw",
                      approved: "Approve",
                      rejected: "Reject",
                    }[decision]
                  }
                </button>
              ))}
            </div>
          </div>
        ))}
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            change("access", { role, models: inherit ? [] : ids });
          }}
        >
          <div className="row wrap">
            <label>
              Base role
              <select
                value={role}
                onChange={(e) => {
                  select(e.target.value);
                  choose([]);
                  reset(false);
                }}
              >
                {roles.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </label>
            <small>Current · {modelsText(active(role)?.models)}</small>
          </div>
          <div className="row wrap">
            {models.map((model) => (
              <label className="grant" key={model}>
                <input
                  type="checkbox"
                  disabled={inherit}
                  checked={ids.includes(model)}
                  onChange={(e) =>
                    choose(
                      e.target.checked
                        ? [...ids, model]
                        : ids.filter((id) => id !== model),
                    )
                  }
                />
                {model}
              </label>
            ))}
          </div>
          {active(role)?.models.length > 0 && (
            <label className="grant">
              <input
                type="checkbox"
                checked={inherit}
                onChange={(e) => {
                  reset(e.target.checked);
                  choose([]);
                }}
              />
              Restore workspace inheritance
            </label>
          )}
          {r.workspaceModels.length > 0 && (
            <small>Workspace allows {r.workspaceModels.join(", ")}.</small>
          )}
          {ids.length > 0 &&
            r.workspaceModels.length > 0 &&
            !ids.some((id) => r.workspaceModels.includes(id)) && (
              <p role="alert">
                This selection would block all completions for this role.
              </p>
            )}
          <button
            className="primary"
            disabled={
              busy ||
              pending.some((a) => a.role === role) ||
              (!inherit && !ids.length)
            }
          >
            Request model change
          </button>
        </form>
        <details>
          <summary>
            Role decisions in report · {r.access.length - pending.length}
          </summary>
          {r.access
            .filter((a) => a.status !== "pending")
            .map((a) => (
              <p key={a.id}>
                #{a.id} · {a.role} · {a.status} · {modelsText(a.models)} ·{" "}
                {fmtDate(a.decided_at)}
              </p>
            ))}
        </details>
      </section>
      <section className="card stack gov-checks">
        <h2>Agent permission reviews</h2>
        <small>
          Review the current configuration. Editing an agent requires another
          review. Tool-specific approvals still apply.
        </small>
        {r.agents.length === 0 && <small>No active agents.</small>}
        {r.agents.map((a) => (
          <details key={a.id}>
            <summary>
              {a.name} · {a.reviewed_at ? "Reviewed" : "Review due"}
            </summary>
            <div className="stack">
              <small>
                {a.audience} · {a.model} · Memory{" "}
                {a.memory_enabled ? "on" : "off"} ·{" "}
                {a.require_approval
                  ? "Approval for every tool"
                  : "Standard approvals"}
              </small>
              <span>{a.tools.join(", ") || "No tools"}</span>
              {a.tools.includes("agents.delegate") && (
                <small>
                  Delegates ·{" "}
                  {a.delegate_ids
                    ?.map(
                      (id) =>
                        r.agents.find(
                          (other) => Number(other.id) === Number(id),
                        )?.name || "Unavailable",
                    )
                    .join(", ") || "All visible specialists"}
                </small>
              )}
              {a.reviewed_at ? (
                <small>
                  Reviewed by account #{a.reviewer} ·{" "}
                  {fmtDate(a.reviewed_at)}
                </small>
              ) : (
                <button
                  disabled={busy}
                  onClick={() =>
                    change("agents/" + a.id + "/review", {
                      revision: a.revision,
                    })
                  }
                >
                  <ShieldCheck size={16} /> Record review
                </button>
              )}
            </div>
          </details>
        ))}
      </section>
    </>
  );
}
