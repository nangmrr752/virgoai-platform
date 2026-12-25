-- AI attacker detection (Security -> AI defense).
create table ai_defense_schedules (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  enabled boolean not null default true,
  cadence_minutes integer not null default 15 check (cadence_minutes between 5 and 10080),
  window_hours integer not null default 24 check (window_hours between 1 and 720),
  min_confidence integer not null default 65 check (min_confidence between 1 and 100),
  create_incidents boolean not null default true,
  next_run_at timestamptz not null default now(),
  last_run_at timestamptz, last_status text, last_summary text,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(team,name)
);
create index ai_defense_schedules_due_idx on ai_defense_schedules(enabled,next_run_at);
create table ai_defense_runs (
  id bigserial primary key,
  team text not null references teams(name),
  schedule_id bigint references ai_defense_schedules(id) on delete set null,
  trigger text not null default 'manual',
  status text not null default 'done',
  detail jsonb not null default '{}'::jsonb,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index ai_defense_runs_team_idx on ai_defense_runs(team,id desc);
create table ai_defense_actors (
  id bigserial primary key,
  team text not null references teams(name),
  run_id bigint references ai_defense_runs(id) on delete set null,
  fingerprint text not null,
  actor text not null, classification text not null,
  severity text not null, confidence integer not null,
  status text not null default 'open'
    check (status in ('open','acknowledged','resolved','archived')),
  incident_id bigint references security_incidents(id) on delete set null,
  detail jsonb not null default '{}'::jsonb,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(team,fingerprint)
);
create index ai_defense_actors_team_idx
  on ai_defense_actors(team,status,confidence desc,last_seen desc);
