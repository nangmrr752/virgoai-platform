// The header bell: recent ticket and incident events for the signed-in person,
// read from the existing records. Pending approvals come from the Approvals
// endpoints in the browser, so the bell and that page always agree.
import { canManage } from "./service-desk.mjs";

const LIMIT = 30;
const nothing = "select null::text key,null page,null::bigint id,null title,null what,null detail,null::timestamptz at where false";

// A person's own actions are never announced to them.
const tickets = `
  select 'd'||e.id,'Service Desk',e.ticket::bigint,e.title,e.what,
    case when e.action in ('Comment','Escalate','Return','Resolve') then left(e.note,160) end,e.created
  from (
    select h.*,t.title,case
      when $3 and t.assignee=$2 and h.action='Assign' and last then 'Assigned to you by '||p.email
      when $3 and t.assignee=$2 and h.action='Approve' then 'Plan approved by '||p.email
      when $3 and t.assignee=$2 and h.action='Return' then 'Plan returned by '||p.email
      when $3 and h.action='Propose' and last and t.status='Review' and t.proposed_by<>$2 then 'Plan to review from '||p.email
      when h.action='Comment' and (t.requester=$2 or $3 and t.assignee=$2) then 'Reply from '||p.email
      when h.action='Escalate' and (t.requester=$2 or $3 and t.resolved is null) then 'Escalated by '||p.email
      when t.requester=$2 and h.action='Assign' and last then 'Assigned to '||
        coalesce((select email from people where id=t.assignee),'an operator')
      when t.requester=$2 and h.action='Resolve' then 'Resolved by '||p.email end what
    from (
      select x.*,not exists(select 1 from desk_history y
        where y.ticket=x.ticket and y.action=x.action and y.revision>x.revision) last
      from desk_history x where x.created>now()-interval '30 days'
    ) h join desk_tickets t on t.id=h.ticket join people p on p.id=h.actor
    where t.team=$1 and h.actor<>$2
  ) e where e.what is not null
  union all
  select 'n'||t.id,'Service Desk',t.id,t.title,'New '||lower(t.priority)||'-priority ticket from '||p.email,null,t.created
  from desk_tickets t join people p on p.id=t.requester
  where $3 and t.team=$1 and t.requester<>$2 and t.assignee is null and t.resolved is null
    and t.created>now()-interval '30 days'`;

const incidents = `
  select case when i.assigned_to=$2 then 'a' else 'i' end||i.id,'Security',i.id,i.title,
    case when i.assigned_to=$2 then 'Incident assigned to you' else 'New incident, not assigned' end||' · '||i.severity,
    null,case when i.assigned_to=$2 then i.assigned_at else i.created_at end
  from security_incidents i
  where i.team=$1 and i.status not in ('resolved','closed') and (
    i.assigned_to=$2 and i.assigned_at>now()-interval '30 days'
      -- Taking an incident yourself writes a journal entry at the same moment.
      and not exists(select 1 from incident_journal j where j.incident_id=i.id and j.author=$2
        and j.created_at between i.assigned_at and i.assigned_at+interval '2 seconds')
    or i.assigned_to is null and i.severity in ('critical','high')
      and i.created_by is distinct from $2 and i.created_at>now()-interval '30 days')`;

export function installNotices({ app, one, rows, check }) {
  app.get("/api/notices", async (req, res) => {
    const { id, team, modules } = req.user;
    // Read before the events: anything that arrives meanwhile stays new.
    const { now, seen } = await one(
      "select now(),notices_seen seen from people where id=$1", id,
    );
    const found = await rows(
      `with event as (${nothing}
          union all select * from (${tickets}) t where $4
          union all select * from (${incidents}) i where $5)
        select *,(count(*) filter(where at>$6) over())::int fresh
        from event order by at desc,key limit ${LIMIT}`,
      team, id, canManage(req.user),
      modules.includes("Service Desk"), modules.includes("Security"), seen,
    );
    res.json({
      now,
      seen,
      fresh: found[0]?.fresh ?? 0,
      items: found.map(({ fresh, ...item }) => ({ ...item, id: Number(item.id) })),
    });
  });
  app.post("/api/notices/seen", async (req, res) => {
    const { until } = req.body;
    check(
      typeof until === "string" &&
        /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?Z$/.test(until) &&
        Number.isFinite(Date.parse(until)),
      "Invalid time",
      400,
    );
    // Never move backwards, for example from an older browser tab.
    const { seen } = await one(
      `update people set notices_seen=greatest(notices_seen,least($2::timestamptz,now()))
        where id=$1 returning notices_seen seen`,
      req.user.id, until,
    );
    res.json({ seen });
  });
}
