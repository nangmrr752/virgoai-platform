import React, { useEffect, useState } from "react";
import {
  Network,
  RefreshCw,
  Play,
  Lock,
  Users,
  ArrowRight,
} from "lucide-react";

const teams = [
  [
    "IT service desk",
    "Triage a service request and prepare a support handoff.",
  ],
  [
    "DevOps release",
    "Review rollout readiness, dependencies and rollback plans.",
  ],
  [
    "Security response",
    "Assess incident evidence and propose defensive containment steps.",
  ],
];
const lanes = [
  ["In progress", ["queued", "running"]],
  ["Awaiting approval", ["waiting_approval"]],
  ["Finished", ["succeeded", "failed", "cancelled"]],
];
const time = (value) =>
  new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const state = (status) => status.replaceAll("_", " ");

export function Workforce({
  agents,
  api,
  choose,
  create,
  canBuild,
  refreshApprovals,
}) {
  const [board, set] = useState(null),
    [error, warn] = useState(""),
    [version, refresh] = useState(0);
  const [mine, filter] = useState(false);
  const leads = agents.filter(
    (a) => a.allow_delegation && a.tools.includes("agents.delegate"),
  );
  useEffect(() => {
    let live = true,
      timer;
    async function poll() {
      try {
        const tasks = await api("agents/board");
        if (live) {
          set(tasks);
          warn("");
          refreshApprovals();
        }
      } catch (e) {
        if (live) {
          set(null);
          warn(e.message);
        }
      } finally {
        if (live) timer = setTimeout(poll, 10000);
      }
    }
    poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [version]);
  return (
    <div className="stack workforce">
      <div className="row wrap">
        <h2>Task board</h2>
        <select
          aria-label="Task visibility"
          value={mine ? "mine" : "all"}
          onChange={(e) => filter(e.target.value === "mine")}
        >
          <option value="all">My tasks + shared</option>
          <option value="mine">My tasks</option>
        </select>
        <button className="right" onClick={() => refresh((v) => v + 1)}>
          <RefreshCw /> Refresh
        </button>
      </div>
      <small>
        Up to 60 runs, active first · Updates every 10 seconds. Select a task
        for its timeline.
      </small>
      {error && <p role="alert">{error}</p>}
      {!board && !error && <p>Loading tasks…</p>}
      {board && (
        <div className="work-lanes">
          {lanes.map(([name, statuses]) => {
            const tasks = board.filter(
              (t) => (!mine || t.mine) && statuses.includes(t.status),
            );
            return (
              <section key={name} className="work-lane">
                <h3>
                  {name}
                  <span>{tasks.length}</span>
                </h3>
                {!tasks.length && <small>No tasks</small>}
                {tasks.map((t) => {
                  const agent = agents.find((a) => a.id === Number(t.agent_id));
                  return (
                    <details key={t.id} className="work-task">
                      <summary>
                        <strong>
                          {t.board_title || "Personal task #" + t.id}
                        </strong>
                        <span>
                          {t.name} · {state(t.status)}
                        </span>
                        <small>
                          {t.board_title ? <Users /> : <Lock />}
                          {t.board_title
                            ? t.mine
                              ? "Shared by me"
                              : "Shared"
                            : "Private"}{" "}
                          · {time(t.created_at)}
                        </small>
                      </summary>
                      <ol>
                        <li>
                          #{t.id} · Created {time(t.created_at)}
                        </li>
                        {t.children.map((c) => (
                          <li key={c.id}>
                            {c.name} · {state(c.status)}
                            <br />
                            {time(c.created_at)}
                            {c.completed_at && " – " + time(c.completed_at)}
                          </li>
                        ))}
                        {t.completed_at && (
                          <li>Closed {time(t.completed_at)}</li>
                        )}
                      </ol>
                      {agent && t.mine && (
                        <button onClick={() => choose(agent, true)}>
                          My runs <ArrowRight />
                        </button>
                      )}
                    </details>
                  );
                })}
              </section>
            );
          })}
        </div>
      )}
      <h2>Supervisor teams</h2>
      {leads.map((a) => {
        const specialists = agents.filter(
          (s) =>
            s.id !== a.id && (!a.delegate_ids || a.delegate_ids.includes(s.id)),
        );
        return (
          <article key={a.id} className="card work-team">
            <div>
              <strong>
                <Network /> {a.name}
              </strong>
              <small>
                {a.require_approval
                  ? "Approval before each call"
                  : "Tool approval policy"}{" "}
                ·{" "}
                {a.delegate_ids
                  ? "Named specialists"
                  : "All visible specialists"}
              </small>
            </div>
            <div className="work-links">
              {specialists.map((s) => (
                <button key={s.id} onClick={() => choose(s)}>
                  {s.name}
                </button>
              ))}
              {!specialists.length && <small>No visible specialists</small>}
            </div>
            <button className="primary" onClick={() => choose(a)}>
              <Play /> Assign task
            </button>
          </article>
        );
      })}
      {!leads.length && (
        <small>
          Teams use a supervisor and existing specialists. Create specialists in
          the agent library first.
        </small>
      )}
      {canBuild && (
        <>
          <h3>Create a team from a template</h3>
          <div className="work-templates">
            {teams.map(([name, description]) => (
              <button
                key={name}
                onClick={() =>
                  create({
                    name: name + " supervisor",
                    description,
                    tools: ["agents.delegate"],
                    allow_delegation: true,
                    require_approval: true,
                    instructions:
                      description +
                      " Delegate bounded questions to the selected specialists using only the necessary context. Reconcile their findings and list evidence, uncertainties and recommended human decisions.",
                  })
                }
              >
                <strong>{name} →</strong>
                <small>{description}</small>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
