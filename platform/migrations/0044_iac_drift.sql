-- Terraform / Ansible change plans and drift snapshots. Operators
-- paste or upload plan/check output; Virgo stores only resource
-- addresses, actions, changed attribute names and risk flags (never
-- raw attribute values), scores destructive/replace/public-exposure
-- risk, compares against the previous snapshot for drift, links the
-- plan into the change calendar and records an approval decision.
-- Virgo never applies a plan.
create table iac_plans (
  id bigserial primary key,
  team text not null references teams(name),
  kind text not null check (kind in ('terraform', 'ansible')),
  name text not null check (char_length(name) between 1 and 160),
  service text not null check (char_length(service) between 1 and 120),
  environment text not null default 'production'
    check (char_length(environment) between 1 and 60),
  risk_score integer not null default 0 check (risk_score between 0 and 100),
  risk_level text not null default 'low'
    check (risk_level in ('low', 'medium', 'high', 'critical')),
  gate text not null default 'proceed'
    check (gate in ('proceed', 'caution', 'block')),
  summary jsonb not null default '{}'::jsonb,
  resources jsonb not null default '[]'::jsonb,
  drift jsonb,
  approval_status text not null default 'pending'
    check (approval_status in ('pending', 'approved', 'rejected')),
  approved_by integer references people(id),
  approved_at timestamptz,
  approval_reason text check (approval_reason is null or char_length(approval_reason) <= 1000),
  change_id bigint references change_records(id) on delete set null,
  created_by integer references people(id),
  created_at timestamptz not null default now()
);
create index iac_plans_team_snapshot
  on iac_plans (team, kind, name, environment, id desc);

-- IaC plans link into the change calendar as their own source.
alter table change_records drop constraint if exists change_records_source_check;
alter table change_records add constraint change_records_source_check
  check (source in ('manual', 'gitlab', 'jenkins', 'iac'));
