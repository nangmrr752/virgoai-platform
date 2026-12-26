-- Multi-tenant MSP console (Govern -> MSP).
-- An operator workspace links client workspaces as tenants. Cross-tenant
-- aggregates and client reports are only served while a delegated-access
-- grant is approved (different administrator) and unexpired.
create table msp_tenants (
 id bigserial primary key,
 operator_team text not null references teams(name),
 client_team text not null references teams(name),
 name text not null check(char_length(name) between 1 and 160),
 slug text not null check(slug ~ '^[a-z0-9][a-z0-9-]{1,79}$'),
 tier text not null default 'standard'
  check(tier in ('standard','premium','enterprise')),
 status text not null default 'pending_access'
  check(status in ('pending_access','active','suspended','archived')),
 sla_target numeric(6,3) not null default 99.9
  check(sla_target >= 50 and sla_target <= 100),
 response_minutes integer not null default 60
  check(response_minutes between 1 and 10080),
 owner_email text not null default '',
 notes text not null default '',
 created_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(operator_team,client_team),
 unique(operator_team,slug),
 check(operator_team <> client_team));
create index msp_tenants_operator_idx
 on msp_tenants(operator_team,status,id desc);
create table msp_access_grants (
 id bigserial primary key,
 operator_team text not null references teams(name),
 tenant_id bigint not null references msp_tenants(id) on delete cascade,
 scope text not null default 'read'
  check(scope in ('read','report','admin')),
 reason text not null check(char_length(reason) >= 10),
 status text not null default 'pending'
  check(status in ('pending','active','rejected','revoked')),
 requested_by integer references people(id),
 approved_by integer references people(id),
 decided_at timestamptz,
 expires_at timestamptz not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index msp_grants_tenant_idx
 on msp_access_grants(operator_team,tenant_id,status,expires_at desc);
create table msp_reports (
 id bigserial primary key,
 operator_team text not null references teams(name),
 tenant_id bigint not null references msp_tenants(id) on delete cascade,
 period_days integer not null check(period_days in (7,30,90)),
 title text not null check(char_length(title) between 1 and 240),
 body text not null,
 metrics jsonb not null default '{}'::jsonb,
 created_by integer references people(id),
 created_at timestamptz not null default now());
create index msp_reports_tenant_idx
 on msp_reports(operator_team,tenant_id,id desc);
