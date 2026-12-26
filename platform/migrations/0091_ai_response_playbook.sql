-- Autonomous AI response playbook (Security -> AI response).
create table ai_response_playbooks (
 id bigserial primary key, team text not null references teams(name),
 name text not null check(char_length(name) between 1 and 160),
 owner text not null default '', status text not null default 'active'
  check(status in ('active','paused','archived')),
 min_score integer not null default 70 check(min_score between 1 and 100),
 sources jsonb not null default '[]'::jsonb,
 actions jsonb not null default '[]'::jsonb,
 auto_actions jsonb not null default '[]'::jsonb,
 dry_run boolean not null default true,
 ttl_minutes integer not null default 60 check(ttl_minutes between 5 and 10080),
 created_by integer references people(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(team,name));
create table ai_response_runs (
 id bigserial primary key, team text not null references teams(name),
 playbook_id bigint references ai_response_playbooks(id) on delete set null,
 source text not null, trigger_ref text not null default '',
 actor text not null default '', agent_name text not null default '',
 score integer not null check(score between 0 and 100),
 severity text not null check(severity in ('low','medium','high','critical')),
 status text not null default 'planned'
  check(status in ('planned','dry_run','pending_approval','approved_not_executed','executed','rejected','rolled_back','expired')),
 detail jsonb not null default '{}'::jsonb,
 requested_by integer references people(id), decided_by integer references people(id),
 expires_at timestamptz, rollback_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index ai_response_runs_team_idx on ai_response_runs(team,status,id desc);
create table ai_response_actions (
 id bigserial primary key, team text not null references teams(name),
 run_id bigint not null references ai_response_runs(id) on delete cascade,
 action text not null, target text not null default '', risk text not null,
 status text not null default 'planned'
  check(status in ('planned','dry_run','pending_approval','approved_not_executed','executed','rejected','rolled_back','expired')),
 detail jsonb not null default '{}'::jsonb,
 expires_at timestamptz, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index ai_response_actions_run_idx on ai_response_actions(run_id,id);
