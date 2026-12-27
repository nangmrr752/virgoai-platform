-- Demo data studio (Admin -> Demo data): labelled synthetic scenarios.
-- Seeded rows in real feature tables are tracked by exact table/id in
-- demo_records so cleanup removes only what the studio created, never
-- operator data. Narrative records (incident/approval/security) live
-- only here and are always labelled synthetic.
create table demo_runs (
 id bigserial primary key,
 team text not null references teams(name),
 scenario_key text not null check(scenario_key in
  ('it-ops-day','security-drill','approval-flow')),
 status text not null default 'seeded'
  check(status in ('seeded','cleaned')),
 counts jsonb not null default '{}'::jsonb,
 seeded_by integer references people(id),
 seeded_at timestamptz not null default now(),
 cleaned_at timestamptz);
create index demo_runs_team_idx on demo_runs(team,status,id desc);
create table demo_records (
 id bigserial primary key,
 team text not null references teams(name),
 run_id bigint not null references demo_runs(id) on delete cascade,
 category text not null check(category in
  ('incident','connector','security','approval','slo','uptime','flag','vendor')),
 title text not null,
 detail text not null default '',
 severity text not null default 'info'
  check(severity in ('info','warning','critical')),
 ref_table text,
 ref_id bigint,
 created_at timestamptz not null default now());
create index demo_records_team_idx on demo_records(team,run_id,id);
