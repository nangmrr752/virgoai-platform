-- LAN connector relay agent (Connect -> LAN relay).
-- Outbound-only relay: the agent polls Virgo, never accepts inbound
-- connections, and only runs fixed connector read profiles against
-- operator-allowlisted targets. No arbitrary shell or proxying.
create table lan_relays (
 id bigserial primary key, team text not null references teams(name),
 name text not null check(char_length(name) between 1 and 120),
 site text not null default '',
 status text not null default 'active'
  check(status in ('active','paused','archived')),
 killed boolean not null default false,
 enrollment_token_hash text,
 token_created_at timestamptz, token_expires_at timestamptz,
 agent_version text not null default '',
 heartbeat_count integer not null default 0,
 last_heartbeat_at timestamptz,
 connector_instance_id bigint references connector_instances(id),
 detail jsonb not null default '{}'::jsonb,
 created_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,name));
create index lan_relays_team_idx on lan_relays(team,status,id desc);
create table lan_relay_targets (
 id bigserial primary key, team text not null references teams(name),
 relay_id bigint not null references lan_relays(id) on delete cascade,
 name text not null check(char_length(name) between 1 and 120),
 host text not null check(char_length(host) between 1 and 255),
 cidr text not null default '',
 ports jsonb not null default '[]'::jsonb,
 profiles jsonb not null default '[]'::jsonb,
 enabled boolean not null default true,
 created_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(relay_id,name));
create index lan_relay_targets_relay_idx on lan_relay_targets(relay_id,enabled,id);
create table lan_relay_jobs (
 id bigserial primary key, team text not null references teams(name),
 relay_id bigint not null references lan_relays(id) on delete cascade,
 target_id bigint not null references lan_relay_targets(id) on delete cascade,
 profile text not null check(profile in
  ('snmp-system','snmp-interfaces','https-health','tcp-service-banner',
   'dns-records','device-inventory')),
 port integer check(port between 1 and 65535),
 status text not null default 'queued'
  check(status in ('queued','claimed','completed','failed','expired','cancelled')),
 nonce text not null unique,
 payload_hash text not null,
 assets_count integer not null default 0,
 events_count integer not null default 0,
 error text not null default '',
 detail jsonb not null default '{}'::jsonb,
 expires_at timestamptz not null,
 claimed_at timestamptz, completed_at timestamptz,
 created_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index lan_relay_jobs_queue_idx
 on lan_relay_jobs(relay_id,status,expires_at,id);
create table lan_relay_receipts (
 id bigserial primary key, team text not null references teams(name),
 relay_id bigint not null references lan_relays(id) on delete cascade,
 job_id bigint not null references lan_relay_jobs(id) on delete cascade,
 nonce text not null,
 received_at timestamptz not null default now(),
 unique(relay_id,nonce));
