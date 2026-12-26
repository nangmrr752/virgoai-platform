-- Real bundled Chromium browser executor (Connect -> Computer agents).
-- Targets may now register executor_kind 'bundled_browser' (bundled
-- computer-executor sidecar, real browser tools, proof live-browser)
-- alongside stub / external_noca / custom.
alter table computer_targets
  drop constraint if exists computer_targets_executor_kind_check;
alter table computer_targets
  add constraint computer_targets_executor_kind_check
  check (executor_kind in ('stub','bundled_browser','external_noca','custom'));
