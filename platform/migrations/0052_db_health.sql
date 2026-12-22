-- Database health & slow-query advisor (Operations → Database).
-- Ingested pg_stat_statements / slow-log snapshots stored only as
-- literal-redacted fingerprints with aggregate stats and suggestions.
-- Virgo never connects to or modifies any database.
create table db_health_imports (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  format text not null,
  summary jsonb not null default '{}'::jsonb,
  queries jsonb not null default '[]'::jsonb,
  ai_summary text,
  ai_model text,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index db_health_imports_team_idx on db_health_imports(team, id desc);
