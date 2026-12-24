-- Threat intel CVE watch (Operations → Governance → Intel).
-- One row per ingested feed snapshot; detail holds the scored CVE
-- entries, their SBOM matches, the summary and the diff vs the
-- previous snapshot of the same watch. Raw feeds are not stored.
create table threat_intel_snapshots (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  status text not null default 'active'
    check (status in ('active','archived')),
  detail jsonb not null default '{}'::jsonb,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index threat_intel_snapshots_team_idx
  on threat_intel_snapshots(team, id desc);
create index threat_intel_snapshots_name_idx
  on threat_intel_snapshots(team, name, id desc);
