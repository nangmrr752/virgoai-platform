create table desk_tickets (
 id serial primary key, team text not null references teams(name),
 requester int not null references people(id), assignee int references people(id),
 title text not null, description text not null,
 category text not null check(category in ('Access','Hardware','Software','Network','Security','Other')),
 priority text not null check(priority in ('Critical','High','Normal','Low')),
 status text not null default 'Open' check(status in ('Open','In progress','Review','Approved','Resolved')),
 plan text, proposed_by int references people(id), reviewed_by int references people(id),
 revision int not null default 1, created timestamptz not null default now(),
 updated timestamptz not null default now(), due timestamptz not null, escalated timestamptz, resolved timestamptz,
 check(proposed_by is null or proposed_by<>reviewed_by)
);
create index desk_queue on desk_tickets(team,status,due);
create index desk_person on desk_tickets(team,requester,id desc);
create table desk_history (
 ticket int references desk_tickets(id) on delete cascade, revision int not null,
 actor int not null references people(id), action text not null, note text not null,
 created timestamptz not null default now(),primary key(ticket,revision)
);
