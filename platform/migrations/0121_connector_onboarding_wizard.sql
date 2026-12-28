-- Live connector onboarding wizard (Connect -> Vendor validation).
-- A persisted, resumable draft walks an administrator through vendor
-- choice, credential reference, endpoint/scope, a real read-only probe
-- for proof, and the connector-health schedule. Only the credential
-- reference (server environment variable name) is stored; credential
-- values are refused by the API and never stored, returned or logged.
-- The probe itself reuses vendor_validation_targets/runs, so wizard
-- proof carries the same honest labels (simulated never counts live).
create table vendor_onboarding_sessions (
 id bigserial primary key,
 team text not null references teams(name),
 vendor_key text not null default 'slack',
 step text not null default 'vendor'
  check(step in ('vendor','credential','endpoint','probe',
   'schedule','review')),
 status text not null default 'draft'
  check(status in ('draft','completed','abandoned')),
 name text not null default '',
 endpoint text not null default '',
 credential_ref text not null default '',
 credential_present boolean,
 credential_checked_at timestamptz,
 auth_type text not null default '',
 scope_ref text not null default '',
 revalidate_days integer not null default 30
  check(revalidate_days between 1 and 365),
 auto_revalidate boolean not null default true,
 health_interval_hours integer
  check(health_interval_hours between 1 and 720),
 enable_schedule boolean not null default false,
 target_id bigint references vendor_validation_targets(id)
  on delete set null,
 proof text check(proof in ('live-verified','live-reachable',
  'auth-failed','failed')),
 last_http_status integer,
 last_latency_ms integer,
 guidance text not null default '',
 detail jsonb not null default '{}'::jsonb,
 created_by integer references people(id),
 completed_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index vendor_onboarding_sessions_team_idx
 on vendor_onboarding_sessions(team,status,id desc);
