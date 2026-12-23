import React, { useEffect, useState } from "react";
import { CircleCheck, ClipboardCheck, Headphones, ShieldAlert } from "lucide-react";
import { requests } from "./approvals.jsx";

const when = (value) =>
  new Date(value).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const due = (x) => (x.due ? (x.overdue ? "Overdue since " : "Due ") + when(x.due) : "");
const words = (...parts) => parts.filter(Boolean).join(" · ");

function Group({ Icon, name, group, empty, openAll }) {
  return (
    <div className="card work-group" role="group" aria-label={name}>
      <div className="work-head">
        <Icon aria-hidden="true" />
        <h3>{name}</h3>
        {group && !group.error && <span className="work-count">{group.total}</span>}
        {group?.overdue > 0 && (
          <span className="work-late">{group.overdue} overdue</span>
        )}
      </div>
      {!group ? (
        <p className="work-note">Loading…</p>
      ) : group.error ? (
        <p className="work-note">Could not load: {group.error}</p>
      ) : !group.total ? (
        <p className="work-note">
          <CircleCheck aria-hidden="true" /> {empty}
        </p>
      ) : (
        <ul>
          {group.items.map((x) => (
            <li key={x.key}>
              <button onClick={x.open}>
                <strong>{x.title}</strong>
                <small>{x.meta}</small>
                {x.due && <small data-late={x.overdue || undefined}>{x.due}</small>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <button className="link-button work-all" onClick={openAll}>
        Open {name.toLowerCase()}
        {group?.total > group?.items?.length &&
          ` · ${group.total - group.items.length} more`}
      </button>
    </div>
  );
}

export function MyWork({ user, api, go, openResult }) {
  const [work, setWork] = useState(null);
  const [approvals, setApprovals] = useState(null);
  const can = (name) => user.modules.includes(name);
  const desk = can("Service Desk"),
    security = can("Security"),
    review = can("Approvals");
  useEffect(() => {
    let live = true;
    const load = () => {
      if (document.hidden) return;
      if (desk || security)
        api("my-work")
          .then((x) => live && setWork(x))
          .catch((e) => {
            const error = { error: e.message };
            if (live) setWork({ tickets: error, incidents: error });
          });
      if (review)
        Promise.all([api("agents/approvals"), api("approvals")])
          .then(([agents, others]) => {
            if (!live) return;
            const list = requests(agents, others);
            setApprovals({
              total: list.length,
              items: list.slice(0, 4).map((x) => ({
                key: x.source + x.id,
                title: x.title,
                meta: words(x.source, x.context),
                due: "Waiting since " + when(x.time),
                open: () => go("Approvals"),
              })),
            });
          })
          .catch((e) => live && setApprovals({ error: e.message }));
    };
    load();
    const timer = setInterval(load, 60000);
    document.addEventListener("visibilitychange", load);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);
  if (!desk && !security && !review) return null;
  const shape = (group, item) =>
    group?.items ? { ...group, items: group.items.map(item) } : group;
  return (
    <section className="my-work" aria-labelledby="my-work">
      <h2 id="my-work">My work</h2>
      <div className="work-grid">
        {desk && (
          <Group
            Icon={Headphones}
            name="Tickets"
            empty="No open tickets for you."
            openAll={() => go("Service Desk")}
            group={shape(work?.tickets, (t) => ({
              key: t.id,
              title: t.title,
              meta: words("#" + t.id, t.reason, t.priority),
              due: due(t),
              overdue: t.overdue,
              open: () => openResult({ page: "Service Desk", id: t.id }),
            }))}
          />
        )}
        {review && (
          <Group
            Icon={ClipboardCheck}
            name="Approvals"
            empty="Nothing is waiting for your decision."
            openAll={() => go("Approvals")}
            group={approvals}
          />
        )}
        {security && (
          <Group
            Icon={ShieldAlert}
            name="Incidents"
            empty="No open incidents assigned to you."
            openAll={() => go("Security")}
            group={shape(work?.incidents, (i) => ({
              key: i.id,
              title: i.title,
              meta: words("#" + i.id, i.severity, i.status.replace("_", " ")),
              due: due(i),
              overdue: i.overdue,
              open: () =>
                openResult({ type: "Incidents", page: "Security", id: i.id }),
            }))}
          />
        )}
      </div>
    </section>
  );
}
