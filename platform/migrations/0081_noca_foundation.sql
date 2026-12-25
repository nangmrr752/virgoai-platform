-- NOCA-style computer-use foundation (read-only): isolated target
-- registry, planner/executor/assessor tasks, versioned observations,
-- exact-call approvals, reconciliation ledger, evidence-gated completion.
-- No desktop/browser/terminal action is executed by this schema.
create table computer_targets (
  id bigserial primary key,
  team text not null references teams(name),
  name text not null,
  kind text not null check(kind in ('vm','cloud_vm','physical','browser','terminal')),
  os text not null default '',
  environment text not null default 'lab',
  owner text not null default '',
  account_privilege text not null default 'least'
    check(account_privilege in ('least','standard','admin')),
  executor_kind text not null default 'stub'
    check(executor_kind in ('stub','external_noca','custom')),
  endpoint_host text not null default '',
  egress_allowlist jsonb not null default '[]'::jsonb,
  single_target boolean not null default true,
  credential_mode text not null default 'host_mediated'
    check(credential_mode='host_mediated'),
  credential_ref text not null default '',
  image_digest text not null default '',
  signature_status text not null default 'unsigned'
    check(signature_status in ('verified','unverified','unsigned')),
  signer text not null default '',
  status text not null default 'active'
    check(status in ('active','paused','takeover','killed','archived')),
  detail jsonb not null default '{}'::jsonb,
  created_by integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(team,name)
);
create table computer_tasks (
  id bigserial primary key,
  team text not null references teams(name),
  target_id bigint not null references computer_targets(id) on delete cascade,
  goal text not null,
  status text not null default 'planned'
    check(status in ('draft','planned','observing','awaiting_approval',
      'paused','takeover','killed','completed','failed')),
  planner_model text not null default '',
  executor_model text not null default '',
  assessor_model text not null default '',
  requirements jsonb not null default '[]'::jsonb,
  plan jsonb not null default '[]'::jsonb,
  verdict jsonb,
  created_by integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
create index computer_tasks_team on computer_tasks(team,id desc);
create table computer_observations (
  id bigserial primary key,
  team text not null references teams(name),
  task_id bigint not null references computer_tasks(id) on delete cascade,
  target_id bigint not null references computer_targets(id) on delete cascade,
  surface text not null check(surface in ('desktop','browser','terminal')),
  version integer not null check(version>=1),
  hash text not null,
  summary text not null,
  source text not null default 'stub' check(source in ('stub','external')),
  detail jsonb not null default '{}'::jsonb,
  created_by integer,
  created_at timestamptz not null default now(),
  unique(task_id,surface,version)
);
create index computer_obs_task on computer_observations(task_id,surface,version desc);
create table computer_calls (
  id bigserial primary key,
  team text not null references teams(name),
  task_id bigint not null references computer_tasks(id) on delete cascade,
  observation_id bigint not null references computer_observations(id),
  tool text not null,
  args jsonb not null default '{}'::jsonb,
  args_hash text not null,
  exact_hash text not null,
  status text not null default 'proposed'
    check(status in ('proposed','approved_not_executed','rejected','expired',
      'stale','unknown','reconciled','blocked')),
  reason text not null default '',
  requested_by integer,
  approved_by integer,
  expires_at timestamptz not null,
  outcome text not null default '',
  reconciliation jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(task_id,exact_hash)
);
create index computer_calls_task on computer_calls(task_id,id desc);
create table computer_evidence (
  id bigserial primary key,
  team text not null references teams(name),
  task_id bigint not null references computer_tasks(id) on delete cascade,
  requirement text not null,
  observation_id bigint not null references computer_observations(id),
  citation text not null,
  verdict text not null default 'pass' check(verdict in ('pass','fail')),
  note text not null default '',
  created_by integer,
  created_at timestamptz not null default now(),
  unique(task_id,requirement)
);
