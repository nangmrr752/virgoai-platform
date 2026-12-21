create table workload_routing (
  team text primary key references teams(name),
  revision integer not null,
  rules jsonb not null
);
alter table turns add column private_context boolean not null default false;
