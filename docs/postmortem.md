# Incident timeline and postmortems

Every incident detail view (Security → open an incident → Response) shows an
**Investigation timeline** assembled only from records that already exist:
the incident opening, linked evidence, journal entries (acknowledge, assign,
notes, remediation, status changes), AI triage and its decision, runbook
versions and runs, and the notification/escalation deliveries recorded in
the audit log. Nothing is inferred beyond those records; acknowledgement,
escalation and resolution entries are derived from the incident fields only
when no journal or audit entry already covers them.

## Drafting a postmortem

Once an incident is **resolved or closed**, the Response tab shows a
**Postmortem** section:

1. **Draft postmortem** generates an editable Markdown draft with Summary,
   Impact, Timeline (UTC), Root cause, Resolution, What went well / poorly
   and Action items sections.
   - If the workspace model (Security, else Chat) is reachable, it drafts
     from the incident records only, and root-cause hypotheses are labelled
     **unconfirmed**.
   - If no model is reachable, a deterministic **template draft** is built
     from the same records and clearly labelled; root cause is left
     explicitly unconfirmed and impact is marked "not recorded" rather
     than invented.
2. Edit the Markdown, preview it, set status **Draft** or **Final**, and
   **Save postmortem**. Re-drafting replaces the body.
3. **Action items** are a checklist stored with the postmortem: title,
   optional owner email and due date, toggle done.
4. **Publish to Knowledge** saves the postmortem (plus the action-item
   checklist) as a workspace Knowledge document titled
   `Postmortem: incident #<id> · <title>`, visible to the workspace, and
   links it from the incident. Publishing again updates the same document
   instead of creating duplicates.

Only users with Security access (admin, analyst, or a Security grant) can
draft, edit, publish or manage action items; everyone with Security access
can read the timeline and postmortem. Drafting, saving and publishing are
audit-logged, and drafting/publishing add journal entries to the timeline.
