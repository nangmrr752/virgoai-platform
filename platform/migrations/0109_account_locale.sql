-- Account language sync: EN/KM preference per person + workspace.
-- No row means "follow this browser" (localStorage, then browser
-- language); a row wins on every device after sign-in.
create table account_locale_preferences (
 id bigserial primary key,
 team text not null references teams(name),
 person_id integer not null references people(id) on delete cascade,
 locale text not null check(locale in ('en','km')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(team,person_id));
create index account_locale_preferences_team_idx
 on account_locale_preferences(team,person_id);
