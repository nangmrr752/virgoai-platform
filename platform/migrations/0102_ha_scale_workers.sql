-- HA scale-out workers (Admin -> HA workers).
-- PostgreSQL is the coordination store: worker registry + heartbeat,
-- named leases with fencing tokens (leader election), and a durable
-- job queue claimed with FOR UPDATE SKIP LOCKED so two replicas can
-- never run the same job at once. Expired job leases are reclaimable;
-- completion is fenced, so a stale worker cannot overwrite a result.
-- Retries use exponential backoff; exhausted jobs land in dead-letter.
create table ha_workers (
 id bigserial primary key,
 team text not null references teams(name),
 worker_id text not null check(char_length(worker_id) between 2 and 120),
 hostname text not null default '',
 version text not null default '',
 role text not null default 'all'
  check(role in ('all','api','worker','scheduler')),
 queues jsonb not null default '["default"]'::jsonb,
 capacity integer not null default 1 check(capacity between 1 and 64),
 status text not null default 'online'
  check(status in ('online','draining','offline')),
 detail jsonb not null default '{}'::jsonb,
 jobs_done bigint not null default 0,
 jobs_failed bigint not null default 0,
 started_at timestamptz not null default now(),
 heartbeat_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,worker_id));
create index ha_workers_team_idx on ha_workers(team,heartbeat_at desc);
create table ha_leases (
 id bigserial primary key,
 team text not null references teams(name),
 name text not null check(char_length(name) between 2 and 80),
 owner text not null,
 fencing_token bigint not null default 1,
 acquired_at timestamptz not null default now(),
 renewed_at timestamptz not null default now(),
 expires_at timestamptz not null,
 unique(team,name));
create index ha_leases_team_idx on ha_leases(team,expires_at);
create table ha_jobs (
 id bigserial primary key,
 team text not null references teams(name),
 queue text not null default 'default'
  check(char_length(queue) between 2 and 60),
 kind text not null check(char_length(kind) between 2 and 60),
 payload jsonb not null default '{}'::jsonb,
 status text not null default 'queued'
  check(status in ('queued','running','succeeded','dead','cancelled')),
 priority integer not null default 0 check(priority between -100 and 100),
 attempts integer not null default 0,
 max_attempts integer not null default 3
  check(max_attempts between 1 and 10),
 run_after timestamptz not null default now(),
 lease_owner text,
 lease_expires_at timestamptz,
 fencing_token bigint not null default 0,
 idempotency_key text,
 result jsonb,
 last_error text not null default '',
 created_by integer references people(id),
 started_at timestamptz,
 completed_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create unique index ha_jobs_idempotency_idx
 on ha_jobs(team,idempotency_key) where idempotency_key is not null;
create index ha_jobs_claim_idx
 on ha_jobs(team,queue,status,priority desc,run_after,id);
create index ha_jobs_team_idx on ha_jobs(team,id desc);
create table ha_job_attempts (
 id bigserial primary key,
 team text not null references teams(name),
 job_id bigint not null references ha_jobs(id) on delete cascade,
 attempt integer not null,
 worker_id text not null,
 fencing_token bigint not null,
 status text not null default 'running'
  check(status in ('running','succeeded','failed','lost_lease')),
 error text not null default '',
 started_at timestamptz not null default now(),
 finished_at timestamptz);
create index ha_job_attempts_job_idx on ha_job_attempts(job_id,id);
create table ha_scaling_policies (
 id bigserial primary key,
 team text not null unique references teams(name),
 enabled boolean not null default true,
 min_replicas integer not null default 1
  check(min_replicas between 1 and 50),
 max_replicas integer not null default 10
  check(max_replicas between 1 and 100),
 target_queue_per_worker integer not null default 20
  check(target_queue_per_worker between 1 and 10000),
 target_oldest_seconds integer not null default 60
  check(target_oldest_seconds between 5 and 86400),
 updated_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
