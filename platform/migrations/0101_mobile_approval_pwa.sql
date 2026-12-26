-- Mobile approval PWA (Respond -> Mobile approvals).
-- Installable shell + one approval inbox over incident triage,
-- remediation plans, pentest intents, computer exact-calls and
-- retention purges. Decisions reuse each source's own guards
-- (administrator, independent review, different operator, expiry,
-- stale observation, active-check attestation). Web Push
-- subscriptions and WebAuthn step-up credentials live here; the
-- VAPID private key is sealed under SETTINGS_KEY when persisted.
create table pwa_push_subscriptions (
 id bigserial primary key,
 team text not null references teams(name),
 person integer not null references people(id) on delete cascade,
 endpoint text not null unique check(char_length(endpoint) between 20 and 2000),
 p256dh text not null check(char_length(p256dh) between 40 and 200),
 auth text not null check(char_length(auth) between 10 and 100),
 user_agent text not null default '',
 failures integer not null default 0,
 last_ok_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index pwa_push_team_idx on pwa_push_subscriptions(team,person,id);
create table pwa_vapid (
 id integer primary key check(id=1),
 public_key text not null,
 private_sealed jsonb,
 subject text not null default 'mailto:admin@example.org',
 created_at timestamptz not null default now());
create table pwa_webauthn_credentials (
 id bigserial primary key,
 team text not null references teams(name),
 person integer not null references people(id) on delete cascade,
 credential_id text not null unique,
 public_jwk jsonb not null,
 sign_count bigint not null default 0,
 label text not null default 'This device',
 created_at timestamptz not null default now(),
 last_used_at timestamptz);
create index pwa_webauthn_person_idx
 on pwa_webauthn_credentials(person,id);
create table pwa_challenges (
 id bigserial primary key,
 person integer not null references people(id) on delete cascade,
 kind text not null check(kind in ('register','assert')),
 challenge_hash text not null unique,
 expires_at timestamptz not null,
 created_at timestamptz not null default now());
create table pwa_stepups (
 id bigserial primary key,
 person integer not null references people(id) on delete cascade,
 token_hash text not null unique,
 expires_at timestamptz not null,
 created_at timestamptz not null default now());
create table pwa_policy (
 team text primary key references teams(name),
 require_step_up boolean not null default false,
 push_enabled boolean not null default true,
 updated_by integer references people(id),
 updated_at timestamptz not null default now());
create table pwa_push_log (
 id bigserial primary key,
 team text not null references teams(name),
 person integer references people(id) on delete set null,
 title text not null,
 status text not null check(status in ('sent','failed','pruned')),
 detail text not null default '',
 created_at timestamptz not null default now());
create index pwa_push_log_team_idx on pwa_push_log(team,id desc);
