<p align="center"><img src="platform/public/logo.svg" width="92" alt="Virgo AI"></p>

# Virgo AI Platform

[![CI](https://github.com/nangmrr752/virgoai-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/nangmrr752/virgoai-platform/actions/workflows/ci.yml) [![License: AGPL v3 or later](https://img.shields.io/badge/License-AGPL_v3_or_later-blue.svg)](LICENSE)

**The self-hosted AI platform for IT teams.** Virgo connects to the infrastructure you already run — Kubernetes, Prometheus, Grafana, Jenkins, GitLab and your log stores — turns firing alerts into tracked incidents, notifies your team, and helps you investigate and respond with AI, governed by approvals and audit. Your infrastructure, your model server, your data: nothing leaves your network unless you configure it to.

**Alpha release.** Use test data while evaluating the platform. You supply the inference server and model weights. Integrations are read-mostly by design; the Prometheus + Alertmanager alerting path is validated live end-to-end, other integrations so far against mocked tests — see [honest limits](#honest-limits).
![Virgo IT operations dashboard](docs/operations.png)

## What it does

### Operations
- One dashboard for Kubernetes workloads, Prometheus metrics and alerts, Grafana dashboards, Jenkins builds, GitLab CI pipelines, and log search across Elasticsearch, OpenSearch and Loki.
- Connections are workspace-scoped, use dedicated read-only tokens, and store secrets encrypted (AES-256-GCM). Reads are bounded, time out cleanly, and redact log content.
- The one write action — retrying a failed GitLab pipeline — needs a separate token, Duo approval, and re-checks the pipeline is still failed at the same commit before it runs.

### Incidents and alerting
- **Alertmanager webhook:** firing Prometheus alerts open incidents automatically, deduped by fingerprint; resolved alerts auto-resolve incidents that are still unassigned. No need to open the dashboard for an incident to exist. Setup: [docs/alertmanager.md](docs/alertmanager.md).
- **Public status page:** opt-in unauthenticated `/status/<slug>` page with curated services, SLO-linked and incident-derived status, and maintenance windows — titles and times only, never internal evidence. Setup: [docs/status-page.md](docs/status-page.md).
- **SLOs and error budgets:** per-workspace objectives computed from Prometheus (SLI, budget remaining, burn rate), with optional incident alerting when a budget runs low or burns too fast. Setup: [docs/slo.md](docs/slo.md).
- **Notifications:** new and auto-resolved incidents notify your team via Telegram, a generic JSON webhook (Slack-compatible, optional HMAC signing), or email through your SMTP server — with per-channel test sends.
- **Slack app & Jira sync:** Block Kit incident messages with Acknowledge / Assign to me / Resolve buttons and `/virgo` slash commands; Jira issue creation from incidents with two-way status and comment sync. Setup: [docs/slack-jira.md](docs/slack-jira.md).
- Incidents carry ownership, resolution targets, evidence timelines, AI triage recommendations, and administrator approval records.

### Runbooks and approvals
- Reviewed incident runbooks publish to workspace knowledge, agents and Studio workflows.
- Approved runbook execution is guided by scoped checkpoints with recorded verification — Virgo never runs raw commands.
- **My work:** Overview lists your open tickets, pending approvals and assigned incidents, with overdue items marked.
- **Notifications:** the bell in the header shows ticket replies and assignments, approvals waiting for you and incidents, on every page. Details: [docs/notifications.md](docs/notifications.md)
- **Workspace search:** one search box for your conversations and the tickets, incidents, documents and bots you can open. Details: [docs/search.md](docs/search.md)
- **Service desk:** workspace tickets with priority deadlines, assignment, escalation and second-operator plan review, plus AI triage suggestions and read-only Jira/ServiceNow import. Setup: [docs/service-desk.md](docs/service-desk.md).
- **Change intelligence:** Operations → Changes scores every planned or synced (GitLab/Jenkins) change 0–100 from diff size, criticality, incidents, SLO budget, on-call, time window, rollback plan and tests, with a proceed/caution/block gate, freeze windows, audited admin overrides and change-before-incident correlation. Setup: [docs/change-intelligence.md](docs/change-intelligence.md).
- **AI remediation runbooks:** from root-cause leads, Virgo proposes a plan of safe catalog actions only (deployment restart, bounded scale, pipeline retry, signed cache-clear webhook, checklist, notify, verify) citing evidence; a human approves (approval expires), dry-run previews first, execution stops at the first failure with a per-step audit trail. Kubernetes writes use a separate optional write token, never the read-only one. Setup: [docs/remediation.md](docs/remediation.md).
- Agent tool calls, AI triage and Studio runs can require human approval, optionally confirmed with Duo Push.

### Security and governance
- Workspace roles and group grants, independent approval policies, and per-workspace scoping on every route.
- OIDC single sign-on with group-to-role mapping, session management, and MFA by role (TOTP authenticator apps, Duo Universal Prompt).
- Inference policies, per-user quotas, AI cost reporting, and searchable, paginated audit history with filtered CSV export.

### And the rest of the team platform
Chat with your own models, role-scoped Knowledge with retrieval, a Coder workspace, Studio workflow automation, Bots and Agents with approved MCP tools, and a deep Admin console — with a Khmer-inspired interface and English/Khmer support.

| Workspace | What you can do |
| --- | --- |
| Operations | Monitor Kubernetes, Prometheus, Grafana, Jenkins and GitLab; search logs; Alertmanager alerts open incidents automatically |
| Security | Incident queue with evidence, AI triage, runbooks and approvals; review redacted logs and read-only Kubernetes/Elasticsearch feeds |
| Chat | Stream Markdown responses, attach documents, choose models and use optional English or Khmer voice services |
| Knowledge | Publish role-scoped documents and retrieve passages by keyword or optional pgvector search |
| Coder | Test JavaScript locally, review code and optionally edit configured GitHub or GitLab files |
| Studio, Bots and Agents | Build versioned workflows with branching, knowledge and approved sources; share team assistants; run agents with approved MCP tools |
| Administration | Manage accounts, roles, OIDC/MFA, model routing, quotas, usage, cost and audit |

![Virgo dashboard with activity and workspace shortcuts](docs/overview.png)

*Administrator view with sample activity. Available workspaces depend on the signed-in account.*

![Virgo pentest workspace in Security Operations](docs/pentest.png)

*Pentest workspace with a local dummy review, asset graph and exploration intents.*

![Virgo integration Marketplace in Admin](docs/marketplace.png)

*Integration Marketplace: built-in catalog with configured/tested state; nothing third-party is installed.*

## Honest limits

- **Alpha:** interfaces, configuration and the database schema may change between releases. Evaluate with test data on an isolated network.
- Integrations are **read-mostly**: Virgo observes and advises; remediation stays human-approved and manual.
- The Prometheus + Alertmanager path (firing alert → incident → notification → on-call escalation → auto-resolve) is validated live end-to-end against real Prometheus 3.17 and Alertmanager 0.35.1. Other integrations (Kubernetes, Jenkins, GitLab, Grafana, log stores) are proven against mocked tests and disposable CI environments, not yet against a wide range of real production clusters.
- Kubernetes supports multiple named clusters per workspace with namespace allowlists and an All-clusters aggregate view (validated against a real k3s apiserver; see [docs/kubernetes.md](docs/kubernetes.md)). Other connections still cover a single project or instance each.
- Alerting covers Alertmanager ingestion and notifications; unacknowledged incidents escalate to the same channels, and each workspace can keep one on-call rotation (daily/weekly roster, date overrides, optional auto-assign) whose holder is named in notifications — but there is no per-person paging (phone/SMS/push) or per-service roster yet. See [docs/oncall.md](docs/oncall.md).

## Quick start

Install Docker Compose and OpenSSL. You also need a model server with a chat model available — either one you already run, or the bundled Ollama profile:

- **Your own server (default):** start a model server such as Ollama on the Docker host. The default endpoint is `http://host.docker.internal:11434/v1`. For other deployments add `MODEL_URL` to the private environment file before starting.
- **Bundled Ollama:** set `MODEL_URL=http://ollama:11434/v1` in `platform/.env`, start with `docker compose --profile ollama up -d --build`, then pull a model once with `docker compose exec ollama ollama pull llama3.1:8b`.

See [`platform/.env.example`](platform/.env.example) for every setting; copy it to `platform/.env` and replace every placeholder, or generate the two required secrets as shown below.

```sh
git clone https://github.com/nangmrr752/virgoai-platform.git
cd virgoai-platform/platform
umask 077
test -e .env || printf 'DB_PASSWORD=%s\nSETUP_KEY=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env
docker compose up -d --build
```

Open [localhost:3080](http://localhost:3080) on the Docker host. Enter the setup key from `platform/.env`, an organization name and administrator credentials. Use **Check model server** on the setup screen to confirm the model endpoint is reachable from the application container and pick a model ID from the list it returns; if it cannot connect, the screen explains how to fix it, and you can still create the organization and correct the model later in Admin → Models. Keep the setup key private.

Once you are in, connect your infrastructure in **Admin → Infrastructure**, then point Alertmanager at Virgo so alerts open incidents and notify your team: [docs/alertmanager.md](docs/alertmanager.md).

## Documentation

- [Installation, configuration, testing and feature limits](platform/README.md)
- [Alertmanager webhook: alerts open incidents and notify your team](docs/alertmanager.md)
- [SLOs and error budgets from Prometheus](docs/slo.md)
- [Slack app and Jira sync for incidents](docs/slack-jira.md)
- [Change intelligence and deploy risk](docs/change-intelligence.md)
- [AI remediation runbooks with approval gates](docs/remediation.md)
- [Run on Cloudflare (Workers + Containers)](docs/cloudflare-containers.md)
- [Optional isolated Coder executor](coder-executor/README.md)
- [Kubernetes Helm chart](platform/helm)
- [Synthetic uptime checks](docs/uptime.md), [browser journey synthetics](docs/browser-journeys.md), [SBOM & dependency risk](docs/sbom-risk.md), [GitOps deploy tracker](docs/gitops-tracker.md), [AI weekly ops brief](docs/weekly-brief.md), [cloud asset inventory](docs/cloud-assets.md), [threat intel CVE watch](docs/threat-intel.md), [AI alert noise reducer](docs/alert-noise.md), [Connector Hub](docs/connector-hub.md), [network device connectors](docs/connector-network.md), [workflow navigation](docs/navigation.md), [API rate-limit & abuse shield](docs/api-shield.md) and [secrets rotation tracker](docs/secrets-rotation.md)
- [Feature flags & kill switches](docs/feature-flags.md), [database health](docs/db-health.md) and [certificate watchdog](docs/cert-watch.md)
- [Vendor risk & SLA credits](docs/vendor-risk.md), [chaos game days](docs/chaos.md), [capacity forecasting](docs/capacity.md)
- [Compliance evidence](docs/compliance.md), [backup & DR drills](docs/dr-drills.md), [cloud cost](docs/cloud-cost.md) and [IaC drift](docs/iac-drift.md)
- [AI incident commander](docs/incident-commander.md) and [live-validation harness](docs/live-validation.md)
- [Roadmap](ROADMAP.md) and [changelog](CHANGELOG.md)
- [Contributing](CONTRIBUTING.md), [code of conduct](CODE_OF_CONDUCT.md) and [security reporting](SECURITY.md)

## License

[GNU AGPL v3 or later](LICENSE). The bundled Khmer font includes its [SIL Open Font License](platform/public/OFL-NotoSansKhmer.txt).
