-- ARTEX depth: parallel workers, interception rules, turbo mode,
-- turn budget with wrap-up reserve, searchable worker trace memory.
alter table pentest_engagements drop constraint if exists pentest_engagements_approval_mode_check;
alter table pentest_engagements add constraint pentest_engagements_approval_mode_check
  check(approval_mode in ('manual','auto_passive','auto_scope','turbo'));
alter table pentest_engagements
  add column worker_concurrency integer not null default 3 check(worker_concurrency between 1 and 8),
  add column turn_budget integer not null default 100 check(turn_budget between 1 and 10000),
  add column turns_used integer not null default 0 check(turns_used >= 0),
  add column wrapup_reserve_turns integer not null default 5 check(wrapup_reserve_turns between 0 and 1000);
create table pentest_interception_rules (
  id bigserial primary key,
  engagement_id bigint not null references pentest_engagements(id) on delete cascade,
  team text not null references teams(name),
  name text not null,
  match_type text not null check(match_type in ('string','regex','argv_prefix')),
  action text not null check(action in ('deny','approve','require_human')),
  pattern text not null check(char_length(pattern) between 1 and 500),
  priority integer not null default 50 check(priority between 1 and 100),
  enabled boolean not null default true,
  created_by integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index pentest_interception_engagement on pentest_interception_rules(engagement_id,enabled,priority desc);
create table pentest_worker_traces (
  id bigserial primary key,
  engagement_id bigint not null references pentest_engagements(id) on delete cascade,
  team text not null references teams(name),
  intent_id bigint references pentest_intents(id) on delete set null,
  worker_id text not null default 'planner',
  event text not null,
  kind text,
  target text,
  summary text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index pentest_traces_engagement on pentest_worker_traces(engagement_id,id desc);
create index pentest_traces_search on pentest_worker_traces using gin (to_tsvector('simple', summary || ' ' || event || ' ' || coalesce(kind,'') || ' ' || coalesce(target,'')));
