# Cloud asset inventory

Operations → Governance → **Assets** inventories AWS, GCP and Azure
resources from exports you paste or upload. Virgo holds no cloud
credentials and never changes a resource — it scores exposure and
ownership coverage in what you give it.

## Ingest

Name the inventory (snapshots diff against the previous snapshot with
the same name), set inventory owner/environment, then paste or upload
one of:

- **AWS**: AWS Config advanced-query results (`Results`, stringified
  items accepted), Resource Groups Tagging API
  (`ResourceTagMappingList`), `aws ec2 describe-instances`,
  `aws ec2 describe-security-groups`, `aws rds describe-db-instances`,
  `aws s3api list-buckets`, `aws lambda list-functions`, or a generic
  list of those shapes. Public IPs, `PubliclyAccessible`, world-open
  security-group ports, storage encryption and owner/environment tags
  are read when present.
- **GCP**: Cloud Asset Inventory export (`assets[]` with `assetType`
  and `resource.data`), or `gcloud` JSON lists for Compute instances,
  storage buckets, Cloud SQL and firewall rules. NAT IPs, authorized
  networks `0.0.0.0/0`, world-open firewall ports, public bucket ACLs
  and owner/environment labels are read when present.
- **Azure**: Azure Resource Graph query results (`data[]`) or
  `az resource list` / service list JSON (`Microsoft.*` types).
  `publicNetworkAccess`, `allowBlobPublicAccess`, NSG rules open to
  `*`/`Internet`, HTTPS-only-off and owner/environment tags are read
  when present.
- **Generic JSON**: `{assets:[{provider,name,type,account,region,
  owner,environment,public,public_storage,encrypted,ports,state}]}`.
- **CSV**: header row with at least `name`, plus optional
  `provider,type,account,region,owner,environment,public,encrypted,
  ports,state`.

Limits: 500 KB pasted, up to 2,000 assets. Only normalized fields are
stored (name, provider, type/category, account/project/subscription,
region, owner/environment/criticality tags, exposure, open sensitive
ports, encryption flag, state) — the raw export and other tags are
not kept.

## Scoring

Each asset gets a 0–100 risk score with `[A1]` refs and named
reasons: publicly readable storage (+50), publicly reachable (+32),
sensitive ports open to the world — SSH/RDP/database/admin ports
(+38; other world-open ports +14), encryption reported off (+22),
no owner tag (+12), unknown exposure on a storage/database asset
(+10), public + high-criticality (+10), no environment tag (+8),
stopped/deallocated/terminated state (+8). The inventory risk is the
worst asset, gated proceed <40 / caution 40–69 / block 70+.

Summary counts cover providers, categories (compute, storage,
database, network, identity, container, serverless, other),
accounts/projects/subscriptions, regions, public assets, public
storage, sensitive ports, unencrypted, unowned, missing environment,
stopped assets and per-owner counts. The UI can search assets and
filter by provider.

## Snapshots, diff, incidents

Every ingest is kept. The diff vs the previous snapshot of the same
inventory lists added/removed assets, changed assets (exposure,
owner, environment, encryption, state, risk), newly public assets,
exposure resolved, newly unowned and owner-assigned assets, and the
risk delta. Assets at risk 70+, publicly readable storage, or with
sensitive ports open to the world open a deduped incident
(`cloud-assets:<inventory>`); a later snapshot with none of those
auto-resolves it while it is still open and unassigned.
Administrators can archive/restore snapshots.

## Honest limits

- Snapshot-based: Virgo sees only what you paste, when you paste it.
  There is no live AWS/GCP/Azure connection, polling or webhook yet,
  so a partial export looks like a smaller estate.
- Exposure is judged from fields in the export. A bucket whose policy
  is not in the export is `unknown`, not proven private; Lambda /
  function public access (resource policies) is not read.
- Scores are a triage heuristic. An intentionally public load
  balancer or website bucket scores points until an operator accepts
  it — there is no accept/allowlist workflow yet.
- Owner/environment come from tags/labels named owner, team,
  owned-by, contact, maintainer / environment, env, stage. Other tag
  names are not read, and Virgo cannot assign owners in the cloud.

Migration `0075_cloud_assets`.
