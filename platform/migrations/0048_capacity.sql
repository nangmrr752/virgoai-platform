-- Capacity forecasting snapshots (Operations → Capacity). Stores the
-- parsed series (bounded points), forecast and autoscaling advice from
-- each CSV / Prometheus ingest. Virgo advises only; never scales.
create table capacity_snapshots (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 120),
  source text not null default 'paste',
  summary jsonb not null default '{}'::jsonb,
  series jsonb not null default '[]'::jsonb,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index capacity_snapshots_team_idx on capacity_snapshots(team, id desc);
