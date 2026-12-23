alter table ai_policies add column spend_alert numeric(14,2) not null default 0 check (spend_alert>=0);
create table model_access_reviews (
  id serial primary key,
  team text not null references teams(name),
  role text not null check (role in ('member','reviewer','developer','analyst','builder','admin')),
  models text[] not null,
  requested_by int not null references people(id),
  requested_at timestamptz not null default now(),
  status text not null default 'pending' check(status in ('pending','approved','rejected','withdrawn')),
  decided_by int references people(id),
  decided_at timestamptz,
  check(status <> 'approved' or requested_by<>decided_by)
);
create unique index one_model_request on model_access_reviews(team,role) where status='pending';
create index active_model_rules on model_access_reviews(team,role,id desc) where status='approved';
create table agent_access_reviews (
  agent bigint primary key references agents(id) on delete cascade,
  revision timestamptz not null,
  reviewer int not null references people(id),
  reviewed_at timestamptz not null default now()
);
