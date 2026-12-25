-- AI alert noise reducer (Operations -> Observe -> Noise).
-- One row per analysis snapshot; detail holds the clusters,
-- suggestions, summary and diff vs the previous snapshot of the
-- same name. Raw alert history is not stored.
create table alert_noise_snapshots (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  status text not null default 'active'
    check (status in ('active','archived')),
  detail jsonb not null default '{}'::jsonb,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index alert_noise_snapshots_team_idx
  on alert_noise_snapshots(team, id desc);
create index alert_noise_snapshots_name_idx
  on alert_noise_snapshots(team, name, id desc);
