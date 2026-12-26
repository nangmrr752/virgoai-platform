-- AI output data-leak guard (Security -> Output guard).
create table output_guard_policies (
 id bigserial primary key, team text not null references teams(name),
 name text not null check(char_length(name) between 1 and 120),
 destination text not null default 'external'
  check(destination in ('internal','external','public')),
 source text not null default ''
  check(source in ('','model','tool','rag','agent')),
 category text not null default '',
 min_score integer not null default 0 check(min_score between 0 and 100),
 action text not null default 'block'
  check(action in ('allow','warn','redact','require_approval','block')),
 enabled boolean not null default true,
 created_by integer references people(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(team,name));
create table output_guard_evaluations (
 id bigserial primary key, team text not null references teams(name),
 source text not null default 'model'
  check(source in ('model','tool','rag','agent')),
 destination text not null default 'external'
  check(destination in ('internal','external','public')),
 agent_name text not null default '',
 classification text not null default 'public'
  check(classification in ('public','internal','confidential','restricted')),
 decision text not null
  check(decision in ('allow','warn','redact','require_approval','block')),
 status text not null default 'recorded'
  check(status in ('recorded','pending_approval','approved','rejected','consumed','blocked','expired')),
 score integer not null default 0 check(score between 0 and 100),
 binding_hash text, content_hash text, excerpt text not null default '',
 incident_id bigint, detail jsonb not null default '{}'::jsonb,
 expires_at timestamptz, created_by integer references people(id),
 via text not null default 'ui', created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index output_guard_eval_team_idx on output_guard_evaluations(team,status,id desc);
create table output_guard_tokens (
 team text primary key references teams(name), token_hash text not null,
 created_by integer references people(id), created_at timestamptz not null default now());
