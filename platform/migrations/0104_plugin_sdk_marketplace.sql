-- Plugin SDK marketplace (Connect -> Plugin SDK).
-- Ed25519-signed declarative/external plugin manifests for connector,
-- runbook and widget extensions. Virgo stores manifests, permissions,
-- sandbox contracts and approval state only; plugin code is never
-- uploaded to or executed inside the platform process.
create table plugin_publishers (
 id bigserial primary key,
 team text not null references teams(name),
 publisher_id text not null check(char_length(publisher_id) between 2 and 120),
 name text not null check(char_length(name) between 2 and 160),
 public_key_pem text not null,
 fingerprint text not null,
 status text not null default 'active' check(status in ('active','revoked')),
 expires_at timestamptz,
 created_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,publisher_id));
create index plugin_publishers_team_idx
 on plugin_publishers(team,status,id desc);
create table plugin_catalog (
 id bigserial primary key,
 team text not null references teams(name),
 plugin_id text not null check(char_length(plugin_id) between 2 and 120),
 version text not null,
 type text not null check(type in ('connector','runbook','widget')),
 publisher_id text not null,
 manifest jsonb not null,
 signature text not null,
 risk_score integer not null default 0 check(risk_score between 0 and 100),
 risk_band text not null default 'low'
  check(risk_band in ('low','medium','high')),
 status text not null default 'active' check(status in ('active','revoked')),
 imported_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,plugin_id,version));
create index plugin_catalog_team_idx
 on plugin_catalog(team,type,status,plugin_id,created_at desc);
create table plugin_installs (
 id bigserial primary key,
 team text not null references teams(name),
 plugin_id text not null,
 catalog_id bigint not null references plugin_catalog(id),
 target_catalog_id bigint references plugin_catalog(id),
 status text not null default 'pending_approval'
  check(status in ('pending_approval','update_pending','active',
   'disabled','rejected','revoked')),
 requested_by integer references people(id),
 approved_by integer references people(id),
 requested_permissions jsonb not null default '[]'::jsonb,
 approved_permissions jsonb not null default '[]'::jsonb,
 permission_expansion jsonb not null default '[]'::jsonb,
 reason text not null default '',
 installed_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,plugin_id));
create index plugin_installs_team_idx
 on plugin_installs(team,status,updated_at desc);
create table plugin_events (
 id bigserial primary key,
 team text not null references teams(name),
 plugin_id text not null default '',
 action text not null,
 actor text not null default '',
 detail jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now());
create index plugin_events_team_idx
 on plugin_events(team,id desc);
