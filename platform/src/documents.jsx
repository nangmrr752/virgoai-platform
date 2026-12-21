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
      await api(path + "/revise", {
        ...Object.fromEntries(new FormData(e.currentTarget)),
        revision: doc.revision,
      });
      await finish();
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
      <strong>Version history</strong>
      {!history.length && <small>No earlier versions.</small>}
      {history.map((h) => (
        <details key={h.revision}>
          <summary>
            Version {h.revision} · {h.title} ·{" "}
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
