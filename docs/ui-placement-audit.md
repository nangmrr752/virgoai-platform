# UI placement audit

## Navigation review on 2026-12-28

The navigation registry has 89 URLs for 84 distinct screens across nine workflows. Open a workflow in the sidebar or phone drawer to choose a page. The group expands in place. Starred pages appear as shortcuts when their group is closed. Recently opened destinations appear first in search. The information button beside the header shows the page description.

| Previous menu entry | Current destination |
| --- | --- |
| Admin → Infrastructure | Connect → Infrastructure |
| Admin → Marketplace | Connect → Marketplace |
| Admin → MCP tools | Connect → MCP tools |
| Admin → Connectors | Connect → Sources |
| Security → Attack correlation | Observe → Log anomaly |

Old hashes and saved favorites resolve to the same underlying screen with the same module permission. The feature registry tests check this mapping and reject duplicate destinations. Operations, Admin and the incident workspace use the shared navigation. Tabs inside a page switch views of that task.

Connector Hub separates connected tools, catalog, setup and inventory. Uptime puts the new monitor form behind a disclosure when monitors already exist. Monitoring groups configuration by task. Dismissing guided setup leaves a resume link on Overview.

The Chromium review covers registered routes with a disposable admin workspace, sample records and simulated model discovery. Desktop and phone checks use 1440 × 900 and 390 × 844 viewports. The smoke test also exercises 320px and 768px widths. These checks cover initial layouts and selected interactions. They do not certify every dialog, role, data volume or live integration.

## Previous audit on 2026-12-27

### Scope

- Inventory: all features in `platform/src/navigation.js` (84 across the
  nine workflows: Overview 1, Connect 9, Observe 12, Respond 4,
  Deliver 8, Govern 11, Security 11, AI Workspace 6, Admin 22).
- Surfaces: desktop 1440px and mobile 390px, light and dark, English
  and Khmer.
- Probes per page: horizontal overflow (document and main), elements
  sticking out of the viewport, clipped button/pill/table-header text,
  overlapping interactive controls, unlabeled buttons, `href="#"`
  links, alert banners on load, empty main content, page errors.
- States: empty workspace (fresh install), API-blocked error state,
  legacy/invalid hash routing, command palette, mobile dock.
- Placement review: sidebar order vs in-page tab order and labels,
  workflow row order, and shared pages keeping the tab row of the
  workflow the user came from.

Visibility uses `checkVisibility()`: content inside closed `<details>`
forms and the sticky in-flow mobile dock otherwise produce false
overlap reports.

### Findings fixed

1. **Admin → Governance 502 on load (critical).** The report endpoint
   fired 12 parallel queries; small connection pools (embedded
   Postgres, PgBouncer, `PG_POOL_MAX` minimums) terminated connections
   and the page showed only "Request failed". Report reads now run
   four at a time, and non-public request failures are logged
   server-side with method, path, code and message.
2. **Security → Attack correlation showed Observe tabs (major).** The
   shared `anomaly` tab resolved to the first workflow containing it.
   The tab row now follows the active workflow, so Attack correlation
   keeps Security tabs and Log anomaly keeps Observe tabs.
3. **Tab order/labels disagreed with the sidebar (major).** Connect
   listed Plugin SDK before Vendor validation; Observe interleaved
   Noise/Log anomaly before Log search; Security placed AI red team
   before AI response; Admin ordered Enterprise SSO second; the
   workflow row ran Deliver/Security/Govern/Respond against the
   sidebar's Respond/Deliver/Govern/Security; Govern's tab read
   "Retention" against the sidebar's "Retention & legal hold", and
   Observe's read "Noise" against "Alert noise". All tab rows now
   match sidebar order and labels.
4. **Feature-intro language note in English (minor).** "Headings,
   actions, forms and status follow your language." showed on every
   English page; it now shows only when a non-English locale is active.

### Results at that revision

No horizontal overflow, clipped controls, overlapping interactive
elements, unlabeled buttons, dead `#` links or page errors on any of
the 84 pages in any surface after the fixes. Intentional duplicates
stay: Marketplace/Infrastructure/Connectors/MCP tools appear under
both Connect and Admin (same page, two entry points), and Log anomaly
(Observe) / Attack correlation (Security) share one analysis page with
workflow-correct tabs.

### Limits

The sweep runs against a fresh empty workspace with no model server;
populated-data layouts (long tables, many incidents) are covered by
per-feature previews, not this audit. Khmer deep body copy and
server messages remain English by design (see
`docs/khmer-localization.md`).

## Full-page review on 2026-12-28 (evening)

After 14 direct-to-main commits (clean page structure, Security and
Service Desk layout, admin operations command center on Overview,
navigation consolidation, AI spend forecast in Governance, header
actions and stat tiles, and several Khmer translation passes), every
registered page was swept again on a fresh disposable workspace:
87 features across the nine workflows (Overview 1, Connect 9,
Observe 12, Respond 4, Deliver 8, Govern 11, Security 11,
AI Workspace 6, Admin 25) in five modes — desktop 1440px, mobile
390px, dark, Khmer, and Khmer mobile.

Results: 87/87 in every mode; horizontal overflow 0, visible alerts
0, unlabeled controls 0, clipped headings/buttons 0, exactly one
visible `h1` per page, command palette opens, and an invalid hash
falls back to Overview. The only console errors were the model-list
probe (`GET /api/admin/models`, 502) because the preview has no model
server; the command center shows "Discovery failed" for that tile
instead of breaking the page. One untranslated string was found and
fixed: the My work empty state "No open tickets for you." now has a
Khmer phrase.

Honest limits: fresh empty workspace and no model server, so
populated-data layouts rely on per-feature previews; the sweep checks
initial layout and load state, not every dialog or role.
