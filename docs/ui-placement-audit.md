# UI placement audit

Every registered feature page is checked for correct placement in its
workflow, not just that it renders.

## Scope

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

## Findings fixed (2026-12-27)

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

## Verified clean

No horizontal overflow, clipped controls, overlapping interactive
elements, unlabeled buttons, dead `#` links or page errors on any of
the 84 pages in any surface after the fixes. Intentional duplicates
stay: Marketplace/Infrastructure/Connectors/MCP tools appear under
both Connect and Admin (same page, two entry points), and Log anomaly
(Observe) / Attack correlation (Security) share one analysis page with
workflow-correct tabs.

## Limits

The sweep runs against a fresh empty workspace with no model server;
populated-data layouts (long tables, many incidents) are covered by
per-feature previews, not this audit. Khmer deep body copy and
server messages remain English by design (see
`docs/khmer-localization.md`).
