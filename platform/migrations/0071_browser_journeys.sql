-- Browser journey synthetics (Operations → Observe → Journeys).
-- Multi-step HTTP journeys + run history (per-step assertions/latency).
create table journeys (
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
create index journeys_team_idx on journeys(team, id desc);
create table journey_runs (
  id bigserial primary key,
  team text not null references teams(name),
  journey_id bigint not null references journeys(id) on delete cascade,
  status text not null check (status in ('up','down')),
  latency_ms integer,
  source text not null default 'live' check (source in ('live','manual')),
  detail jsonb not null default '{}'::jsonb,
  checked_at timestamptz not null default now()
);
create index journey_runs_journey_idx
  on journey_runs(journey_id, checked_at desc);
create index journey_runs_team_idx on journey_runs(team, checked_at desc);
