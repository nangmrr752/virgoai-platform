# Integration Marketplace, ServiceNow and Splunk

## Where
**Connect → Marketplace**: search the built-in catalog by name, saved connection,
provider or category. “Configured” means a setting exists and “Enabled” the
saved switch — check the individual connection for its latest test result.
Storage-only entries do not activate runtime integrations, and selecting an
integration installs no third-party code. It reuses existing admin APIs/secrets;
MCP tools still need approval and workspace access, repository/CI actions keep
their permissions, and Slack/Jira config applies to the admin's current
workspace. The audit panel starts as a text search for the integration family.

## ServiceNow
One knowledge article per source: HTTPS Table API URL ending
`/api/now/table/kb_knowledge/<32-character sys_id>` plus a read-only bearer
token; Virgo requests the text field. **Test** reads without importing; use
**Knowledge → Sync sources** to import and review its Virgo audience separately
from upstream permissions (see `docs/knowledge.md`).

## Splunk
HTTPS management origin + read-only bearer token for one exact index. The v2
export returns at most 100 events in the selected range and Virgo applies the
search term locally as a case-insensitive substring, so matches beyond those
100 events are omitted. Search from **Operations → Log search** (workspace
access + Log Search permission).
