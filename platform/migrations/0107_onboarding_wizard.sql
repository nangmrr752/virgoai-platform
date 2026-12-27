-- Guided onboarding wizard: per-person, per-workspace checklist progress.
-- Steps are deep links into existing feature pages; this table only
-- remembers place (current step, completed/skipped, dismissed) so the
-- wizard can resume exactly where the administrator left it.
create table onboarding_state (
 id bigserial primary key,
 team text not null references teams(name),
 person_id integer not null references people(id) on delete cascade,
 status text not null default 'in_progress'
  check(status in ('in_progress','completed','dismissed')),
 current_step text not null default 'organization'
  check(current_step in
   ('organization','model','connectors','security','team','demo')),
 completed_steps jsonb not null default '[]'::jsonb,
 skipped_steps jsonb not null default '[]'::jsonb,
 started_at timestamptz,
 completed_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,person_id));
create index onboarding_state_team_idx
 on onboarding_state(team,status,id desc);
