-- AI weekly ops brief (Operations -> Observe -> Weekly brief).
-- One row per generated brief; detail holds the cross-module evidence
-- ([B1] refs), health score, sections and actions. One schedule per
-- workspace generates a template brief weekly (manual generation may
-- use the workspace model with citation checking).
create table weekly_briefs (
  id bigserial primary key,
  team text not null references teams(name),
  status text not null default 'active'
    check (status in ('active','archived')),
  source text not null default 'template'
    check (source in ('ai','template','scheduled')),
  model text,
  window_days integer not null default 7 check (window_days between 1 and 30),
  summary text not null default '',
  detail jsonb not null default '{}'::jsonb,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index weekly_briefs_team_idx on weekly_briefs(team, id desc);
create table weekly_brief_schedules (
  id bigserial primary key,
  team text not null unique references teams(name),
  enabled boolean not null default false,
  weekday integer not null default 1 check (weekday between 0 and 6),
  hour_utc integer not null default 1 check (hour_utc between 0 and 23),
  window_days integer not null default 7 check (window_days between 1 and 30),
  next_run_at timestamptz,
  last_run_at timestamptz,
  created_by integer references people(id),
  updated_at timestamptz not null default now()
);
