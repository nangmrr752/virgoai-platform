# Service desk

**Service Desk** lets anyone in a workspace request IT support. People with
**Operations** access work the queue as operators; everyone else sees only the
tickets they requested.

## Ticket flow

| Status | What happens next |
| --- | --- |
| Open | An operator assigns the ticket and confirms category and priority |
| In progress | The assignee investigates and proposes a plan |
| Review | A different operator approves the plan, or any operator returns it |
| Approved | The assignee carries out the work and records the result |
| Resolved | Closed; the history stays readable |

Any operator can return an approved plan. This lets a ticket be reassigned when
its assignee leaves the workspace; the new plan needs its own review.

Deadlines run from creation: Critical 4h, High 12h, Normal 48h, Low 120h.
Changing the priority recalculates the deadline. A requester or operator can
escalate a ticket once. Every action is written to the ticket history and the
audit log, and two people editing the same revision get a conflict instead of
overwriting each other.

## AI assistance

- **Suggest triage** sends the title and description to the workspace Chat
  model through normal routing, budgets and data protection. It returns a
  category, a priority and advice. Nothing is applied until an operator uses it.
- **Draft agent task** opens Agents with a diagnostic-only prompt to review
  before running.
- **Related knowledge** lists passages the viewer is allowed to read.

## Importing from Jira or ServiceNow

Add **Admin → Connectors → Service desk import** with an HTTPS tenant origin on
`atlassian.net` or `service-now.com` and a least-privilege token. Operators can
then import one record at a time into an empty draft, by Jira issue key or
ServiceNow incident `sys_id`.

## Notifications

Off by default. In **Admin → Notifications**, tick the service desk option on
each destination that should receive ticket activity.

| Event | Email goes to | Shared channels |
| --- | --- | --- |
| Created | Workspace operators | Yes |
| Assigned, plan approved or returned | Assignee | No |
| Plan proposed | Other operators | No |
| Note added | Requester and assignee | No |
| Escalated, overdue | Assignee, or all operators if unassigned | Yes |
| Resolved | Requester | No |

Nobody is emailed about their own action. Emails include the ticket title and a
link, never the description or notes. Webhook, Teams and Telegram channels can
span workspaces, so they receive only the ticket number, category, priority and
workspace. The email recipient list in Admin is not used for tickets.

Events are checked every 15 seconds and sent once. Anything older than an hour
is skipped, for example after downtime. A ticket is announced as overdue once.
Failed deliveries are shown under Recent deliveries and are not retried.

## Limits

- Import is read-only and one-way; Virgo never updates the source ticket.
- Approval records a decision and runs no commands.
- The queue lists up to 500 tickets, active first.
- Imports have been tested against recorded response shapes, not live tenants.

Migrations `0057_service_desk` and `0058_desk_notifications`.
