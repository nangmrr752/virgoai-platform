-- Pentest phase 7: recurring scans + AI replan. Schedules re-run the
-- bounded check catalog on a cadence, snapshot findings each run and diff
-- against the previous run (new / reopened / resolved / severity changed).
-- AI replan is optional per schedule, capped by a per-run token budget and
-- the engagement token budget; its intents still pass the engagement
-- approval mode before anything runs. Pausing (kill switch) disables
-- schedules.
create table pentest_schedules (
  id bigserial primary key,
  engagement_id bigint not null references pentest_engagements(id) on delete cascade,
  team text not null references teams(name),
  name text not null check(char_length(name) between 1 and 120),
  cadence_hours integer not null default 24 check(cadence_hours between 1 and 720),
  enabled boolean not null default true,
  ai_replan boolean not null default false,
  ai_token_budget_per_run integer not null default 4000
    check(ai_token_budget_per_run between 0 and 100000),
  max_checks_per_run integer not null default 10
    check(max_checks_per_run between 1 and 100),
  next_run_at timestamptz not null default now(),
  last_run_at timestamptz,
  last_status text not null default 'idle'
    check(last_status in ('idle','running','done','waiting_approval','waiting_noise','blocked','failed')),
  last_summary text not null default '',
  created_by integer references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(engagement_id,name)
);
create index pentest_schedules_due on pentest_schedules(enabled,next_run_at);
create index pentest_schedules_engagement on pentest_schedules(engagement_id,id desc);

create table pentest_scan_runs (
  id bigserial primary key,
  schedule_id bigint references pentest_schedules(id) on delete set null,
  engagement_id bigint not null references pentest_engagements(id) on delete cascade,
  team text not null references teams(name),
  trigger text not null default 'manual' check(trigger in ('manual','schedule','ai_replan')),
  status text not null default 'running'
    check(status in ('running','done','waiting_approval','waiting_noise','blocked','failed')),
  steps integer not null default 0,
  created_intents integer not null default 0,
  ai_created_intents integer not null default 0,
  waiting_approval integer not null default 0,
  ai_status text not null default 'disabled'
    check(ai_status in ('disabled','done','skipped_budget','skipped_no_model','failed')),
  ai_tokens integer not null default 0,
  snapshot jsonb not null default '[]'::jsonb,
  diff jsonb not null default '{}'::jsonb,
  summary text not null default '',
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index pentest_scan_runs_engagement on pentest_scan_runs(engagement_id,id desc);
create unique index pentest_scan_one_running
  on pentest_scan_runs(engagement_id) where status='running';

alter table pentest_intents drop constraint if exists pentest_intents_source_check;
alter table pentest_intents add constraint pentest_intents_source_check
  check(source in ('planner','ai','manual','retest','replan','schedule','ai_replan'));
