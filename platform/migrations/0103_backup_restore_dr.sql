-- Real backup / restore DR (Admin -> Backup & DR).
-- Encrypted logical workspace backups (AES-256-GCM envelope, passphrase
-- never stored), S3-compatible target references (credentials only via
-- env refs), scheduled backups, PITR metadata and isolated restore
-- dry-run evidence with RPO/RTO measurement. Production is never
-- overwritten by a restore from this console.
create table backup_targets (
 id bigserial primary key,
 team text not null references teams(name),
 name text not null check(char_length(name) between 2 and 120),
 endpoint text not null,
 bucket text not null check(char_length(bucket) between 3 and 63),
 prefix text not null default '',
 region text not null default 'us-east-1',
 credential_ref text not null,
 base_backup_ref text not null default '',
 wal_archive_ref text not null default '',
 enabled boolean not null default true,
 last_upload_at timestamptz,
 last_error text not null default '',
 created_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,name));
create index backup_targets_team_idx on backup_targets(team,id desc);
create table backup_policies (
 id bigserial primary key,
 team text not null unique references teams(name),
 enabled boolean not null default false,
 cadence_hours integer not null default 24
  check(cadence_hours between 1 and 720),
 target_id bigint references backup_targets(id) on delete set null,
 passphrase_ref text not null default '',
 keep_count integer not null default 14
  check(keep_count between 1 and 365),
 rpo_minutes integer not null default 1440
  check(rpo_minutes between 5 and 43200),
 rto_minutes integer not null default 240
  check(rto_minutes between 5 and 10080),
 next_run_at timestamptz,
 last_run_at timestamptz,
 last_status text not null default 'never'
  check(last_status in ('never','succeeded','failed')),
 last_error text not null default '',
 updated_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create table backup_artifacts (
 id bigserial primary key,
 team text not null references teams(name),
 name text not null,
 source text not null default 'manual'
  check(source in ('manual','scheduled','imported','sample')),
 status text not null default 'succeeded'
  check(status in ('succeeded','failed')),
 target_id bigint references backup_targets(id) on delete set null,
 object_key text not null default '',
 envelope text,
 manifest jsonb not null default '{}'::jsonb,
 plaintext_sha256 text not null default '',
 envelope_sha256 text not null default '',
 size_bytes bigint not null default 0,
 table_count integer not null default 0,
 row_count bigint not null default 0,
 captured_at timestamptz,
 uploaded_at timestamptz,
 error text not null default '',
 created_by integer references people(id),
 created_at timestamptz not null default now());
create index backup_artifacts_team_idx
 on backup_artifacts(team,created_at desc,id desc);
create table backup_restore_runs (
 id bigserial primary key,
 team text not null references teams(name),
 artifact_id bigint references backup_artifacts(id) on delete set null,
 status text not null check(status in ('passed','failed')),
 duration_ms integer not null default 0,
 table_count integer not null default 0,
 row_count bigint not null default 0,
 rpo_age_minutes numeric,
 within_rpo boolean,
 within_rto boolean,
 detail jsonb not null default '{}'::jsonb,
 evidence_sha256 text not null default '',
 error text not null default '',
 created_by integer references people(id),
 created_at timestamptz not null default now());
create index backup_restore_runs_team_idx
 on backup_restore_runs(team,created_at desc,id desc);
