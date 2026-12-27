-- Security audit: public SSO slugs are globally unambiguous, SCIM links
-- cannot cross workspace boundaries, and SAML assertions cannot replay.
create unique index sso_providers_slug_global_idx on sso_providers(slug);
create table saml_assertion_replay (
 provider_id bigint not null references sso_providers(id) on delete cascade,
 assertion_id text not null check(char_length(assertion_id) between 1 and 500),
 expires timestamptz not null,
 primary key(provider_id,assertion_id));
create or replace function scim_user_team_guard() returns trigger as $$
begin
 if not exists(select 1 from people where id=new.person_id and team=new.team) then
  raise exception 'SCIM user workspace mismatch' using errcode='23514';
 end if;
 return new;
end $$ language plpgsql;
create trigger scim_users_team_guard
 before insert or update of team,person_id on scim_users
 for each row execute function scim_user_team_guard();
