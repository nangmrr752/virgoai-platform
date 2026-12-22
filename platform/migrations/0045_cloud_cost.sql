-- Cloud cost optimization. Operators paste/upload AWS CUR, GCP or
-- Azure billing exports (CSV/JSON); Virgo stores normalised line
-- items, deterministic waste findings with savings estimates, budget
-- alerts and an optional cited AI summary. Virgo never modifies
-- cloud resources and holds no cloud credentials.
create table cloud_cost_imports (
  id bigserial primary key,
  team text not null references teams(name),
  provider text not null check (provider in ('aws', 'gcp', 'azure', 'generic')),
  name text not null check (char_length(name) between 1 and 160),
  period_days integer not null default 30 check (period_days between 1 and 366),
  summary jsonb not null default '{}'::jsonb,
  items jsonb not null default '[]'::jsonb,
  findings jsonb not null default '[]'::jsonb,
  ai_summary text check (ai_summary is null or char_length(ai_summary) <= 2000),
  ai_model text,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index cloud_cost_imports_team on cloud_cost_imports (team, id desc);

create table cloud_cost_budgets (
  id bigserial primary key,
  team text not null references teams(name),
  provider text not null default 'all'
    check (provider in ('all', 'aws', 'gcp', 'azure', 'generic')),
  service text check (service is null or char_length(service) <= 120),
  monthly_limit numeric not null check (monthly_limit > 0),
  threshold_pct integer not null default 80 check (threshold_pct between 1 and 100),
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index cloud_cost_budgets_team on cloud_cost_budgets (team, id);
