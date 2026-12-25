-- Connector Hub Phase 4 DevOps + applications: scope_ref (owner/repo,
-- organization, page id, project) lives in instance detail jsonb; add
-- a category/status index for the Connect inventory cards.
create index if not exists connector_instances_category_status_idx
  on connector_instances(team, category, status);
