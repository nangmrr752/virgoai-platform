-- Signed executor provenance (Security -> Provenance).
create table provenance_signers (
 id bigserial primary key, team text not null references teams(name),
 signer_id text not null check(char_length(signer_id) between 2 and 120),
 name text not null default '',
 public_key_pem text not null,
 fingerprint text not null,
 status text not null default 'active' check(status in ('active','revoked')),
 expires_at timestamptz, created_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,signer_id));
create table provenance_manifests (
 id bigserial primary key, team text not null references teams(name),
 executor_kind text not null
  check(executor_kind in ('pentest','computer','ssh_winrm','lan_relay')),
 name text not null check(char_length(name) between 1 and 120),
 version text not null check(char_length(version) between 1 and 60),
 image_digest text not null check(image_digest ~ '^sha256:[0-9a-f]{64}$'),
 sbom_hash text not null check(sbom_hash ~ '^sha256:[0-9a-f]{64}$'),
 capabilities jsonb not null default '[]'::jsonb,
 signer_id text not null, signature text not null,
 status text not null default 'active' check(status in ('active','revoked')),
 issued_at timestamptz not null, expires_at timestamptz not null,
 created_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index provenance_manifest_team_idx
 on provenance_manifests(team,executor_kind,id desc);
create table provenance_policies (
 team text not null references teams(name),
 executor_kind text not null
  check(executor_kind in ('pentest','computer','ssh_winrm','lan_relay')),
 required boolean not null default false,
 updated_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 primary key(team,executor_kind));
create table provenance_log (
 id bigserial primary key, team text not null references teams(name),
 action text not null, subject text not null default '',
 detail jsonb not null default '{}'::jsonb,
 prev_hash text not null, entry_hash text not null,
 created_at timestamptz not null default now());
create index provenance_log_team_idx on provenance_log(team,id);
