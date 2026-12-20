-- Incident postmortem drafts: one per incident, editable markdown,
-- optionally published to workspace Knowledge (resources). Action items
-- are a checklist owned by the postmortem.
create table incident_postmortems (
  id bigserial primary key,
  incident_id bigint not null unique references security_incidents(id) on delete cascade,
  team text not null references teams(name),
  body text not null,
  status text not null default 'draft' check(status in ('draft','final')),
  source text not null default 'manual' check(source in ('ai','template','manual')),
  model text,
  author integer not null references people(id),
  editor integer references people(id),
  knowledge_id integer references resources(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index incident_postmortems_team on incident_postmortems(team,updated_at desc);

create table postmortem_actions (
  id bigserial primary key,
  postmortem_id bigint not null references incident_postmortems(id) on delete cascade,
  title text not null,
  owner_email text,
  due_at date,
  done boolean not null default false,
  done_at timestamptz,
  created_by integer not null references people(id),
  created_at timestamptz not null default now()
);
create index postmortem_actions_list on postmortem_actions(postmortem_id,done,id);
