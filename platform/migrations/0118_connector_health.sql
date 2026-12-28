-- Connector health auto-revalidation (Connect -> Vendor validation).
-- A workspace policy schedules the existing credential-ref read probes:
-- only targets that already name a server environment credential ref are
-- eligible, and simulated targets are always skipped (never live proof).
-- Credential values are never accepted, stored or logged here; the probe
-- reads the env var named by credential_ref at run time only.
create table vendor_health_policies (
 team text primary key references teams(name),
 enabled boolean not null default false,
 interval_hours integer not null default 24
  check(interval_hours between 1 and 720),
 due_window_days integer not null default 7
  check(due_window_days between 1 and 30),
 max_attempts integer not null default 3
  check(max_attempts between 1 and 5),
 backoff_minutes integer not null default 15
  check(backoff_minutes between 1 and 1440),
 batch_size integer not null default 20
  check(batch_size between 1 and 50),
 updated_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
-- Per-target override + scheduler state. next_due_at is the single gate:
-- a future value means "not yet" (interval wait or retry backoff), and
-- lease_owner/lease_expires_at stop overlapping runs per target across
-- replicas (claimed with for update skip locked).
alter table vendor_validation_targets
 add column auto_revalidate boolean not null default true,
 add column health_interval_hours integer
  check(health_interval_hours between 1 and 720),
 add column next_due_at timestamptz,
 add column lease_owner text,
 add column lease_expires_at timestamptz,
 add column consecutive_failures integer not null default 0
  check(consecutive_failures >= 0),
 add column attempt_count integer not null default 0
  check(attempt_count >= 0),
 add column last_success_at timestamptz;
create index vendor_validation_targets_due_idx
 on vendor_validation_targets(next_due_at)
 where auto_revalidate and proof <> 'simulated';
-- History/trends: every manual, scheduled and retry run records its
-- trigger and attempt; expired is an allowed outcome label.
alter table vendor_validation_runs
 add column trigger text not null default 'manual'
  check(trigger in ('manual','scheduled','retry')),
 add column attempt integer not null default 1 check(attempt >= 1);
alter table vendor_validation_runs
 drop constraint vendor_validation_runs_proof_check,
 add constraint vendor_validation_runs_proof_check check(proof in
  ('live-verified','live-reachable','auth-failed','failed','simulated',
   'expired'));
-- Deduped expiry/auth/repeated-failure alerts. One row per
-- (team,target,kind): repeats bump occurrence_count instead of spamming,
-- and a cleared condition resolves the row (it reopens if it recurs).
create table vendor_health_alerts (
 id bigserial primary key,
 team text not null references teams(name),
 target_id bigint not null references vendor_validation_targets(id)
  on delete cascade,
 kind text not null check(kind in
  ('expiring_soon','expired','auth_failed','repeated_failure')),
 dedupe_key text not null,
 status text not null default 'open' check(status in ('open','resolved')),
 title text not null,
 detail jsonb not null default '{}'::jsonb,
 incident_id bigint,
 occurrence_count integer not null default 1 check(occurrence_count >= 1),
 first_seen_at timestamptz not null default now(),
 last_seen_at timestamptz not null default now(),
 resolved_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,dedupe_key));
create index vendor_health_alerts_team_idx
 on vendor_health_alerts(team,status,id desc);
