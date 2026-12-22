-- Backup registry + DR restore-test drills. Virgo never restores or
-- deletes production; restores happen in isolated environments outside
-- Virgo and evidence is recorded here.
create table dr_targets (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  kind text not null check (kind in ('database','kubernetes','object-storage','vm','files','saas','other')),
  service text not null check (char_length(service) between 1 and 120),
  environment text not null default 'production',
  owner text, backup_location text,
  rpo_minutes integer not null check (rpo_minutes between 1 and 10080),
  rto_minutes integer not null check (rto_minutes between 1 and 10080),
  schedule_days integer not null default 30 check (schedule_days between 1 and 365),
  last_backup_at timestamptz, last_drill_at timestamptz,
  last_result text check (last_result in ('passed','failed','inconclusive')),
  next_drill_at timestamptz, notes text,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index dr_targets_team on dr_targets(team,next_drill_at);
create table dr_drills (
  id bigserial primary key,
  team text not null references teams(name),
  target_id bigint not null references dr_targets(id) on delete cascade,
  status text not null default 'running' check (status in ('running','finished')),
  checklist jsonb not null default '[]'::jsonb,
  evidence jsonb, result text check (result in ('passed','failed','inconclusive')),
  duration_minutes numeric, within_rto boolean,
  started_at timestamptz, finished_at timestamptz,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index dr_drills_team on dr_drills(team,id desc);
