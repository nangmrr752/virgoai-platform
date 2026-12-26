-- Retention policies + legal hold (Govern -> Retention).
-- Policies set a keep-days window per data class. Purge is never
-- automatic: a dry-run counts eligible rows, a different administrator
-- approves the exact run, and an active legal hold on a class (or all
-- classes) overrides every policy and blocks deletion. The audit log
-- is append-only and is never a purge target.
create table retention_policies (
 id bigserial primary key,
 team text not null references teams(name),
 data_class text not null check(char_length(data_class) between 2 and 60),
 keep_days integer not null check(keep_days between 1 and 36500),
 enabled boolean not null default true,
 schedule_enabled boolean not null default false,
 schedule_cadence_days integer not null default 7
  check(schedule_cadence_days between 1 and 365),
 next_run_at timestamptz,
 last_run_at timestamptz,
 notes text not null default '',
 created_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,data_class));
create index retention_policies_team_idx
 on retention_policies(team,enabled,id);
create table legal_holds (
 id bigserial primary key,
 team text not null references teams(name),
 matter text not null check(char_length(matter) between 2 and 200),
 custodian text not null default '',
 data_class text not null default 'all'
  check(char_length(data_class) between 2 and 60),
 reason text not null check(char_length(reason) >= 10),
 status text not null default 'active'
  check(status in ('active','released')),
 placed_by integer references people(id),
 released_by integer references people(id),
 release_reason text not null default '',
 released_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index legal_holds_team_idx
 on legal_holds(team,status,data_class,id desc);
create table retention_runs (
 id bigserial primary key,
 team text not null references teams(name),
 trigger text not null default 'manual'
  check(trigger in ('manual','schedule','sample')),
 status text not null default 'dry_run'
  check(status in ('dry_run','pending_approval','approved','rejected',
   'executed','expired','blocked_hold')),
 detail jsonb not null default '{}'::jsonb,
 eligible_rows bigint not null default 0,
 deleted_rows bigint not null default 0,
 held_rows bigint not null default 0,
 requested_by integer references people(id),
 approved_by integer references people(id),
 decided_at timestamptz,
 executed_at timestamptz,
 expires_at timestamptz not null default now()+interval '7 days',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index retention_runs_team_idx
 on retention_runs(team,id desc);
create table retention_evidence (
 id bigserial primary key,
 team text not null references teams(name),
 title text not null check(char_length(title) between 1 and 240),
 body text not null,
 digest text not null check(digest ~ '^[a-f0-9]{64}$'),
 created_by integer references people(id),
 created_at timestamptz not null default now());
create index retention_evidence_team_idx
 on retention_evidence(team,id desc);
