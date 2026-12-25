-- NOCA-style guarded computer actions: approved exact calls may be
-- dispatched ONLY to an external isolated executor; the platform host
-- never drives desktop/browser/terminal itself.
alter table computer_calls drop constraint computer_calls_status_check;
alter table computer_calls add constraint computer_calls_status_check
  check(status in ('proposed','approved','approved_not_executed',
    'dispatching','executed','failed','rejected','expired','stale',
    'unknown','reconciled','blocked'));
alter table computer_calls
  add column timeout_seconds integer not null default 30
    check(timeout_seconds between 5 and 120),
  add column max_output_bytes integer not null default 16384
    check(max_output_bytes between 1024 and 65536),
  add column dispatch jsonb,
  add column result jsonb,
  add column bridge jsonb,
  add column executed_at timestamptz;
alter table computer_tasks drop constraint computer_tasks_status_check;
alter table computer_tasks add constraint computer_tasks_status_check
  check(status in ('draft','planned','observing','awaiting_approval',
    'executing','paused','takeover','killed','completed','failed'));
