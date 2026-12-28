-- Brief delivery channels: email/Slack/Telegram/webhook destinations for
-- the daily brief. Channels store a credential reference (server env var
-- name) only, never a credential value, and need approval by a different
-- administrator before any delivery. Deliveries record every attempt.
create table brief_delivery_channels (
 id bigint generated always as identity primary key,
 team text not null,
 name text not null check(char_length(name) between 2 and 160),
 kind text not null check(kind in ('email','slack','telegram','webhook')),
 destination text not null check(char_length(destination) between 1 and 500),
 credential_ref text not null
  check(credential_ref ~ '^BRIEF_CREDENTIAL_[A-Z0-9_]+$'),
 language text not null default 'en' check(language in ('en','km')),
 enabled boolean not null default true,
 status text not null default 'pending'
  check(status in ('pending','approved','rejected')),
 created_by integer references people(id) on delete set null,
 approved_by integer references people(id) on delete set null,
 approved_at timestamptz,
 last_test_at timestamptz,
 last_test_status text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index brief_delivery_channels_team_idx
 on brief_delivery_channels(team,status,id desc);
create table brief_deliveries (
 id bigint generated always as identity primary key,
 team text not null,
 channel_id bigint not null references brief_delivery_channels(id)
  on delete cascade,
 brief_id bigint references weekly_briefs(id) on delete set null,
 trigger text not null
  check(trigger in ('test','manual','scheduled','retry')),
 status text not null default 'queued'
  check(status in ('queued','sending','sent','failed')),
 attempts integer not null default 0 check(attempts between 0 and 5),
 next_retry_at timestamptz,
 response_status integer,
 error text,
 created_by integer references people(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 sent_at timestamptz);
create index brief_deliveries_team_idx
 on brief_deliveries(team,id desc);
create index brief_deliveries_due_idx
 on brief_deliveries(status,next_retry_at)
 where status='failed';
create unique index brief_deliveries_scheduled_once_idx
 on brief_deliveries(channel_id,brief_id)
 where trigger='scheduled' and brief_id is not null;
