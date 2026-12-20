-- SLO definitions and error-budget snapshots, per workspace. The PromQL
-- query returns a 0..1 SLI ratio and contains a {{window}} placeholder that
-- Virgo substitutes with the SLO window (and a short burn window).
create table slo_definitions (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null,
  service text not null,
  connection text not null,
  target numeric(8,5) not null check(target >= 50 and target <= 99.999),
  window_days integer not null check(window_days in (7, 30)),
  query text not null check(char_length(query) between 1 and 1000),
  burn_warning numeric(8,3) not null default 2 check(burn_warning > 0),
  burn_critical numeric(8,3) not null default 6 check(burn_critical > burn_warning),
  budget_low numeric(6,3) not null default 25 check(budget_low > 0 and budget_low <= 100),
  alert_enabled boolean not null default false,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(team, name)
);
create index slo_definitions_team on slo_definitions(team, name);

-- One row per check, throttled in the application (max one per 5 minutes
-- per SLO) and pruned past window + 7 days. Only successful checks land
-- here; an unreachable Prometheus never writes invented numbers.
create table slo_snapshots (
  id bigserial primary key,
  slo_id bigint not null references slo_definitions(id) on delete cascade,
  team text not null references teams(name),
  sli double precision not null,
  budget_remaining double precision not null,
  burn_rate double precision,
  status text not null check(status in ('ok','warning','critical')),
  checked_at timestamptz not null default now()
);
create index slo_snapshots_slo_time on slo_snapshots(slo_id, checked_at desc);
