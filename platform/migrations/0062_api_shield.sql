-- API rate-limit & abuse shield (Operations → Shield).
-- Policies + persistent token buckets + approval-gated blocklist.
create table api_shield_policies (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  status text not null default 'active' check (status in ('active','archived')),
  detail jsonb not null default '{}'::jsonb,
  history jsonb not null default '[]'::jsonb,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index api_shield_policies_team_idx on api_shield_policies(team, id desc);
create table api_shield_buckets (
  id bigserial primary key,
  team text not null references teams(name),
  policy_id bigint not null references api_shield_policies(id) on delete cascade,
  subject text not null check (char_length(subject) between 1 and 200),
  tokens double precision not null default 0,
  allowed_count bigint not null default 0,
  denied_count bigint not null default 0,
  last_denied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (team, policy_id, subject)
);
create index api_shield_buckets_team_idx on api_shield_buckets(team, denied_count desc);
create table api_shield_blocks (
  id bigserial primary key,
  team text not null references teams(name),
  status text not null default 'pending'
    check (status in ('pending','active','rejected','lifted')),
  detail jsonb not null default '{}'::jsonb,
  requested_by text not null default '',
  decided_by text not null default '',
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index api_shield_blocks_team_idx on api_shield_blocks(team, id desc);
create table api_shield_tokens (
  team text primary key references teams(name),
  token_hash text not null,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
