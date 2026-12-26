-- Offline air-gap bundle (Admin -> Air-gap bundle).
-- A signed manifest pins images by digest and lists file checksums;
-- bundles are imported/exported as JSON for disconnected sites.
-- Public keys only: private keys and secrets never enter Virgo.
create table airgap_bundles (
 id bigserial primary key,
 team text not null references teams(name),
 name text not null check(char_length(name) between 1 and 120),
 version text not null check(char_length(version) between 1 and 60),
 manifest jsonb not null,
 digest text not null check(digest ~ '^sha256:[0-9a-f]{64}$'),
 signature text not null default '',
 public_key_pem text not null default '',
 fingerprint text not null default '',
 signer text not null default '',
 status text not null default 'unsigned'
  check(status in ('unsigned','verified','rejected')),
 created_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,digest));
create index airgap_bundles_team_idx
 on airgap_bundles(team,status,id desc);
