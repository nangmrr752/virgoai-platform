-- Pentest phase 6: recording proxy HAR capture. A capture session is a
-- short-lived, token-authenticated proxy bound to one engagement's scope.
-- Only in-scope traffic is forwarded and recorded (redacted + sealed like
-- HAR imports); out-of-scope requests are refused and only counted.
create table pentest_capture_sessions (
  id bigserial primary key,
  engagement_id bigint not null references pentest_engagements(id) on delete cascade,
  team text not null references teams(name),
  status text not null default 'running'
    check(status in ('running','stopped','expired')),
  listen_host text not null check(char_length(listen_host) between 1 and 64),
  listen_port integer check(listen_port between 1 and 65535),
  token_hash text not null,
  captured integer not null default 0,
  skipped_out_of_scope integer not null default 0,
  skipped_other integer not null default 0,
  started_by integer references people(id),
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  stopped_at timestamptz
);
create index pentest_capture_engagement on pentest_capture_sessions(engagement_id,id desc);
create unique index pentest_capture_one_running
  on pentest_capture_sessions(engagement_id) where status='running';

alter table pentest_traffic drop constraint pentest_traffic_source_check;
alter table pentest_traffic add constraint pentest_traffic_source_check
  check(source in ('har','replay','role_compare','discovery','proxy'));
alter table pentest_traffic
  add column capture_session_id bigint references pentest_capture_sessions(id) on delete set null,
  add column duration_ms integer,
  add column request_bytes integer,
  add column response_bytes integer;
create index pentest_traffic_capture on pentest_traffic(capture_session_id,id);
