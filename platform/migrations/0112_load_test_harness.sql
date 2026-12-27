-- Load test harness (Admin -> Load test): bounded local runs only.
create table if not exists load_test_runs (
  id bigserial primary key,
  team text not null references teams(name),
  scenario text not null,
  path text not null,
  requests integer not null,
  concurrency integer not null,
  rps integer not null,
  thresholds jsonb not null default '{}'::jsonb,
  metrics jsonb not null default '{}'::jsonb,
  checks jsonb not null default '[]'::jsonb,
  passed boolean not null default false,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index if not exists load_test_runs_team_idx
  on load_test_runs (team, id desc);
