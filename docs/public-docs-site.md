# Public docs site

A static, premium documentation site generated from this repository's own
guides — no server, no framework, no tracking.

## What it contains

- Every guide in `docs/` (including `docs/design/`), plus the README
  (Install), platform guide, `SECURITY.md`, `CHANGELOG.md`, `ROADMAP.md`
  and `CONTRIBUTING.md`, grouped into Start / Connect / Observe / Respond /
  Deliver / Govern / Security / AI Workspace / Admin & scale / API & release
  navigation with full-text search.
- A feature catalog generated from the platform registry
  (`platform/src/navigation.js` + `platform/src/i18n.js`): every registered
  feature grouped by workflow, with its canonical deep link.
- A full API reference explorer (`#/api`): every route registered in the
  platform source, extracted statically with auth class, module permission,
  request fields, error statuses and a `curl` example per route, plus a
  downloadable OpenAPI 3.1 `openapi.json`. See
  [api-reference.md](api-reference.md) for conventions and honest limits
  (schemas are inferred from handler fields, not hand-written contracts).
- A release page rendered from `CHANGELOG.md` with the latest published
  pre-release.
- English/Khmer chrome, navigation, search and feature catalog (the shared
  `virgo.locale` choice), dark/light theme, mobile navigation, and the
  bundled Noto Sans Khmer font.
- **Khmer guide bodies for 24 guides** — the nine core guides plus the next 15
  highest-value guides (connector hub, vendor validation, enterprise SSO,
  backup & DR, performance, load test harness, Khmer localization, this
  public docs site guide, AI defense, MCP gateway, LAN relay agent,
  SSH/WinRM executor, computer agent, plugin SDK marketplace and
  Alertmanager), each at `docs/km/<slug>.md` with the same slug as the
  English guide. In Khmer mode a
  translated guide renders its Khmer title/body with a "Khmer body
  available" pill; every other guide falls back to its English body with
  a Khmer note and an "English body" pill — never a broken or silently
  mixed page. The home page shows a coverage indicator
  (core translated / core total, plus translated / all pages), the
  sidebar marks translated guides, and search matches Khmer titles and
  body text as well as English. Adding a translation is one new file:
  `docs/km/<slug>.md` with links relative to that folder; the build
  attaches it, checks its internal links, and updates coverage.

## Build

```sh
node docs-site/build.mjs
```

This writes `docs-site/dist/` (gitignored): `index.html`, `404.html`,
`app.js`, `styles.css`, `data.json`, `assets/` and `.nojekyll`. All paths
are relative, so the folder works under any sub-path. The build fails on
any broken internal documentation link, so link rot is caught locally and
in tests.

Preview locally with any static server, for example:

```sh
python3 -m http.server 4173 --directory docs-site/dist
```

## Publish (owner step)

The output is GitHub Pages-ready, but no workflow is added by this change
and nothing is deployed automatically. The
[GitHub Pages deploy pack](github-pages-deploy.md) prepares the owner
workflow (outside `.github/workflows/`), artifact validation, custom-domain
and rollback steps; publishing stays a separate owner gate. Until then the
site exists only as a local build.

## Honest limits

- The Markdown renderer is a safe subset (headings, lists, tables, code
  fences, blockquotes, links, images); raw HTML in guides is escaped.
- Search runs client-side over the generated index; there is no server-side
  search, analytics or comments.
- Khmer covers the site chrome, feature catalog and 24 guide bodies
  (nine core plus 15 more); the remaining guide bodies stay English
  (labelled fallback)
  until each guide is translated. Code, commands, product names and
  link targets stay in their original form in both languages.
