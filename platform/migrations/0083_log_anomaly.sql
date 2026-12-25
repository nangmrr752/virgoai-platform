-- AI log anomaly + attack correlation (Observe/Security).
create table log_anomaly_sources (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  kind text not null check (kind in ('application','network','security')),
  connector_instance_id bigint references connector_instances(id) on delete set null,
  status text not null default 'active' check (status in ('active','paused','archived')),
  retention_days integer not null default 30 check (retention_days between 1 and 365),
  detail jsonb not null default '{}'::jsonb,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(team,name)
);
create table log_anomaly_events (
  id bigserial primary key,
  team text not null references teams(name),
  source_id bigint references log_anomaly_sources(id) on delete cascade,
  fingerprint text not null,
  kind text not null check (kind in ('application','network','security')),
  service text not null default '', asset text not null default '',
  source_ip text not null default '', user_name text not null default '',
  device text not null default '', session_id text not null default '',
  geo text not null default '', severity text not null default 'info',
  status text not null default '', message text not null,
  template text not null default '', detail jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique(team,fingerprint)
);
create index log_anomaly_events_team_idx on log_anomaly_events(team,occurred_at desc);
create index log_anomaly_events_entity_idx on log_anomaly_events(team,source_ip,user_name,asset);
create table log_anomaly_schedules (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  enabled boolean not null default true,
  cadence_minutes integer not null default 15 check (cadence_minutes between 5 and 10080),
  window_hours integer not null default 24 check (window_hours between 1 and 720),
  correlation_minutes integer not null default 60 check (correlation_minutes between 5 and 1440),
  min_confidence integer not null default 60 check (min_confidence between 1 and 100),
  create_incidents boolean not null default true,
  use_ai boolean not null default false,
  next_run_at timestamptz not null default now(),
  last_run_at timestamptz, last_status text, last_summary text,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(team,name)
);
create index log_anomaly_schedules_due_idx on log_anomaly_schedules(enabled,next_run_at);
create table log_anomaly_runs (
  id bigserial primary key,
  team text not null references teams(name),
  schedule_id bigint references log_anomaly_schedules(id) on delete set null,
  trigger text not null default 'manual',
  status text not null default 'done',
  detail jsonb not null default '{}'::jsonb,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index log_anomaly_runs_team_idx on log_anomaly_runs(team,id desc);
create table log_anomaly_chains (
  id bigserial primary key,
  team text not null references teams(name),
  run_id bigint references log_anomaly_runs(id) on delete set null,
  fingerprint text not null,
  title text not null, severity text not null, confidence integer not null,
  status text not null default 'open' check (status in ('open','acknowledged','resolved','archived')),
  incident_id bigint references security_incidents(id) on delete set null,
  detail jsonb not null default '{}'::jsonb,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(team,fingerprint)
);
create index log_anomaly_chains_team_idx on log_anomaly_chains(team,status,confidence desc,last_seen desc);
create table log_anomaly_responses (
  id bigserial primary key,
  team text not null references teams(name),
  chain_id bigint not null references log_anomaly_chains(id) on delete cascade,
  action text not null check (action in ('block_ip','disable_user','isolate_device','waf_rule','revoke_sessions')),
  target text not null, reason text not null check (char_length(reason)>=10),
  status text not null default 'pending' check (status in ('pending','approved_not_executed','rejected')),
  requested_by integer references people(id), approved_by integer references people(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
