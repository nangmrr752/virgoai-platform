-- Compliance evidence attestations. Auto-collected evidence is counted
-- live from operational tables; this stores manual admin attestations
-- for controls evidenced outside Virgo. Readiness only, not certification.
create table compliance_attestations (
  id bigserial primary key,
  team text not null references teams(name),
  control_id text not null check (char_length(control_id) between 1 and 40),
  status text not null default 'attested' check (status in ('attested')),
  note text not null check (char_length(note) between 10 and 1000),
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  unique (team, control_id)
);
