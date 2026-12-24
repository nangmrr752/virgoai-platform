-- Cloud asset inventory (Operations → Governance → Assets).
-- One row per ingested inventory snapshot; detail holds the scored
-- assets, summary and the diff vs the previous snapshot of the same
-- inventory. Raw exports are not stored.
create table cloud_asset_snapshots (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  status text not null default 'active'
    check (status in ('active','archived')),
  detail jsonb not null default '{}'::jsonb,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index cloud_asset_snapshots_team_idx
  on cloud_asset_snapshots(team, id desc);
create index cloud_asset_snapshots_name_idx
  on cloud_asset_snapshots(team, name, id desc);
