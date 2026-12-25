-- AI honeypot & deception (Security -> AI honeypot).
create table honeypot_decoys (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  kind text not null default 'api'
    check (kind in ('api','docs','credentials','admin','tool')),
  label text not null default '',
  token_hash text not null unique,
  status text not null default 'active'
    check (status in ('active','paused','archived')),
  hits integer not null default 0 check (hits >= 0),
  last_hit_at timestamptz,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(team,name)
);
create index honeypot_decoys_team_idx on honeypot_decoys(team,status,id desc);
create table honeypot_canaries (
  id bigserial primary key,
  team text not null references teams(name),
  decoy_id bigint references honeypot_decoys(id) on delete set null,
  label text not null default '',
  token_hash text not null unique,
  status text not null default 'active'
    check (status in ('active','revoked')),
  hits integer not null default 0 check (hits >= 0),
  last_hit_at timestamptz,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index honeypot_canaries_team_idx
  on honeypot_canaries(team,status,id desc);
create table honeypot_hits (
  id bigserial primary key,
  team text not null references teams(name),
  decoy_id bigint references honeypot_decoys(id) on delete set null,
  canary_id bigint references honeypot_canaries(id) on delete set null,
  actor text not null default 'unknown',
  method text not null default 'GET',
  path text not null default '/',
  tactic text not null default 'api_enumeration',
  severity text not null default 'medium'
    check (severity in ('low','medium','high','critical')),
  incident_id bigint references security_incidents(id) on delete set null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index honeypot_hits_team_idx on honeypot_hits(team,actor,id desc);
