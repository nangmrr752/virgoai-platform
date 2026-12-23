-- Secrets rotation tracker (Operations → Secrets).
-- METADATA ONLY: names, owners, vault locations, dates and policy.
-- Secret values are never accepted or stored; the API rejects
-- secret-looking input before it reaches this table.
create table secret_registry (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  status text not null default 'active' check (status in ('active','archived')),
  detail jsonb not null default '{}'::jsonb,
  rotation jsonb,
  history jsonb not null default '[]'::jsonb,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index secret_registry_team_idx on secret_registry(team, id desc);
create unique index secret_registry_active_name_idx
  on secret_registry(team, lower(name)) where status = 'active';
