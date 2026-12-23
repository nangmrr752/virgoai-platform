-- The header bell shows events newer than the last time a person opened it.
alter table people add column notices_seen timestamptz not null default now();
-- Several services assign incidents, so the database records when it happened.
alter table security_incidents add column assigned_at timestamptz;
create function stamp_incident_assignment() returns trigger language plpgsql as $$
begin
  new.assigned_at := case when new.assigned_to is not null then now() end;
  return new;
end $$;
create trigger security_incident_assigned before insert on security_incidents
  for each row execute function stamp_incident_assignment();
create trigger security_incident_reassigned before update of assigned_to on security_incidents
  for each row when (new.assigned_to is distinct from old.assigned_to)
  execute function stamp_incident_assignment();
