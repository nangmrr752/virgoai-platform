-- Certificate & domain expiry watchdog (Operations → Certs). Domain
-- registry with registrar/domain-expiry tracking, SSRF-safe TLS check
-- results, renewal checklist. Virgo observes only; it never renews,
-- purchases or modifies certificates, DNS or registrar records.
create table cert_domains (
  id bigserial primary key,
  team text not null references teams(name),
  domain text not null check (char_length(domain) between 4 and 253),
  status text not null default 'active',
  detail jsonb not null default '{}'::jsonb,
  last_check jsonb,
  checklist jsonb not null default '[]'::jsonb,
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index cert_domains_team_idx on cert_domains(team, id desc);
