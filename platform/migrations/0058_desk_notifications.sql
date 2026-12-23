-- Service desk events are announced once each, so history rows need one key.
alter table desk_history add column id bigint generated always as identity;
create unique index desk_history_id on desk_history(id);
create index desk_history_created on desk_history(created);
alter table notification_log drop constraint notification_log_source_check;
alter table notification_log add constraint notification_log_source_check
  check (source in ('approval','incident','triage','studio','desk_created','desk_update','desk_overdue'));
