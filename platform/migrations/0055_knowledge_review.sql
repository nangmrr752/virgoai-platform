alter table resources add column collection text not null default '' check(length(collection)<=60);
alter table knowledge_versions add column collection text not null default '';
alter table turns add column useful boolean;
create table knowledge_reviews (
 id serial primary key,
 resource int not null references resources(id) on delete cascade,
 revision int not null,
 title text not null, body text not null, audience text not null,
 collection text not null, expires_on date,
 created timestamptz not null default now(),
 unique(resource)
);
create or replace function knowledge_revision() returns trigger language plpgsql as $$
begin
 if new.kind='Knowledge' then
  if tg_op='INSERT' then
   new.knowledge_team := (select team from people where id=new.author);
  elsif (old.title,old.body,old.audience,old.expires_on,old.collection) is distinct from
        (new.title,new.body,new.audience,new.expires_on,new.collection) then
   insert into knowledge_versions(resource,revision,title,body,audience,expires_on,collection)
     values(old.id,old.revision,old.title,old.body,old.audience,old.expires_on,old.collection);
   new.revision := old.revision+1;
  end if;
 end if;
 return new;
end $$;
