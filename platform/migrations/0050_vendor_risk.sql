-- Vendor risk & SLA credits (Operations → Vendors). Contract registry
-- with SLA targets/monthly fees, outage log, credit-tier calculation
-- and claim drafts. Virgo tracks and drafts only; it never contacts
-- vendors or files claims itself.
create table vendor_contracts (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null check (char_length(name) between 1 and 120),
  status text not null default 'active',
  detail jsonb not null default '{}'::jsonb,
  outages jsonb not null default '[]'::jsonb,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index vendor_contracts_team_idx on vendor_contracts(team, id desc);
