import { fmtDate } from "./format.js";
import React, { useEffect, useState } from "react";
import "./commander.css";

export function Commander({ detail: d, api, user, refresh }) {
  const i = d.incident;
  const [data, setData] = useState(null);
  const [busy, lock] = useState(false);
  const [error, warn] = useState("");
  const base = "security/incidents/" + i.id + "/commander";
  async function load() {
    try { setData(await api(base)); }
    catch (e) { warn(e.message); }
  }
  useEffect(() => { load(); }, [i.id]);
  async function act(path, body) {
    lock(true); warn("");
    try { setData(await api(base + path, body || {})); refresh?.(i.id); }
    catch (e) { warn(e.message); } finally { lock(false); }
  }
  const b = data?.commander?.brief;
  const speak = () => {
    try {
      const u = new SpeechSynthesisUtterance(b.voiceBrief);
      u.rate = 1.02;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch { warn("Voice playback is not available in this browser."); }
  };
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); } catch { warn("Copy failed."); } };
  return (
    <section className="stack commander">
      <div className="commander-head">
        <strong>AI incident commander</strong>
        <span className="commander-badge">{b ? "brief v" + data.commander.version : "auto-triage"}</span>
        <span className="commander-tools">
        <button disabled={busy} onClick={() => act("/generate")}>Regenerate brief</button>
        {b && <button disabled={busy} onClick={speak}>▶ Voice brief</button>}
        </span>
      </div>
      {error && <p className="error">{error}</p>}
      {!b && !error && <p className="muted">Generating commander brief…</p>}
      {b && <>
        <p className="commander-brief">{b.brief}</p>
        <div className="commander-grid">
          <div>
            <strong>Severity</strong>
            <p>{i.severity} → suggested <b>{b.severity.severity}</b><br /><small>{b.severity.reasons.join("; ")}</small></p>
            <strong>Roles</strong>
            <p><small>Commander: {b.roles.commander || "unassigned"} · Comms: {b.roles.comms || "assign"} · Operations: {b.roles.operations || "assign"}</small></p>
            <strong>Duplicates</strong>
            <p><small>{b.duplicates.length ? b.duplicates.map((x) => `#${x.id} (${Math.round(x.score * 100)}%${x.likely ? ", likely" : ""})`).join(" · ") : "None likely"}</small></p>
          </div>
          <div>
            <strong>Proposed actions — human approval required</strong>
            {b.actions.map((a) => (
              <div className="commander-action" key={a.key}>
                <span>{a.label}<br /><small>{a.detail} · {a.status}{a.decided_by ? " by " + a.decided_by : ""}</small></span>
                {a.status === "proposed" && <>
                  <button disabled={busy} onClick={() => act("/action", { key: a.key, decision: "approved" })}>Approve</button>
                  <button disabled={busy} onClick={() => act("/action", { key: a.key, decision: "rejected" })}>Reject</button>
                </>}
              </div>
            ))}
          </div>
        </div>
        <div className="commander-grid">
          <div>
            <strong>Comms drafts</strong>
            <p><small>Status page:</small><br />{b.comms.status} <button onClick={() => copy(b.comms.status)}>Copy</button></p>
            <p><small>Slack:</small><br /><span style={{ whiteSpace: "pre-wrap" }}>{b.comms.slack}</span> <button onClick={() => copy(b.comms.slack)}>Copy</button></p>
          </div>
          <div>
            <strong>Commander checklist</strong>
            {b.checklist.map((c) => (
              <label className="commander-check" key={c.key}>
                <input type="checkbox" checked={!!c.done} disabled={busy}
                  onChange={(e) => act("/checklist", { key: c.key, done: e.target.checked })} />
                <span><b>{c.role}</b> · {c.label}{c.by ? <small> — {c.by}</small> : null}</span>
              </label>
            ))}
          </div>
        </div>
        {b.timeline?.length > 0 && <div>
          <strong>Timeline brief</strong>
          {b.timeline.slice(0, 6).map((t, n) => (
            <p key={n}><small>{t.at ? fmtDate(t.at) : ""} · {t.action} — {t.body}</small></p>
          ))}
        </div>}
      </>}
    </section>
  );
}
