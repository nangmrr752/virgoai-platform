-- Live vendor validation pack (Connect -> Vendor validation).
-- Credential-ref live read probes for Slack/Jira/ServiceNow/Splunk and
-- cloud/network/security vendors. Credential values live only in the
-- server environment named by credential_ref; Virgo stores the ref,
-- endpoint, proof label and redacted evidence, never the secret.
-- Proof expires and must be revalidated; simulated evidence is always
-- labelled simulated and never counts as live proof.
create table vendor_validation_targets (
 id bigserial primary key,
 team text not null references teams(name),
 vendor_key text not null,
 category text not null check(category in
  ('application','cloud','network','security','server','devops')),
 name text not null check(char_length(name) between 2 and 160),
 endpoint text not null,
 credential_ref text not null default '',
 auth_type text not null default 'bearer'
  check(auth_type in ('bearer','basic','api_key_header','none')),
 scope_ref text not null default '',
 proof text not null default 'unvalidated' check(proof in
  ('unvalidated','live-verified','live-reachable','auth-failed',
   'failed','simulated','expired')),
 last_status integer,
 last_latency_ms integer,
 last_checked_at timestamptz,
 proof_expires_at timestamptz,
 revalidate_days integer not null default 30
  check(revalidate_days between 1 and 365),
 detail jsonb not null default '{}'::jsonb,
 created_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,name));
create index vendor_validation_targets_team_idx
 on vendor_validation_targets(team,category,proof,id desc);
create table vendor_validation_runs (
 id bigserial primary key,
 team text not null references teams(name),
 target_id bigint not null references vendor_validation_targets(id)
  on delete cascade,
 vendor_key text not null,
 proof text not null check(proof in
  ('live-verified','live-reachable','auth-failed','failed','simulated')),
 http_status integer,
 latency_ms integer,
 evidence jsonb not null default '{}'::jsonb,
 evidence_digest text not null default '',
 checked_by integer references people(id),
 checked_at timestamptz not null default now(),
 expires_at timestamptz);
create index vendor_validation_runs_team_idx
 on vendor_validation_runs(team,target_id,checked_at desc);
create table vendor_validation_events (
 id bigserial primary key,
 team text not null references teams(name),
 target_id bigint,
 action text not null,
 actor text not null default '',
 detail jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now());
create index vendor_validation_events_team_idx
 on vendor_validation_events(team,id desc);
