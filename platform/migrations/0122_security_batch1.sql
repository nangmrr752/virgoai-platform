-- Security batch 1 (2026-12-28 review): distinct platform-admin flag
-- and vendor endpoint approval state.
-- Workspace role='admin' is no longer global: only platform_admin may
-- cross workspaces or change global settings. Existing deployments
-- keep one platform admin: the earliest admin account. Operators can
-- promote/demote others from Admin -> Users (platform admin only).
alter table people
 add column platform_admin boolean not null default false;
update people set platform_admin=true
 where id=(select id from people where role='admin' order by id limit 1);
create index people_platform_admin_idx
 on people(platform_admin) where platform_admin;

-- Vendor targets whose endpoint host is not bound to the vendor
-- (self-hosted/generic) need approval by a different administrator
-- before any credential is sent, manually or on the health schedule.
-- Known vendor hosts are backfilled approved; everything else fails
-- closed as pending until approved. Changing vendor/endpoint/
-- credential/auth resets proof and approval in the API upsert.
alter table vendor_validation_targets
 add column approval_status text not null default 'pending'
  check(approval_status in ('pending','approved')),
 add column approval_requested_by integer references people(id),
 add column approved_by integer references people(id),
 add column approved_at timestamptz;
update vendor_validation_targets
 set approval_requested_by=created_by
 where approval_requested_by is null;
update vendor_validation_targets
 set approval_status='approved',approved_at=now()
 where auth_type='none'
  or (vendor_key='slack' and endpoint ~* '^https://(slack\.com|api\.slack\.com)([:/]|$)')
  or (vendor_key='jira' and endpoint ~* '^https://[^/@]+\.atlassian\.net([:/]|$)')
  or (vendor_key='servicenow' and endpoint ~* '^https://[^/@]+\.service-now\.com([:/]|$)')
  or (vendor_key='aws-cloud' and endpoint ~* '^https://([^/@]+\.)?amazonaws\.com([:/]|$)')
  or (vendor_key='azure-cloud' and endpoint ~* '^https://management\.azure\.com([:/]|$)')
  or (vendor_key='gcp-cloud' and endpoint ~* '^https://([^/@]+\.)?googleapis\.com([:/]|$)')
  or (vendor_key='crowdstrike' and endpoint ~* '^https://([^/@]+\.)?crowdstrike\.com([:/]|$)')
  or (vendor_key='defender' and endpoint ~* '^https://api\.security\.microsoft\.com([:/]|$)')
  or (vendor_key='nessus' and endpoint ~* '^https://cloud\.tenable\.com([:/]|$)');
create index vendor_validation_targets_approval_idx
 on vendor_validation_targets(team,approval_status,id);
