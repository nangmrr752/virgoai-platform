-- Chaos game days (Operations → Chaos). Experiment plans with hypothesis,
-- blast radius, guardrails, abort criteria, approval, schedule and
-- observation evidence. Virgo plans and scores only; it never injects
-- faults, kills pods or touches production.
create table chaos_experiments (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 120),
  status text not null default 'draft',
  plan jsonb not null default '{}'::jsonb,
  result jsonb not null default '{}'::jsonb,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index chaos_experiments_team_idx on chaos_experiments(team, id desc);
