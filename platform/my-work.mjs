// "My work" on Overview: open tickets and incidents that involve the signed-in
// person. Approvals come from the Approvals endpoints, so both pages agree.
import { canManage } from "./service-desk.mjs";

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
