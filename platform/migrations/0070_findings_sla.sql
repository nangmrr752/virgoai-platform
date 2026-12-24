-- Pentest phase 9: findings SLA, owner, cross-engagement dedupe, trend.
-- Owner is an operator label; sla_due_at overrides the severity default
-- (critical 7d, high 30d, medium 90d, low 180d, info 365d from first_seen).
-- resolved_at is set when a finding leaves open (fixed/false_positive/
-- accepted) and cleared when it reopens, so trend buckets are honest.
alter table pentest_findings
  add column owner text check(owner is null or char_length(owner) between 1 and 120),
  add column sla_due_at timestamptz,
  add column resolved_at timestamptz;
update pentest_findings set resolved_at = updated_at
  where status in ('fixed','false_positive','accepted') and resolved_at is null;
create index pentest_findings_team_status on pentest_findings(team,status,severity,first_seen);
create index pentest_findings_owner on pentest_findings(team,owner) where owner is not null;
