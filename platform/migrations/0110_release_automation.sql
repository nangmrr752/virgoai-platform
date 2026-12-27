-- Release automation (Admin -> Release): dry-run release plans only.
-- Virgo prepares version bump, changelog, notes, QA checklist,
-- screenshot/poster prompts and rollback steps; it never tags, pushes
-- or publishes. Publishing stays a separate owner gate on GitHub.
create table release_plans (
 id bigserial primary key,
 team text not null references teams(name),
 version text not null,
 bump text not null check(bump in ('patch','minor','major','prerelease')),
 status text not null default 'draft'
  check(status in ('draft','validated','ready')),
 plan jsonb not null default '{}'::jsonb,
 created_by integer references people(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index release_plans_team_idx on release_plans(team,id desc);
