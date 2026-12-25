-- Agent identity & least privilege (Security -> Agent identity).
create table agent_identities (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  owner text not null default '',
  purpose text not null default '',
  tools jsonb not null default '[]'::jsonb,
  data_scopes jsonb not null default '[]'::jsonb,
  budget_daily integer not null default 100 check (budget_daily between 1 and 1000000),
  budget_used integer not null default 0 check (budget_used >= 0),
  budget_day date not null default current_date,
  risk_score integer not null default 0 check (risk_score between 0 and 100),
  risk_level text not null default 'low',
  sensitive_approval boolean not null default true,
  status text not null default 'active'
    check (status in ('active','paused','killed','archived')),
  anomaly_actor text not null default '',
  expires_at timestamptz,
  last_seen_at timestamptz,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(team,name)
);
create index agent_identities_team_idx on agent_identities(team,status,id desc);
create table agent_identity_tokens (
  id bigserial primary key,
  team text not null references teams(name),
  identity_id bigint not null references agent_identities(id) on delete cascade,
  token_hash text not null unique,
  label text not null default '',
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index agent_tokens_identity_idx
  on agent_identity_tokens(identity_id,revoked_at,expires_at);
create table agent_identity_evaluations (
  id bigserial primary key,
  team text not null references teams(name),
  identity_id bigint references agent_identities(id) on delete set null,
  decision text not null check (decision in ('allow','require_approval','block')),
  status text not null default 'recorded'
    check (status in ('recorded','pending_approval','approved','rejected','consumed','blocked')),
  tool_name text not null default '',
  mode text not null default 'read',
  data_scope text not null default '',
  cost integer not null default 1 check (cost between 1 and 100000),
  binding_hash text,
  incident_id bigint references security_incidents(id) on delete set null,
  detail jsonb not null default '{}'::jsonb,
  via text not null default 'ui',
  expires_at timestamptz,
  created_by integer references people(id),
  decided_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index agent_evals_team_idx
  on agent_identity_evaluations(team,status,id desc);
