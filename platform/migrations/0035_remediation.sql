-- AI remediation runbooks: versioned plans per incident. A plan is a
-- bounded list of catalog actions (no arbitrary commands); AI proposals
-- cite root-cause evidence refs. Execution needs a human approval with
-- an expiry, runs step by step with an audit trail in `result`, and
-- stops at the first failure. Templates are reusable plan shapes.
create table remediation_plans (
  id bigserial primary key,
  incident_id bigint not null references security_incidents(id) on delete cascade,
  team text not null references teams(name),
  version integer not null check (version > 0),
  source text not null check (source in ('ai', 'template', 'manual')),
  model text,
  title text not null,
  summary text not null default '',
  steps jsonb not null default '[]'::jsonb,
  status text not null default 'proposed'
    check (status in ('proposed', 'approved', 'rejected', 'executing',
                      'completed', 'failed', 'expired', 'cancelled')),
  root_cause_id bigint references incident_root_cause(id) on delete set null,
  created_by integer not null references people(id),
  approved_by integer references people(id),
  approved_at timestamptz,
  approval_expires_at timestamptz,
  decision_note text,
  executed_by integer references people(id),
  executed_at timestamptz,
  result jsonb,
  created_at timestamptz not null default now(),
  unique (incident_id, version)
);
create index remediation_plans_incident on remediation_plans (incident_id, version desc);
create index remediation_plans_team_status on remediation_plans (team, status, created_at);

create table remediation_templates (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null,
  description text not null default '',
  steps jsonb not null default '[]'::jsonb,
  created_by integer not null references people(id),
  created_at timestamptz not null default now(),
  unique (team, name)
);

alter table review_history drop constraint review_history_source_check;
alter table review_history add constraint review_history_source_check
  check (source in ('Agents', 'Studio', 'Security', 'Remediation',
                    'Runbook', 'Execution', 'RemediationRun'));
