# On-call rotations

Each workspace can keep one on-call rotation: an ordered roster whose
members take turns daily or weekly. Incident notifications name the current
holder, and new Alertmanager incidents can be auto-assigned to them. This
complements [on-call escalation](alertmanager.md#on-call-escalation), which
re-notifies the workspace channels while an incident stays unacknowledged
and unassigned.

## Setup

In **Operations → Monitoring → On-call rotation**, a workspace administrator
configures:

- **Members**, in order. Eligible members are people in the workspace who
  may own incidents: administrators, analysts, and anyone granted Security.
  At most 20 members.
- **Period**: daily or weekly. Handovers happen at local midnight in the
  rotation's **timezone** (an IANA name such as `Asia/Phnom_Penh`), starting
  on the **start date** with the first member. Before the start date nobody
  is on call.
- **Date overrides** for swaps and holidays: a person covers a date range
  regardless of the roster. When several overrides cover the same date, the
  last one saved wins. At most 50 overrides.
- **Auto-assign** (optional, off by default).

Everyone with Operations access sees who is on call now and the next five
shifts; only administrators edit the roster. Saves are audit-logged.

## Semantics

- The holder is computed from the date, never stored, so there is no
  scheduler to drift and every replica agrees.
- Incident created, auto-resolved and escalation messages add an
  `On-call: <email>` line, and the webhook payload carries it as
  `data.on_call` (plus `data.assigned_to` when auto-assigned). If the
  holder has left the workspace or lost eligibility, the line is omitted
  rather than naming someone who cannot act.
- With **auto-assign** on, a newly created Alertmanager incident is owned
  by the holder from the start. Two consequences follow from the existing
  rules, so choose deliberately:
  - escalation never fires for auto-assigned incidents (they already have
    an owner), and
  - they do **not** auto-resolve when the alert clears — the resolved alert
    is recorded as evidence and the owner closes the incident.
- Repeat Alertmanager deliveries and new episodes of an open incident never
  reassign it; only newly created incidents are auto-assigned.
- The upcoming-shifts preview applies an override when it covers a shift's
  first day. A mid-shift override still wins day by day for the current
  holder and notifications; it just is not previewed as a separate shift.

## Limits (v1)

- One rotation per workspace; no per-service or per-severity rosters, and
  no follow-the-sun layering.
- Notifications go to the workspace channels (Telegram, webhook, email);
  the holder is named, not paged individually. There is no per-person
  phone/SMS/push delivery and no acknowledgement deadline per holder beyond
  the workspace escalation settings.
- Overrides are date ranges only — no recurring overrides or shift swaps
  proposed by members.
