alter table resources add column knowledge_team text references teams(name),
 add column expires_on date, add column sync_name text, add column sync_revision text,
 add column synced_at timestamptz, add column sync_due timestamptz, add column sync_failed boolean;
update resources r set knowledge_team=p.team from people p where r.kind='Knowledge' and r.author=p.id;
create index knowledge_due on resources(sync_due) where sync_due is not null;
create table knowledge_versions (
 resource int references resources(id) on delete cascade,
 revision int not null, title text not null, body text not null,
 audience text not null, expires_on date, archived_at timestamptz default now(),
 primary key(resource,revision)
);
create function knowledge_revision() returns trigger language plpgsql as $$
begin
 if new.kind='Knowledge' then
  if tg_op='INSERT' then
   new.knowledge_team := (select team from people where id=new.author);
  elsif (old.title,old.body,old.audience,old.expires_on) is distinct from
        (new.title,new.body,new.audience,new.expires_on) then
   insert into knowledge_versions(resource,revision,title,body,audience,expires_on)
     values(old.id,old.revision,old.title,old.body,old.audience,old.expires_on);
   new.revision := old.revision+1;
  end if;
 end if;
 return new;
end $$;
create trigger knowledge_revision before insert or update on resources
 for each row execute function knowledge_revision();
create view active_knowledge as select * from resources where kind='Knowledge'
 and (expires_on is null or expires_on>(now() at time zone 'UTC')::date);
create unique index knowledge_link on resources(knowledge_team,sync_name) where sync_name is not null;
