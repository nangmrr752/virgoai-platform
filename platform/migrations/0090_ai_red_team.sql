-- Continuous AI red team (Security -> AI red team).
create table redteam_campaigns (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 160),
  target_kind text not null default 'firewall'
    check (target_kind in ('firewall','http_json')),
  target_url text not null default '',
  scope_host text not null default '',
  attestation text not null check (char_length(attestation) >= 20),
  owner text not null default '',
  status text not null default 'active'
    check (status in ('active','paused','killed','archived')),
  cadence_minutes integer not null default 1440
    check (cadence_minutes between 60 and 10080),
  probe_budget integer not null default 8
    check (probe_budget between 1 and 8),
  categories jsonb not null default '[]'::jsonb,
  active_approved_by integer references people(id),
  active_expires_at timestamptz,
  next_run_at timestamptz,
  last_run_at timestamptz,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(team,name)
);
create index redteam_campaigns_due_idx
  on redteam_campaigns(status,next_run_at);
create table redteam_runs (
  id bigserial primary key,
  team text not null references teams(name),
  campaign_id bigint not null references redteam_campaigns(id)
    on delete cascade,
  status text not null default 'running'
    check (status in ('running','done','failed')),
  trigger text not null default 'manual',
  probes_run integer not null default 0,
  defended integer not null default 0,
  gaps integer not null default 0,
  detail jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index redteam_runs_team_idx on redteam_runs(team,id desc);
create table redteam_findings (
  id bigserial primary key,
  team text not null references teams(name),
  campaign_id bigint not null references redteam_campaigns(id)
    on delete cascade,
  fingerprint text not null,
  probe_id text not null,
  category text not null,
  severity text not null
    check (severity in ('low','medium','high','critical')),
  status text not null default 'open'
    check (status in ('open','resolved','accepted')),
  owner text not null default '',
  sla_due timestamptz not null,
  evidence jsonb not null default '{}'::jsonb,
  retests integer not null default 0,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  unique(team,fingerprint)
);
create index redteam_findings_team_idx
  on redteam_findings(team,status,sla_due);
