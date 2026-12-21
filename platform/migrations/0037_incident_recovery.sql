-- A procedure's authoring incident is not evidence of where it was used.
alter table runbook_runs add column target_incident bigint references security_incidents(id);
create index runbook_recovery on runbook_runs(target_incident,id desc) where target_incident is not null;
