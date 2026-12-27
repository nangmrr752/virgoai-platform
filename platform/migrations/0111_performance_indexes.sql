-- Performance audit: composite indexes for the hot read paths that
-- filter by team/person/module and order by recency. Existing
-- single-column date indexes stay for retention range scans.
-- See docs/performance.md.
create index if not exists events_person_created_idx
  on events(person, created desc);
create index if not exists events_module_id_idx
  on events(module, id desc);
create index if not exists audit_log_team_module_created_idx
  on audit_log(team, module, created desc);
create index if not exists people_team_email_idx
  on people(team, email);
create index if not exists sessions_expires_idx
  on sessions(expires);
create index if not exists settings_kind_team_idx
  on settings(kind, (config->>'team'));
