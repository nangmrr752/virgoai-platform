-- Real bundled desktop/terminal executor (Connect -> Computer agents).
-- Targets may register executor_kind 'bundled_desktop' (bundled
-- computer-executor sidecar: isolated Xvnc desktop proof live-desktop,
-- fixed terminal profiles proof live-terminal, real Chromium browser).
alter table computer_targets
  drop constraint if exists computer_targets_executor_kind_check;
alter table computer_targets
  add constraint computer_targets_executor_kind_check
  check (executor_kind in ('stub','bundled_browser','bundled_desktop','external_noca','custom'));
