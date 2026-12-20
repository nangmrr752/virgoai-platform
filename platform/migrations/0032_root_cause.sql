-- Root-cause copilot analyses: versioned, evidence-cited hypotheses per
-- incident. Evidence/signals/hypotheses are bounded, redacted JSON
-- snapshots taken at analysis time; feedback records whether the
-- analysis helped the responder.
create table incident_root_cause (
  id bigserial primary key,
  incident_id bigint not null references security_incidents(id) on delete cascade,
  team text not null references teams(name),
  version integer not null check(version > 0),
  source text not null check(source in ('ai','template')),
  model text,
  summary text not null default '',
  evidence jsonb not null default '[]'::jsonb,
  signals jsonb not null default '[]'::jsonb,
  hypotheses jsonb not null default '[]'::jsonb,
  sources jsonb not null default '[]'::jsonb,
  feedback text check(feedback in ('helpful','not_helpful')),
  feedback_by integer references people(id),
  feedback_at timestamptz,
  created_by integer not null references people(id),
  created_at timestamptz not null default now(),
  unique(incident_id, version)
);
create index incident_root_cause_incident on incident_root_cause(incident_id, version desc);
create index incident_root_cause_team on incident_root_cause(team, created_at desc);
