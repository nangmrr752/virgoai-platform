# Performance audit

Measured on the local preview (disposable embedded Postgres, empty
workspace) before and after the fixes below. Numbers are local and
indicative, not a production benchmark.

## Before

- Initial bundle: one JavaScript chunk of 1,716,396 bytes and one CSS
  file of 244,308 bytes, served uncompressed with `max-age=0` — every
  visit revalidated and downloaded all 86 features up front.
- Docs site: `data.json` was 1,277,275 bytes (every guide body in
  English and Khmer plus the 347-route API catalog) before first paint.
- `/api/state` answered in about 7–9 ms locally; the cost was payload
  and bundle size, not the API.
- Hot tables (`events`, `audit_log`, `people`, `settings`) had only
  single-column date indexes for team/module/recency queries.
- The Khmer DOM localizer disconnected and reconnected its
  MutationObserver for every mutated node, and walked mutations even
  in English where nothing changes.

## Fixes

- **Code splitting:** feature pages load on first visit
  (`platform/src/lazy.jsx`). Operations, Security, Agents, Service
  Desk, Approvals, Governance, Marketplace, the flow editor and the
  other heavy surfaces are separate chunks, and each Operations tab
  (Connect/Observe/Respond/Deliver/Govern/Security/Admin features) is
  its own chunk. Initial JavaScript drops to about 713 KB and initial
  CSS to about 140 KB; the Operations shell chunk is about 28 KB
  instead of 502 KB. Log search mounts on first visit instead of
  hidden on every Operations visit.
- **Compression and caching:** the server gzips text responses
  (static assets and JSON over 1 KB) when the client accepts it;
  streaming chat (`application/x-ndjson`) and event streams pass
  through untouched. Hashed `/assets/` files are served
  `public, max-age=31536000, immutable`; the shell and service worker
  revalidate (`no-cache`) so deploys land immediately.
- **Docs payload split:** `data.json` is now a slim index (metadata
  and search text, about 383 KB, roughly 127 KB gzipped). Guide
  bodies load per page from `pages/<slug>.json` and the API catalog
  from `api.json` only when the API page or a search needs it. The
  Pages validator checks the split and that the index stays slim.
- **Database:** migration `0111_performance_indexes` adds composite
  indexes for events by person/module, audit log by team/module,
  people by team, session expiry and settings by kind/team. People
  and agent list reads are capped (1,000 / 500) so a large workspace
  cannot return an unbounded list.
- **Render:** the localizer batches mutations (one
  disconnect/reconnect per batch) and ignores mutations in English.
  HA worker polling pauses while the tab is hidden, matching My work
  and Notices.

## Honest limits

- The initial bundle still contains the shell, chat (including the
  Markdown renderer), the i18n catalog and Overview — about 713 KB
  before gzip, roughly 200 KB over the wire. Splitting chat or the
  catalog further is possible but was not done here.
- Gzip is done in-process per response; a reverse proxy with
  precompressed assets or Brotli will do better at scale.
- List caps are safety bounds, not cursor pagination; workspaces
  beyond the caps need real pagination in those views.
- Indexes help the named query shapes; they are not a substitute for
  `EXPLAIN` on a production-sized database, and no production load
  test is claimed.
- Docs search text is capped per guide, so very deep terms may only
  match once the guide itself is opened.

## សង្ខេបជាភាសាខ្មែរ

ការសាកល្បងល្បឿនបានកាត់បន្ថយទំហំដំបូងយ៉ាងច្រើន៖ JavaScript ពី
1.7 MB ទៅប្រហែល 713 KB, CSS ពី 244 KB ទៅ 140 KB និងឯកសារ docs
ពី 1.28 MB ទៅ 383 KB។ មុខងារនីមួយៗផ្ទុកតែពេលបើកលើកដំបូង
ម៉ាស៊ីនមេបង្ហាប់ gzip និងរក្សាទុក cache សម្រាប់ឯកសារដែលមាន hash
ហើយមូលដ្ឋានទិន្នន័យមាន index បន្ថែមសម្រាប់សំណួរដែលប្រើញឹកញាប់។

