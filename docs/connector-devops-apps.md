# Connector Hub Phase 4 — DevOps & application connectors

Connect → Connectors. Read-only vendor adapters, labelled
**vendor-read-stub-proven**: proven against local vendor-shaped stub
servers in tests and preview, not yet claimed live on a real system.
Credentials are sealed under `SETTINGS_KEY` and never returned; sync
uses the pinned-IP SSRF-checked transport with explicit per-connector
private-network (LAN) and self-signed-TLS opt-ins. Metadata/link-local
addresses are always refused. Writes remain approval-only and are
never executed. Migration `0085_connector_devops_apps`.

## DevOps adapters

| Connector | Read | Auth / scope |
|---|---|---|
| GitHub Actions | workflows, recent runs, failures | token; scope `owner/repo` |
| GitLab CI | projects, recent pipelines | `PRIVATE-TOKEN`; scope project id or `group/project` |
| Jenkins | jobs, health colour, last build | basic; scope folder/job optional |
| Argo CD live | applications sync/health/revision | bearer |
| Flux live | Kustomizations, HelmReleases readiness via Kubernetes API | bearer; scope namespace optional |
| Terraform Cloud | organization workspaces, latest run status | token; scope organization |
| Ansible AWX / Tower | job templates, recent jobs, host count | bearer |
| Harbor registry | projects, repositories, statistics | basic; scope project optional |
| Docker / OCI registry | catalog repositories, tags (metadata only) | basic |
| SonarQube | projects, quality gate, blocker/critical issues | token; scope project key optional |

GitLab and Jenkins unify with the existing bespoke Operations cards:
the same tools now also normalize into Connector Hub assets/events,
while the older cards keep working unchanged. Virgo never deploys,
syncs, reconciles, applies, launches jobs or reruns pipelines.

## Application adapters

| Connector | Read | Auth / scope |
|---|---|---|
| Microsoft Teams | Graph joined teams, channels status | bearer |
| PagerDuty | services, triggered/acknowledged incidents | API key (`Token token=`) |
| Opsgenie | open alerts, teams | API key (`GenieKey`) |
| Statuspage | page, components, unresolved incidents | API key (`OAuth`); scope page id |
| PostgreSQL health | status/version/connections/replication lag | optional bearer, health path |
| MySQL health | status/version/threads/replica lag | optional bearer, health path |
| Redis health | status/version/clients/keyspace counts | optional bearer, health path |
| RabbitMQ health | overview, nodes, queue/message counts | management basic |
| Kafka health | brokers/topics/partitions/consumer lag | optional bearer, health path |

Database and queue adapters are **metadata only**: only whitelisted
status/version/count/lag fields are kept. Table rows, Redis keys and
values, queue messages and Kafka records are never read or stored —
tests assert data-shaped payload fields are dropped. PostgreSQL,
MySQL, Redis and Kafka read a JSON health/exporter endpoint you
expose (feed path, default `/health`); Virgo does not speak the
database wire protocols. Teams sending, PagerDuty/Opsgenie
acknowledge/resolve and Statuspage updates are writes: approval-only,
never executed.

## Log-anomaly correlation feed

Failed pipelines/builds, degraded GitOps applications, incident-tool
alerts and data-health degradation normalize with `user`, `asset`
and `service` detail fields, so the scheduled log-anomaly scan
(Observe → Log anomaly / Security → Attack correlation) can chain
them with application, network and security logs. Generic OpenAPI
discovery from Phase 1 remains the path for any other application
API. Assets enter ARTEX scope only by explicit operator action
inside an existing engagement scope.
