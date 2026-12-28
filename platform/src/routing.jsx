import React, { useState, useEffect } from "react";
import { ArrowDown, ShieldCheck, Server, AlertTriangle } from "lucide-react";
import "./routing.css";

const labels = {
  Chat: "General chat",
  Coder: "Coding",
  Security: "Security",
  Documents: "Private documents",
  Reasoning: "Complex reasoning",
  Studio: "Studio and automation",
};
const descriptions = {
  Chat: "Applies to regular Chat messages. Document and reasoning rules take priority.",
  Coder: "Choose a coding model for the Coder workspace.",
  Security:
    "An assigned model requires a private endpoint for security chat and incident analysis.",
  Documents:
    "An assigned model keeps Chat knowledge requests and attachments on private inference. Private mode always requires a private endpoint.",
  Reasoning:
    "Users can select this mode in Chat under Sources and tools. Document context takes priority.",
  Studio: "Applies to interactive workflows and scheduled Studio runs.",
};
export function Routing({ teams, user, api, reload }) {
  const [team, select] = useState(user.team),
    [data, set] = useState(null),
    [rules, edit] = useState({}),
    [work, choose] = useState("Chat"),
    [preview, show] = useState(null),
    [error, warn] = useState(""),
    [busy, lock] = useState(false),
    [refresh, tick] = useState(0);
  useEffect(() => {
    let live = true;
    set(null);
    warn("");
    api("admin/routing?team=" + encodeURIComponent(team))
      .then((r) => {
        if (live) {
          set(r);
          edit(r.rules);
        }
      })
      .catch((e) => {
        if (live) warn(e.message);
      });
    return () => {
      live = false;
    };
  }, [team, refresh]);
  useEffect(() => {
    if (!data) return;
    let live = true;
    show(null);
    api("admin/routing", { team, rules, simulate: work })
      .then((result) => {
        if (live) show(result);
      })
      .catch((e) => {
        if (live) show({ blocked: e.message });
      });
    return () => {
      live = false;
    };
  }, [work, rules, data, team]);
  const dirty =
    data && Object.keys(labels).some((k) => rules[k] !== data.rules[k]);
  const discard = () =>
    !dirty || confirm("Discard your unsaved workload changes?");
  async function save() {
    lock(true);
    warn("");
    try {
      const result = await api("admin/routing", {
        team,
        rules,
        revision: data.revision,
      });
      set({ ...data, rules, revision: result.revision });
      await reload();
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="route-editor stack">
      <div className="row wrap">
        <label>
          Workspace
          <select
            value={team}
            disabled={busy}
            onChange={(e) => {
              if (discard()) select(e.target.value);
            }}
          >
            {teams.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </label>
        {data && (
          <small className="right" role="status">
            {dirty ? "Unsaved changes" : "Active · Revision " + data.revision}
          </small>
        )}
        <button
          disabled={busy}
          onClick={() => {
            if (discard()) tick(refresh + 1);
          }}
        >
          Reload
        </button>
      </div>
      {error && <span role="alert">{error}</span>}
      {data && (
        <div className="route-layout">
          <div className="card stack">
            <h2>Workload rules</h2>
            <small>
              Choose a workload to set its model and preview the result before
              saving.
            </small>
            <div className="route-list">
              {Object.entries(labels).map(([id, name]) => (
                <button
                  key={id}
                  aria-pressed={id === work}
                  onClick={() => choose(id)}
                >
                  <span>{name}</span>
                  <small>{rules[id] || "Default"}</small>
                </button>
              ))}
            </div>
            <label>
              Model for {labels[work].toLowerCase()}
              <select
                disabled={busy}
                value={rules[work] || ""}
                onChange={(e) => {
                  const copy = { ...rules };
                  if (e.target.value) copy[work] = e.target.value;
                  else delete copy[work];
                  edit(copy);
                  warn("");
                }}
              >
                <option value="">No override</option>
                {rules[work] && !data.available[work].includes(rules[work]) && (
                  <option disabled value={rules[work]}>
                    {rules[work]} · unavailable
                  </option>
                )}
                {data.available[work].map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </label>
            <small>{descriptions[work]}</small>
          </div>
          <div className="card stack">
            <h2>Route simulator</h2>
            <small>
              Uses the draft rules and default request model. No prompts are
              sent.
            </small>
            {preview ? (
              <div className="route-path" aria-live="polite">
                <div>
                  <small>{labels[work]} · Default model</small>
                  <strong>{data.defaults[work]}</strong>
                </div>
                <ArrowDown />
                <div>
                  <small>Selected model</small>
                  <strong>{preview.model || "Unavailable"}</strong>
                  {preview.required && (
                    <small>
                      <ShieldCheck size={15} /> Private endpoint required
                    </small>
                  )}
                </div>
                <ArrowDown />
                {preview.blocked ? (
                  <div role="alert">
                    <AlertTriangle size={18} />
                    {preview.blocked}
                  </div>
                ) : (
                  <div className="route-target">
                    <small>
                      {preview.internal ? "Private" : "External"} · Eligible
                      destinations
                    </small>
                    {preview.providers.map((name) => (
                      <strong key={name}>
                        <Server size={17} />
                        {name}
                      </strong>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <small>Checking the route…</small>
            )}
            <small>
              Servers rotate within the eligible pool. Availability, request
              content and budget checks apply at runtime.
            </small>
            <button
              className="primary"
              disabled={busy || !dirty}
              onClick={save}
            >
              {busy ? "Saving…" : "Save workspace rules"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
