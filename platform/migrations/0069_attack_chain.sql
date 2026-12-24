-- Pentest phase 8: attack-chain graph + operator hints. Hints are
-- operator-authored next-step notes linked to an asset/finding; the chain
-- graph itself is derived from existing goal/asset/intent/fact/finding
-- records (no new attack power, no execution).
create table pentest_hints (
  id bigserial primary key,
  engagement_id bigint not null references pentest_engagements(id) on delete cascade,
  team text not null references teams(name),
  asset_id bigint references pentest_assets(id) on delete set null,
  finding_id bigint references pentest_findings(id) on delete set null,
  title text not null check(char_length(title) between 1 and 240),
  detail text not null default '' check(char_length(detail) <= 2000),
  priority integer not null default 50 check(priority between 1 and 100),
  status text not null default 'open' check(status in ('open','done','dismissed')),
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index pentest_hints_engagement on pentest_hints(engagement_id,status,priority desc);
