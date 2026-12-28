// "My work" on Overview: open tickets and incidents that involve the signed-in
// person. Approvals come from the Approvals endpoints, so both pages agree.
import { canManage } from "./service-desk.mjs";
import { isPlatformAdmin } from "./access.mjs";

const LIMIT = 4;

export function installMyWork({ app, rows }) {
  app.get("/api/my-work", async (req, res) => {
    const { id, team, modules } = req.user;
    const [tickets, incidents] = await Promise.all([
      // Only operators can open tickets they did not request, so a former
      // operator's old assignments are left out.
      modules.includes("Service Desk")
        ? rows(
            `select id,title,priority,status,due,due<now() overdue,reason,
                count(*) over()::int total,(count(*) filter(where due<now()) over())::int late
              from (
                select *,case
                  when $3 and status='Review' and proposed_by<>$2 then 'Plan to review'
                  when $3 and assignee=$2 then 'Assigned to you'
                  when requester=$2 then 'Requested by you' end reason
                from desk_tickets where team=$1 and resolved is null
              ) t where reason is not null
              order by reason='Requested by you',due,id limit ${LIMIT}`,
            team, id, canManage(req.user),
          )
        : null,
      modules.includes("Security")
        ? rows(
            `select id,title,severity,status,due_at due,coalesce(due_at<now(),false) overdue,
                count(*) over()::int total,(count(*) filter(where due_at<now()) over())::int late
              from security_incidents
              where team=$1 and assigned_to=$2 and status not in ('resolved','closed')
              order by due_at nulls last,
                array_position(array['critical','high','medium','low','info'],severity),id limit ${LIMIT}`,
            team, id,
          )
        : null,
    ]);
    const group = (list) =>
      list && {
        total: list[0]?.total ?? 0,
        overdue: list[0]?.late ?? 0,
        items: list.map(({ total, late, ...item }) => ({ ...item, id: Number(item.id) })),
      };
    res.json({ tickets: group(tickets), incidents: group(incidents) });
  });
}

// Registered after the /api/admin permission gate. Aggregate each source
// before joining so a monitor with many checks cannot multiply ticket counts.
export function installCommandCenter({ app, rows }) {
  app.get("/api/admin/command-center", async (req, res) => {
    const teams = await rows(`
      with latest as (
        select m.team, c.status,
          c.checked_at is null or c.checked_at < now() -
            (2 * coalesce((m.detail->>'interval_minutes')::int, 5) + 1) * interval '1 minute' stale
        from uptime_monitors m
        left join lateral (
          select status, checked_at from uptime_checks
          where monitor_id=m.id and team=m.team
          order by checked_at desc, id desc limit 1
        ) c on true where m.status='active'
      ), monitors as (
        select team, count(*)::int monitors,
          count(*) filter(where stale)::int stale,
          count(*) filter(where not stale and status='down')::int down
        from latest group by team
      ), tickets as (
        select team, count(*)::int tickets,
          count(*) filter(where due<now())::int overdue,
          count(*) filter(where status='Review')::int reviews
        from desk_tickets where resolved is null group by team
      ), workflows as (
        select p.team, count(*) filter(where s.status='pending')::int pending,
          count(*) filter(where s.status='failed')::int failed
        from studio_runs s join studio_automations a on a.id=s.automation
        join people p on p.id=a.person
        where s.status='pending' or (s.status='failed' and s.updated>=now()-interval '24 hours')
        group by p.team
      ), usage as (
        select team, sum(input_tokens::bigint+output_tokens)::text tokens
        from model_usage where created>=date_trunc('month',now()) group by team
      )
      select t.name team, coalesce(m.monitors,0) monitors, coalesce(m.down,0) down,
        coalesce(m.stale,0) stale, coalesce(d.tickets,0) tickets,
        coalesce(d.overdue,0) overdue, coalesce(d.reviews,0) reviews,
        coalesce(w.pending,0) pending, coalesce(w.failed,0) failed,
        coalesce(u.tokens,'0') tokens, coalesce(b.monthly_tokens,0)::text budget
      from teams t left join monitors m on m.team=t.name
      left join tickets d on d.team=t.name left join workflows w on w.team=t.name
      left join usage u on u.team=t.name left join team_budgets b on b.team=t.name
      where ($1::boolean or t.name=$2)
      order by t.name`, isPlatformAdmin(req.user), req.user.team);
    res.set("Cache-Control", "no-store").json({ teams, at: new Date() });
  });
}
