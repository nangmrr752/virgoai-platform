import React, { useState, useEffect } from "react";
import { AUDIENCES } from "./extras.jsx";
import "./documents.css";

export function DocumentEditor({ doc, api, finish }) {
  const [history, set] = useState([]),
    [error, warn] = useState(""),
    [busy, lock] = useState(false),
    [body, edit] = useState(doc.body);
  const path = "library/" + doc.id;
  useEffect(() => {
    api(path + "/versions")
      .then(set)
      .catch((e) => warn(e.message));
  }, []);
  async function save(e) {
    e.preventDefault();
    lock(true);
    try {
      const review = e.nativeEvent.submitter?.value === "review";
      if (
        review &&
        !confirm(
          "Share this proposed text with workspace administrators for review? The current version stays in use until approval.",
        )
      )
        return;
      await api(path + "/revise", {
        review,
        ...Object.fromEntries(new FormData(e.currentTarget)),
        revision: doc.revision,
      });
      await finish(review);
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <form className="doc-editor stack" onSubmit={save}>
      <div className="row wrap">
        <strong>Version {doc.revision}</strong>
        <small>
          {doc.expired
            ? "Expired"
            : doc.sync_name
              ? "Connected source"
              : "Published"}
        </small>
      </div>
      <label>
        Title
        <input name="title" defaultValue={doc.title} maxLength={120} required />
      </label>
      <label>
        Collection
        <input
          name="collection"
          maxLength={60}
          defaultValue={doc.collection}
          placeholder="e.g. IT support"
        />
      </label>
      <div className="doc-grid">
        <label>
          Audience
          <select name="audience" defaultValue={doc.audience}>
            <option value="private">Only me</option>
            {AUDIENCES.map(([value, name]) => (
              <option value={value} key={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Expires at midnight UTC
          <input
            name="expires_on"
            type="date"
            defaultValue={doc.expires_on || ""}
          />
        </label>
      </div>
      <label>
        Document text
        <textarea
          name="body"
          value={body}
          onChange={(e) => edit(e.target.value)}
          readOnly={!!doc.sync_name}
          rows={7}
          required
          maxLength={50000}
        />
      </label>
      <small>
        {doc.sync_name
          ? "Synced text is read-only. Change the original to update this document."
          : "Changes create a version. Re-index after editing for vector search."}
      </small>
      {error && <p role="alert">{error}</p>}
      <button disabled={busy} className="primary">
        Save changes
      </button>
      {!doc.sync_name && (
        <button disabled={busy} value="review">
          Submit for review
        </button>
      )}
      <strong>Version history</strong>
      {!history.length && <small>No earlier versions.</small>}
      {history.map((h) => (
        <details key={h.revision}>
          <summary>
            Version {h.revision} · {h.title}{" "}
            {h.collection && " · " + h.collection} ·{" "}
            {new Date(h.archived_at).toLocaleDateString()}
          </summary>
          <pre className="build-preview">{h.body}</pre>
          {!doc.sync_name && (
            <button type="button" onClick={() => edit(h.body)}>
              Use this text
            </button>
          )}
        </details>
      ))}
    </form>
  );
}

export function Imports({ api, reload }) {
  const [items, set] = useState(null),
    [busy, lock] = useState(false),
    [error, warn] = useState(""),
    [notice, say] = useState("");
  const load = () => api("admin/knowledge-sources").then(set);
  useEffect(() => {
    load().catch((e) => warn(e.message));
  }, []);
  async function sync(name) {
    lock(true);
    warn("");
    say("");
    try {
      const r = await api("admin/knowledge-sources", { name });
      say("Updated " + name + " · Version " + r.revision);
      await load();
      await reload();
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="doc-editor stack">
      <p>
        Configure a page or file in Admin → Connectors. New imports start
        private. Review the text before sharing it.
      </p>
      <small>
        Reconnecting a changed source makes the document private. Routine
        refresh keeps the current audience. Source permissions do not transfer
        to Virgo.
      </small>
      {error && <span role="alert">{error}</span>}
      {notice && <span role="status">{notice}</span>}
      {items && !items.length && (
        <strong>No enabled sources for this workspace.</strong>
      )}
      {items?.map((x) => (
        <div className="row wrap doc-source" key={x.name}>
          <div>
            <strong>{x.name}</strong>
            <small>
              {x.provider} · {x.hourly ? "Hourly" : "Manual"}
            </small>
            <small>
              {x.synced_at
                ? "Last import " + new Date(x.synced_at).toLocaleString()
                : "Awaiting first import"}
            </small>
            {x.synced_at && (x.changed || x.sync_failed) && (
              <small>Refresh required</small>
            )}
          </div>
          <button
            className="right"
            disabled={busy}
            onClick={() => sync(x.name)}
          >
            {x.synced_at ? "Refresh" : "Import"}
          </button>
        </div>
      ))}
    </div>
  );
}

export function KnowledgePanel({ view, api, semantic, reload }) {
  const [items, set] = useState(null),
    [error, warn] = useState(""),
    [busy, lock] = useState(false);
  const reviews = view === "Reviews",
    answers = view === "My answers";
  const endpoint = reviews
    ? "knowledge/reviews"
    : answers
      ? "knowledge/answers"
      : "knowledge/search";
  async function load(data) {
    lock(true);
    warn("");
    set(null);
    try {
      set(await api(endpoint, data));
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    if (reviews || answers) load();
  }, []);
  async function act(item, patch) {
    if (
      patch.decision === "approve" &&
      !confirm("Publish this revision to the selected audience?")
    )
      return;
    lock(true);
    warn("");
    try {
      await api(endpoint + "/" + item.id, patch);
      set((rows) =>
        reviews
          ? rows.filter((r) => r.id !== item.id)
          : rows.map((r) => (r.id === item.id ? { ...r, ...patch } : r)),
      );
      if (reviews) await reload();
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  const rated = items?.filter((i) => i.useful != null) || [];
  return (
    <section className="stack knowledge-panel">
      <div className="card stack">
        <div className="row wrap">
          <h2>
            {reviews
              ? "Publication reviews"
              : answers
                ? "My cited answers"
                : "Retrieval test"}
          </h2>
          {(reviews || answers) && (
            <button className="right" disabled={busy} onClick={() => load()}>
              Refresh
            </button>
          )}
        </div>
        {reviews ? (
          <small>
            Submit a revision from Manage. A different workspace administrator
            can publish it. After approval, re-index the document for semantic
            search.
          </small>
        ) : answers ? (
          <small>
            Only you can rate your last 20 cited Chat answers.{" "}
            {rated.length
              ? rated.filter((x) => x.useful).length +
                " of " +
                rated.length +
                " rated helpful."
              : "No ratings yet."}
          </small>
        ) : (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              load({
                query: form.get("query"),
                semantic: form.has("semantic"),
              });
            }}
          >
            <small>
              Preview up to five passages using Chat’s search across accessible
              documents and approved runbooks. No answer is generated.
            </small>
            <div className="row wrap">
              <input
                disabled={busy}
                aria-label="Test question"
                required
                minLength={2}
                maxLength={500}
                name="query"
                placeholder="What should we check before a release?"
                onChange={() => set(null)}
              />
              <button className="primary" disabled={busy}>
                Find passages
              </button>
            </div>
            {semantic && (
              <label>
                <input
                  type="checkbox"
                  disabled={busy}
                  name="semantic"
                  onChange={() => set(null)}
                />{" "}
                Include semantic matches using the configured embedding service
              </label>
            )}
          </form>
        )}
        {busy && <small role="status">Working…</small>}
        {error && <p role="alert">{error}</p>}
      </div>
      {items && !items.length && (
        <p role="status">
          {reviews
            ? "No pending reviews."
            : answers
              ? "Ask Chat a question using shared knowledge to see cited answers here."
              : "No passages matched. Try other search terms or check document access and expiry."}
        </p>
      )}
      {items?.map((x, i) => (
        <article className="card stack" key={x.id ?? i}>
          <div className="row wrap">
            <strong>
              {answers ? x.prompt : reviews ? x.title : i + 1 + ". " + x.title}
            </strong>
            <small className="right">
              {reviews
                ? "Based on v" + x.revision
                : answers
                  ? x.model
                  : x.revision
                    ? "v" + x.revision
                    : "Runbook"}
            </small>
          </div>
          {reviews ? (
            <small>
              {x.collection || "Uncategorized"} · Audience {x.audience} ·{" "}
              {x.expires_on ? "Expires " + x.expires_on : "No expiry"} ·{" "}
              {x.stale
                ? "Outdated proposal"
                : new Date(x.created).toLocaleString()}
            </small>
          ) : (
            !answers && (
              <small>
                {x.location || "Section " + x.part} ·{" "}
                {x.matched == null
                  ? "Semantic match"
                  : x.matched +
                    " of " +
                    x.terms +
                    " terms matched" +
                    (x.semantic ? " · Also found by semantic search" : "")}
              </small>
            )
          )}
          <pre className="build-preview">
            {reviews ? x.body : answers ? x.answer : x.text}
          </pre>
          {answers && (
            <small>
              {x.sources
                .map((s) =>
                  [
                    s.title,
                    s.revision && "v" + s.revision,
                    s.location || "§" + s.part,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                )
                .join(" / ")}
            </small>
          )}
          {reviews && (
            <div className="row wrap">
              {(x.mine ? ["withdraw"] : ["approve", "reject"]).map(
                (decision) => (
                  <button
                    key={decision}
                    disabled={busy || (x.stale && decision === "approve")}
                    className={decision === "approve" ? "primary" : ""}
                    onClick={() => act(x, { decision })}
                  >
                    {decision[0].toUpperCase() + decision.slice(1)}
                  </button>
                ),
              )}
            </div>
          )}
          {answers && (
            <div className="row wrap">
              {[true, false].map((useful) => (
                <button
                  key={String(useful)}
                  disabled={busy}
                  aria-pressed={x.useful === useful}
                  onClick={() => act(x, { useful })}
                >
                  {useful ? "Helpful" : "Needs improvement"}
                </button>
              ))}
            </div>
          )}
        </article>
      ))}
    </section>
  );
}
