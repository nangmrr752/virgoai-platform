-- Connector Hub foundation (Operations -> Connectors).
-- 0077 is reserved by the held alert-noise branch; this migration is
-- intentionally 0078 so the two branches do not collide.
create table connector_instances (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  catalog_key text not null check (char_length(catalog_key) between 1 and 80),
  category text not null check (category in
    ('device','network','security','server','devops','application')),
  protocol text not null check (protocol in
    ('rest','openapi','webhook','syslog','snmp','ssh')),
  status text not null default 'active'
    check (status in ('active','paused','archived')),
  detail jsonb not null default '{}'::jsonb,
  credential_sealed text,
  credential_key_id text,
  last_status text check (last_status in ('ok','error')),
  last_error text,
  last_sync_at timestamptz,
  next_sync_at timestamptz,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(team, name)
);
create index connector_instances_team_idx
  on connector_instances(team, status, category, id desc);
create index connector_instances_due_idx
  on connector_instances(status, next_sync_at)
  where status = 'active';

create table connector_assets (
  id bigserial primary key,
  team text not null references teams(name),
  instance_id bigint not null references connector_instances(id) on delete cascade,
  external_id text not null check (char_length(external_id) between 1 and 200),
  name text not null check (char_length(name) between 1 and 240),
  kind text not null default 'asset',
  address text not null default '',
  status text not null default 'unknown',
  detail jsonb not null default '{}'::jsonb,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  unique(instance_id, external_id)
);
create index connector_assets_team_idx
  on connector_assets(team, last_seen desc);

create table connector_events (
  id bigserial primary key,
  team text not null references teams(name),
  instance_id bigint not null references connector_instances(id) on delete cascade,
  external_id text not null check (char_length(external_id) between 1 and 200),
  severity text not null default 'info'
    check (severity in ('critical','high','medium','low','info')),
  title text not null check (char_length(title) between 1 and 240),
  summary text not null default '',
  detail jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique(instance_id, external_id)
);
create index connector_events_team_idx
  on connector_events(team, occurred_at desc);

create table connector_actions (
  id bigserial primary key,
  team text not null references teams(name),
  instance_id bigint not null references connector_instances(id) on delete cascade,
  capability text not null check (char_length(capability) between 1 and 80),
  title text not null check (char_length(title) between 1 and 240),
  reason text not null check (char_length(reason) >= 10),
  status text not null default 'pending'
    check (status in ('pending','approved_not_executed','rejected')),
  detail jsonb not null default '{}'::jsonb,
  requested_by integer references people(id),
  approved_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index connector_actions_team_idx
  on connector_actions(team, status, id desc);
