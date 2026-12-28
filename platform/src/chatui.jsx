import React, { useState } from "react";
import {
  Plus,
  Search,
  Star,
  Pencil,
  MessageSquare,
  CircleCheck,
  CircleX,
  LoaderCircle,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Trash2,
} from "lucide-react";

const NEW_FOLDER = "new";
function askFolder(name = "") {
  return prompt("Folder name", name)?.trim().slice(0, 60);
}
function Conversation({ t, folders, current, busy, select, save, move }) {
  return (
    <div
      className="thread-item"
      aria-current={t.thread === current ? "true" : undefined}
    >
      <button
        className="thread-open"
        data-no-localize
        disabled={busy}
        title={t.title}
        onClick={() => select(t)}
      >
        <MessageSquare />
        <span>{t.title}</span>
      </button>
      <span className="thread-actions">
        <button
          aria-label={t.favorite ? "Unpin" : "Pin"}
          aria-pressed={t.favorite}
          onClick={() => save({ ...t, favorite: !t.favorite })}
        >
          <Star fill={t.favorite ? "currentColor" : "none"} />
        </button>
        <span className="thread-move" title="Move to folder">
          <FolderInput aria-hidden="true" />
          <select
            aria-label={"Move " + t.title + " to folder"}
            value={t.folder ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              if (v !== NEW_FOLDER) return move(t, v ? Number(v) : null);
              const name = askFolder();
              if (name) move(t, null, name);
            }}
          >
            <option value="">No folder</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id} data-no-localize>
                {f.name}
              </option>
            ))}
            <option value={NEW_FOLDER}>New folder…</option>
          </select>
        </span>
        <button
          aria-label="Rename"
          onClick={() => {
            const title = prompt("Conversation title", t.title);
            if (title?.trim()) save({ ...t, title });
          }}
        >
          <Pencil />
        </button>
      </span>
    </div>
  );
}

