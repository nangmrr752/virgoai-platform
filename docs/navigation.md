# Workflow navigation

Virgo is organized by workflow, not by one page per feature. The sidebar
shows nine stable workflows; related features are tabs/links inside the
active workflow, while Connectors, Incidents, Security · ARTEX and the AI
Workspace keep full-page surfaces.

| Workflow | Features |
| --- | --- |
| Overview | Health, My work, daily picture |
| Connect | Connectors, infrastructure connections, marketplace, MCP tools, knowledge/telemetry sources |
| Observe | Health, AI services, monitoring, uptime, journeys, weekly brief, log search/analysis, capacity, database |
| Respond | Incidents, Service Desk, Approvals |
| Deliver | Builds, GitLab, changes, IaC, flags, GitOps, DR, chaos |
| Govern | Cost, vendors, compliance, secrets, shield, SBOM, assets, intel, certs |
| Security | Pentest · ARTEX (engagements, closed loop, evidence, sandboxed tools, recording proxy, recurring scans, attack chain, findings SLA) |
| AI Workspace | Chat, Coder, Agents, Bots, Studio, Knowledge |
| Admin | People, roles, usage, audit, models, governance, providers, routing, sessions, sign-in, MFA, notifications, source control, integrations |

## Deep links

Every feature has a canonical hash link, for example `#Connect/connectors`,
`#Observe/uptime`, `#Respond/incidents`, `#Security/pentest`,
`#AI/chat` and `#Admin/people`. Refresh, Back/Forward and bookmarks keep
the exact feature tab. Legacy links keep working: `#Security` opens
Incidents, `#Operations` opens Observe → Health, `#Operations/uptime`
opens Uptime, `#Chat` opens AI Workspace → Chat, and
`#Service Desk/<id>` still opens that ticket.

## Search, favorites and permissions

Ctrl/⌘ K (or `?`) searches every feature you can access by label,
workflow and keywords, plus chats, tickets, incidents, documents and
bots. Star any feature in the sidebar to pin it under Favorites; Recent
keeps your last features. Both are stored only in your browser
(`localStorage`) and are filtered by your current module permissions —
a feature you cannot access is never shown in the sidebar, palette,
favorites, recent list or mobile dock. Permissions themselves are
unchanged: navigation hiding is presentation, API authorization still
decides access.

On phones the bottom dock offers Overview, Connect, Respond, Security
and AI shortcuts plus More for the full workflow drawer.

## Alert noise

Alert-noise analysis is not part of this navigation branch. When it
lands, it belongs in **Observe** as an “Alert noise” tab beside
Monitoring/Uptime; the registry in `platform/src/navigation.js` marks
the exact integration point. It is deliberately not shown until the
feature itself ships.
