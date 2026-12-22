-- Feature flags & kill switches (Operations → Flags).
-- Per-environment enablement, deterministic rollout, targeting and
-- approval state live in detail/pending JSON; history is the audit
-- trail shown in the UI. SDK tokens are stored only as SHA-256 hashes.
create table feature_flags (
  id bigserial primary key,
  team text not null references teams(name),
  key text not null check (char_length(key) between 2 and 80),
  name text not null check (char_length(name) between 1 and 160),
  status text not null default 'active' check (status in ('active','archived')),
  detail jsonb not null default '{}'::jsonb,
  pending jsonb,
  history jsonb not null default '[]'::jsonb,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (team, key)
);
create index feature_flags_team_idx on feature_flags(team, id desc);
create table feature_flag_tokens (
  team text primary key references teams(name),
  token_hash text not null,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