// Searchable conversations by folder; shared by the sidebar and history panel.
export function Conversations({
  label,
  threads,
  folders,
  saveFolder,
  startIn,
  ...row
}) {
  const [filter, set] = useState("");
  const store = "closedFolders:" + label;
  const [closed, setClosed] = useState(() => {
    try {
      const saved = JSON.parse(localStorage[store] || "[]");
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });
  const query = filter.trim().toLowerCase();
  const matches = (s) => s.toLowerCase().includes(query);
  const known = new Map(folders.map((f) => [f.id, f.name]));
  // A folder's name also finds everything filed in it.
  const shown = threads.filter(
    (t) => matches(t.title) || matches(known.get(t.folder) || ""),
  );
  const loose = shown.filter((t) => !known.has(t.folder));
  const list = (items) =>
    items.map((t) => (
      <Conversation key={t.thread} t={t} folders={folders} {...row} />
    ));
  const toggle = (id) => {
    const next = closed.includes(id)
      ? closed.filter((x) => x !== id)
      : [...closed, id];
    setClosed(next);
    localStorage[store] = JSON.stringify(next);
  };
  const groups = [
    ["Pinned", loose.filter((t) => t.favorite)],
    ["Recent", loose.filter((t) => !t.favorite)],
  ];
  const visible = folders.filter(
    (f) => !query || matches(f.name) || shown.some((t) => t.folder === f.id),
  );
  return (
    <>
      <div className="threads-find">
        <label className="threads-search">
          <Search />
          <input
            type="search"
            placeholder="Search"
            aria-label={"Search " + label.toLowerCase()}
            value={filter}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <button
          aria-label="New folder"
          title="New folder"
          onClick={() => {
            const name = askFolder();
            if (name) saveFolder({ name });
          }}
        >
          <FolderPlus />
        </button>
      </div>
      {!!query && (
        <button
          className="threads-deep"
          onClick={() =>
            dispatchEvent(new CustomEvent("virgo:search", { detail: filter.trim() }))
          }
        >
          <Search /> Search inside messages
        </button>
      )}
      <div className="threads-scroll">
        {!threads.length && (
          <p className="threads-empty">No conversations yet.</p>
        )}
        {!!query && !shown.length && !visible.length && (
          <p className="threads-empty">No matches.</p>
        )}
        {groups.slice(0, 1).map(group)}
        {visible.map((f) => {
          const items = shown.filter((t) => t.folder === f.id);
          const open = !!query || !closed.includes(f.id);
          return (
            <div key={f.id} className="threads-group">
              <div className="thread-item thread-folder">
                <button
                  className="thread-open"
                  data-no-localize
                  aria-expanded={open}
                  title={f.name}
                  onClick={() => toggle(f.id)}
                >
                  {open ? <FolderOpen /> : <Folder />}
                  <span>{f.name}</span>
                  <small>{items.length}</small>
                </button>
                <span className="thread-actions">
                  <button
                    aria-label={"New conversation in " + f.name}
                    title="New conversation here"
                    disabled={row.busy}
                    onClick={() => startIn(f)}
                  >
                    <Plus />
                  </button>
                  <button
                    aria-label={"Rename folder " + f.name}
                    onClick={() => {
                      const name = askFolder(f.name);
                      if (name) saveFolder({ id: f.id, name });
                    }}
                  >
                    <Pencil />
                  </button>
                  <button
                    aria-label={"Delete folder " + f.name}
                    onClick={() =>
                      confirm(
                        `Delete the folder "${f.name}"? Its conversations are kept.`,
                      ) && saveFolder({ id: f.id, remove: true })
                    }
                  >
                    <Trash2 />
                  </button>
                </span>
              </div>
              {open && (
                <div className="thread-filed">
                  {items.length ? (
                    list(items)
                  ) : (
                    <p className="threads-empty">Empty folder</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {groups.slice(1).map(group)}
      </div>
    </>
  );
  function group([name, items]) {
    return (
      !!items.length && (
        <div key={name} className="threads-group">
          <small>{name}</small>
          {list(items)}
        </div>
      )
    );
  }
}

// Persistent conversation list (Chat and Coder on wide screens).
export function ThreadList({ create, ...props }) {
  return (
    <nav className="threads" aria-label={props.label}>
      <button
        className="primary threads-new"
        disabled={props.busy}
        onClick={create}
      >
        <Plus />
        {props.label === "Coder sessions" ? "New session" : "New chat"}
      </button>
      <Conversations {...props} />
    </nav>
  );
}

const ideas = {
  Chat: [
    "Summarize a document I attach",
    "Draft a clear email to my team",
    "Explain a concept in simple terms",
    "Plan the steps for a project",
  ],
  Security: [
    "Triage the most severe open incident",
    "Summarize today's incidents for my manager",
    "Which incidents look related?",
    "Write a detection rule for repeated SSH failures",
  ],
  Coder: [
    "Review this function for bugs",
    "Write unit tests for this code",
    "Explain this stack trace",
    "Refactor this for readability",
  ],
};
export function Suggestions({ page, use }) {
  const list = ideas[page];
  if (!list) return null;
  return (
    <div className="suggestions">
      {list.map((text) => (
        <button key={text} type="button" onClick={() => use(text)}>
          {text}
        </button>
      ))}
    </div>
  );
}

// Tool calls as a step list, live while running and as a record afterwards.
export function Steps({ items }) {
  if (!items?.length) return null;
  return (
    <ol className="steps">
      {items.map((s, i) => (
        <li key={i} data-state={s.state}>
          {s.state === "running" ? (
            <LoaderCircle className="spin" />
          ) : s.state === "failed" ? (
            <CircleX />
          ) : (
            <CircleCheck />
          )}
          <span>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

export function Typing({ label }) {
  return (
    <div className="typing" role="status" aria-label={label}>
      <i />
      <i />
      <i />
      <small>{label}</small>
    </div>
  );
}
