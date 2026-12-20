-- Change intelligence: deploy-risk scoring for planned and observed
-- changes. Manual changes sit beside GitLab/Jenkins changes synced from
-- the workspace's existing read-only connections (deduped by external
-- key). The risk score is deterministic and recomputed from live context
-- (incidents, SLO budget, on-call, freeze windows); the stored copy is
-- the last computed snapshot with its factor breakdown. A gate override
-- is an audited admin decision, never a silent edit.
create table change_records (
  id bigserial primary key,
  team text not null references teams(name),
  source text not null default 'manual'
    check (source in ('manual', 'gitlab', 'jenkins')),
  external_key text,
  title text not null check (char_length(title) between 1 and 240),
  service text not null check (char_length(service) between 1 and 120),
  environment text not null default 'production'
    check (char_length(environment) between 1 and 60),
  criticality text not null default 'normal'
    check (criticality in ('low', 'normal', 'high', 'critical')),
  status text not null default 'planned'
    check (status in ('planned', 'in_progress', 'deployed', 'failed',
                      'rolled_back', 'cancelled')),
  scheduled_at timestamptz not null default now(),
  deployed_at timestamptz,
  diff_files integer check (diff_files is null or diff_files >= 0),
  diff_lines integer check (diff_lines is null or diff_lines >= 0),
  tests_status text not null default 'unknown'
    check (tests_status in ('passed', 'failed', 'unknown', 'none')),
  rollback_plan text not null default ''
    check (char_length(rollback_plan) <= 2000),
  risk_score integer not null default 0 check (risk_score between 0 and 100),
  risk_level text not null default 'low'
    check (risk_level in ('low', 'medium', 'high', 'critical')),
  gate text not null default 'proceed'
    check (gate in ('proceed', 'caution', 'block')),
  factors jsonb not null default '[]'::jsonb,
  ai_summary text,
  ai_model text,
  override_by integer references people(id),
  override_at timestamptz,
  override_reason text,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index change_records_external
  on change_records (team, source, external_key)
  where external_key is not null;
create index change_records_team_time
  on change_records (team, scheduled_at desc);
create index change_records_team_service
  on change_records (team, lower(service), scheduled_at desc);

-- Freeze windows: no (or only overridden) changes for a service, or for
-- every service when service is null, between starts_at and ends_at.
create table change_freezes (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 120),
  service text check (service is null or char_length(service) between 1 and 120),
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  reason text not null default '' check (char_length(reason) <= 1000),
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index change_freezes_team_time on change_freezes (team, starts_at, ends_at);

-- Change-before-incident correlations, recomputed on demand. Correlation
-- is a lead for a human, never a proven cause.
create table change_incident_links (
  change_id bigint not null references change_records(id) on delete cascade,
  incident_id bigint not null references security_incidents(id) on delete cascade,
  team text not null references teams(name),
  minutes_before integer not null,
  score integer not null check (score between 0 and 100),
  reasons jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  primary key (change_id, incident_id)
);
create index change_incident_links_incident
  on change_incident_links (incident_id, score desc);
