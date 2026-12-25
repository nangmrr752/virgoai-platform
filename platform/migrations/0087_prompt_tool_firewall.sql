-- Prompt injection + tool abuse firewall (Security -> Prompt firewall).
create table prompt_firewall_policies (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  source text not null default 'any',
  tool_pattern text not null default '',
  min_score integer not null default 0 check (min_score between 0 and 100),
  decision text not null check (decision in ('warn','require_approval','block')),
  enabled boolean not null default true,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(team,name)
);
create table prompt_firewall_evaluations (
  id bigserial primary key,
  team text not null references teams(name),
  source text not null,
  score integer not null check (score between 0 and 100),
  decision text not null check (decision in ('allow','warn','require_approval','block')),
  status text not null default 'recorded'
    check (status in ('recorded','pending_approval','approved','rejected','consumed','blocked')),
  tool_name text,
  actor text not null default '',
  agent text not null default '',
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
create index prompt_firewall_evals_team_idx
  on prompt_firewall_evaluations(team,status,id desc);
create table prompt_firewall_tokens (
  team text primary key references teams(name),
  token_hash text not null,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
