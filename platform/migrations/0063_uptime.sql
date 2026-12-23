-- Synthetic uptime checks (Operations → Observe → Uptime).
-- Monitors + check history (latency, status, source).
create table uptime_monitors (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  status text not null default 'active'
    check (status in ('active','paused','archived')),
  detail jsonb not null default '{}'::jsonb,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index uptime_monitors_team_idx on uptime_monitors(team, id desc);
create table uptime_checks (
  id bigserial primary key,
  team text not null references teams(name),
  monitor_id bigint not null references uptime_monitors(id) on delete cascade,
  status text not null check (status in ('up','down')),
  latency_ms integer,
  source text not null default 'live' check (source in ('live','manual')),
  detail jsonb not null default '{}'::jsonb,
  checked_at timestamptz not null default now()
);
create index uptime_checks_monitor_idx
  on uptime_checks(monitor_id, checked_at desc);
create index uptime_checks_team_idx on uptime_checks(team, checked_at desc);
