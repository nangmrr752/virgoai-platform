-- AI incident commander briefs: versioned auto-triage snapshot per incident
-- (severity suggestion, duplicates, on-call proposal, comms drafts,
-- checklist, approval-gated actions). Nothing applies without approval.
create table incident_commander (
  id bigserial primary key,
  incident_id bigint not null references security_incidents(id) on delete cascade,
  team text not null references teams(name),
  version integer not null check(version > 0),
  brief jsonb not null default '{}'::jsonb,
  created_by integer not null references people(id),
  created_at timestamptz not null default now(),
  unique(incident_id, version)
);
create index incident_commander_incident on incident_commander(incident_id, version desc);
