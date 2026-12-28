-- AI operations daily brief: extend the weekly brief in place so history,
-- API route and evidence refs stay stable. Schedules gain daily/weekly
-- cadence, an IANA timezone + minute and a brief language; briefs record
-- cadence/language/delivery, and per-person read receipts power the
-- in-app unread state. Scheduled briefs remain deterministic template
-- briefs (no user context for AI usage accounting in the background).
alter table weekly_briefs
 add column cadence text not null default 'manual'
  check(cadence in ('manual','daily','weekly')),
 add column language text not null default 'en'
  check(language in ('en','km')),
 add column delivered_at timestamptz not null default now();
alter table weekly_brief_schedules
 add column cadence text not null default 'weekly'
  check(cadence in ('daily','weekly')),
 add column timezone text not null default 'UTC'
  check(char_length(timezone) between 1 and 80),
 add column minute integer not null default 0
  check(minute between 0 and 59),
 add column language text not null default 'en'
  check(language in ('en','km')),
 add column last_status text,
 add column last_error text;
create table weekly_brief_reads (
 brief_id bigint not null references weekly_briefs(id) on delete cascade,
 person integer not null references people(id) on delete cascade,
 read_at timestamptz not null default now(),
 primary key(brief_id,person));
create index weekly_brief_reads_person_idx
 on weekly_brief_reads(person,brief_id desc);
