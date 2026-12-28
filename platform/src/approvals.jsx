import { fmtDate } from "./format.js";
import React, { useEffect, useState } from "react";
import { ClipboardCheck, RefreshCw } from "lucide-react";

import { requests } from "./approvals-data.js";
export { requests };
export function Approvals({ api, user }) {
  const [items, setItems] = useState([]),
    [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(true),
    [error, setError] = useState(""),
    [message, say] = useState("");
  const [past, showPast] = useState(false);
  async function refresh() {
    setBusy(true);
    setError("");
    try {
      const [agents, others, recent] = await Promise.all([
        api("agents/approvals"),
        api("approvals"),
        api("approvals/history"),
      ]);
      setItems(requests(agents, others));
      setHistory(recent);
    } catch (e) {
      setItems([]);
      setHistory([]);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  async function decide(e, item) {
    e.preventDefault();
    if (!e.nativeEvent.submitter) return;
    const ok = e.nativeEvent.submitter?.value === "approve";
    const note = e.currentTarget.elements.note.value;
    if (
      busy ||
      !confirm(
        (ok ? "Approve " : "Reject ") +
          item.source +
          " request #" +
          item.id +
          "?",
      )
    )
      return;
    setBusy(true);
    say("");
    setError("");
    try {
      await api(item.path, { ...item.payload(ok), note });
      say(
        item.source +
          " request #" +
          item.id +
          (ok ? " approved." : " rejected."),
      );
      await refresh();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <section className="review-center stack">
      <div className="row wrap">
        <h1>Approvals</h1>
        <button
          className="right"
          disabled={busy}
          onClick={() => {
            say("");
            refresh();
          }}
        >
          <RefreshCw /> Refresh
        </button>
      </div>
      <p>
        {user.role === "admin"
          ? "Review your requests, team MCP calls, security triage, remediation plans and runbooks."
          : user.role === "reviewer" || user.grants?.includes("MCPReview")
            ? "Review your requests and non-admin MCP calls in your workspace."
            : "Review requests you are authorized to decide."}
      </p>
      <div className="view-tabs">
        <button aria-pressed={!past} onClick={() => showPast(false)}>
          Pending ({items.length})
        </button>
        <button aria-pressed={past} onClick={() => showPast(true)}>
          My decisions
        </button>
      </div>
      {error && <span role="alert">{error}</span>}
      {message && <span role="status">{message}</span>}
      {busy && <small role="status">Updating approvals…</small>}
      {past ? (
        <>
          <small>
            Your 50 most recent decisions since review history was enabled.
          </small>
          {history.map((h) => (
            <article className="card stack" key={h.source + h.request_id}>
              <strong>
                {h.source} #{h.request_id} ·{" "}
                {h.approved ? "Approved" : "Rejected"}
              </strong>
              <small>
                {h.source === "Security" ? "Incident" : "Run"} #{h.run_id} ·{" "}
                {fmtDate(h.decided_at)}
              </small>
              {h.note && <p>{h.note}</p>}
            </article>
          ))}
          {!busy && !error && !history.length && <p>No decisions yet.</p>}
        </>
      ) : (
        <>
          {!busy && !error && !items.length && (
            <div className="card row">
              <ClipboardCheck />
              <span>No requests are waiting for your review.</span>
            </div>
          )}
          {items.map((item) => (
            <details className="card" key={item.source + item.id}>
              <summary>
                <strong>
                  {item.source} #{item.id} · {item.title}
                </strong>
                <div>{item.context}</div>
                <small>
                  {fmtDate(item.time)}
                  {item.expires &&
                    " · Expires " + fmtDate(item.expires)}
                </small>
              </summary>
              <form className="stack" onSubmit={(e) => decide(e, item)}>
                <pre>{item.detail}</pre>
                <p>{item.effect}</p>
                <label>
                  Private decision note (optional)
                  <textarea
                    rows={2}
                    name="note"
                    maxLength={500}
                    placeholder="Leave out secrets and personal data"
                  />
                </label>
                <div className="row wrap">
                  <button
                    type="submit"
                    value="approve"
                    className="primary"
                    disabled={busy || item.paused}
                  >
                    Approve
                  </button>
                  <button type="submit" value="reject" disabled={busy}>
                    Reject
                  </button>
                </div>
              </form>
            </details>
          ))}
        </>
      )}
    </section>
  );
}
