-- Enterprise SSO + SCIM (Admin -> Enterprise SSO, #Admin/sso).
-- OIDC (discovery/PKCE/JWKS) and SAML 2.0 providers configured in the
-- database; client secrets are sealed under SETTINGS_KEY or referenced
-- by environment-variable name, SCIM bearer tokens are stored hashed.
-- Local password sign-in stays available as break-glass.
create table sso_providers (
 id bigserial primary key,
 team text not null references teams(name),
 slug text not null check(slug ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
 kind text not null check(kind in ('oidc','saml')),
 name text not null check(char_length(name) between 1 and 120),
 issuer text not null default '',
 client_id text not null default '',
 secret_ref text not null default '',
 secret_sealed text not null default '',
 discovery jsonb not null default '{}'::jsonb,
 saml_entity_id text not null default '',
 saml_sso_url text not null default '',
 saml_cert_pem text not null default '',
 groups_claim text not null default 'groups',
 jit boolean not null default false,
 enabled boolean not null default false,
 created_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,slug));
create table sso_group_mappings (
 id bigserial primary key,
 provider_id bigint not null references sso_providers(id) on delete cascade,
 group_name text not null check(char_length(group_name) between 1 and 200),
 role text not null check(role in
  ('admin','developer','analyst','builder','reviewer','member')),
 unique(provider_id,group_name));
create table sso_flows (
 state_hash text primary key,
 provider_id bigint not null references sso_providers(id) on delete cascade,
 verifier text not null default '',
 nonce text not null default '',
 expires timestamptz not null);
create table scim_tokens (
 id bigserial primary key,
 team text not null references teams(name),
 provider_id bigint references sso_providers(id) on delete cascade,
 name text not null check(char_length(name) between 1 and 120),
 token_hash text not null unique,
 created_by integer references people(id),
 created_at timestamptz not null default now(),
 last_used_at timestamptz,
 revoked_at timestamptz);
create table scim_users (
 id bigserial primary key,
 team text not null references teams(name),
 provider_id bigint references sso_providers(id) on delete set null,
 external_id text not null,
 person_id integer not null references people(id),
 active boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,external_id));
create table scim_groups (
 id bigserial primary key,
 team text not null references teams(name),
 provider_id bigint references sso_providers(id) on delete set null,
 external_id text not null,
 display_name text not null,
 members jsonb not null default '[]'::jsonb,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,external_id));
create table sso_policy (
 team text primary key references teams(name),
 break_glass_email text not null default '',
 require_sso boolean not null default false,
 updated_by integer references people(id),
 updated_at timestamptz not null default now());
create index sso_providers_team_idx on sso_providers(team,enabled,id);
create index scim_users_team_idx on scim_users(team,active,id);
