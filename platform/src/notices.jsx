import React, { useEffect, useRef, useState } from "react";
import { Bell, CircleCheck, ClipboardCheck, Headphones, ShieldAlert } from "lucide-react";
import { requests } from "./approvals.jsx";

const LIMIT = 30;
const icons = {
  "Service Desk": Headphones,
  Security: ShieldAlert,
  Approvals: ClipboardCheck,
};
const ms = (value) => Date.parse(value);

function ago(value) {
  const minutes = Math.floor((Date.now() - ms(value)) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return minutes + " min ago";
  if (minutes < 1440) return Math.floor(minutes / 60) + " h ago";
  return new Date(value).toLocaleDateString([], { month: "short", day: "numeric" });
}

export function Notices({ user, api, openResult }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  // While open: events after this time are marked as new.
  const [since, setSince] = useState(null);
  const root = useRef(null),
    bell = useRef(null),
    panel = useRef(null),
    latest = useRef(0);
  const review = user.modules.includes("Approvals");
  const shown = ["Service Desk", "Security", "Approvals"].some((x) =>
    user.modules.includes(x),
  );
  const isOpen = since !== null;

  async function load() {
    const turn = ++latest.current;
    try {
      const [events, agents, others] = await Promise.all([
        api("notices"),
        review && api("agents/approvals"),
        review && api("approvals"),
      ]);
      const waiting = review
        ? requests(agents, others).map((x) => ({
            key: x.source + x.id,
            page: "Approvals",
            title: x.title,
            what: "Waiting for your decision · " + x.source,
            detail: x.context,
            at: x.time,
          }))
        : [];
      const next = {
        ...events,
        fresh:
          events.fresh +
          waiting.filter((x) => ms(x.at) > ms(events.seen)).length,
        items: [...events.items, ...waiting]
          .sort((a, b) => ms(b.at) - ms(a.at))
          .slice(0, LIMIT),
      };
      // A slower, older answer must not replace a newer one.
      if (turn !== latest.current) return null;
      setData(next);
      setError("");
      return next;
    } catch (e) {
      if (turn === latest.current) setError(e.message);
      return null;
    }
  }
  useEffect(() => {
    if (!shown) return;
    const refresh = () => !document.hidden && load();
    refresh();
    const timer = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      latest.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  async function show() {
    setSince(data?.seen ?? "");
    const next = await load();
    if (!next) return;
    setSince((current) => (current === null ? null : current || next.seen));
    try {
      const { seen } = await api("notices/seen", { until: next.now });
      latest.current++;
      setData((d) => d && { ...d, seen, fresh: 0 });
    } catch {
      // The count stays, and opening the bell again retries.
    }
  }
  const close = (focus) => {
    setSince(null);
    if (focus) bell.current?.focus();
  };
  useEffect(() => {
    if (!isOpen) return;
    panel.current?.focus();
    const onKey = (e) => e.key === "Escape" && close(true);
    const outside = (e) => !root.current?.contains(e.target) && close();
    addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [isOpen]);
  if (!shown) return null;
  const fresh = data?.fresh || 0;
  return (
    <div className="notices" ref={root}>
      <button
        ref={bell}
        aria-label={"Notifications" + (fresh ? `, ${fresh} new` : "")}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => (isOpen ? close() : show())}
      >
        <Bell />
        {fresh > 0 && (
          <span className="notices-count" aria-hidden="true">
            {fresh > 9 ? "9+" : fresh}
          </span>
        )}
      </button>
      {isOpen && (
        <div
          className="notices-panel"
          role="dialog"
          aria-label="Notifications"
          tabIndex={-1}
          ref={panel}
        >
          <h2>Notifications</h2>
          {error && (
            <p className="work-note" role="alert">
              Could not load: {error}
            </p>
          )}
          {!data ? (
            !error && <p className="work-note">Loading…</p>
          ) : !data.items.length ? (
            <p className="work-note">
              <CircleCheck aria-hidden="true" /> You are up to date.
            </p>
          ) : (
            <ul>
              {data.items.map((x) => {
                const Icon = icons[x.page];
                const isNew = since && ms(x.at) > ms(since);
                return (
                  <li key={x.key}>
                    <button
                      data-new={isNew || undefined}
                      onClick={() => {
                        close();
                        openResult(
                          x.page === "Security" ? { ...x, type: "Incidents" } : x,
                        );
                      }}
                    >
                      <Icon aria-hidden="true" />
                      <span>
                        <small>{x.what}</small>
                        <strong>{(x.id ? "#" + x.id + " " : "") + x.title}</strong>
                        {x.detail && <small className="notices-detail">{x.detail}</small>}
                        <small>
                          {isNew && <b>New · </b>}
                          <time dateTime={x.at}>{ago(x.at)}</time>
                        </small>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
