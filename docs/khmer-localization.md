# English / Khmer localization

Virgo speaks English and Khmer (ខ្មែរ) across the shell and feature pages. Use the **EN | ខ្មែរ**
switcher in the header (also on the sign-in screen), the command palette
(**Ctrl/⌘ K** → "Switch language…"), or the profile language setting in
the account sheet.

## What is translated

- All nine workflows and every registered feature label in the sidebar,
  breadcrumbs, document title, favorites/recent, mobile dock and search
  palette. Search still matches the English label and keywords, so typing
  "uptime" finds ពេលដំណើរការ.
- Common shell copy: search, favorites, recent, account, sign out, theme,
  boot/sign-in headings, palette groups and status lines, and the Overview
  heading/activity controls.
- Every registered feature (84 across the nine workflows) has an English
  and Khmer description, shown in the localized feature intro above each
  feature page (chat/coder keep their full-height layout) and in search
  palette hints.
- Deep feature-page chrome: headings, actions, form labels, table heads,
  options, status words and common empty/error copy translate through the
  shared phrase catalog (`PHRASES_KM`, 650+ phrases, plus safe patterns
  such as Search/Add/No … yet/Loading …) applied by
  `platform/src/localize-dom.js`. Placeholder, title and aria-label
  attributes localize too; input values are never touched.
- Public docs site guide bodies: 24 guides are fully translated in
  `docs/km/<slug>.md` — the nine core guides (install, security policy,
  API reference, onboarding, demo data, release automation, GitHub
  Pages, owner workflow pack, accessibility) plus connector hub, vendor
  validation, enterprise SSO, backup & DR, performance, load test
  harness, this localization guide, the public docs site guide, AI
  defense, MCP gateway, LAN relay agent, SSH/WinRM executor, computer
  agent, plugin SDK marketplace and Alertmanager — with a coverage
  indicator, Khmer search and a labelled English fallback for
  untranslated guides ([public-docs-site.md](public-docs-site.md)).
- Dates, times, numbers, percents and currency through
  `platform/src/format.js`: Khmer uses `km-KH-u-nu-khmr`, so month names and
  numerals localize (២៧ ធ្នូ ២០២៦). Khmer plurals take no suffix.

## How it works

- `platform/src/i18n.js` is the catalog and framework: `translate(locale,
  key, params)` with `{name}` interpolation and a locale → English → key
  fallback chain, so a missing string degrades to English instead of
  breaking the page. Tests assert the English and Khmer catalogs have
  identical keys, that every workflow/feature has a Khmer label and
  description, and that phrase translation falls back to English.
- Account language sync: switching while signed in (header, palette or
  profile setting) saves the choice server-side per person + workspace
  (`account_locale_preferences`, migration `0109_account_locale`,
  `GET/POST /api/account/locale`), and `/api/state` carries it so the
  next sign-in on any device restores it before the shell renders.
  Signed-out screens use the per-browser choice (`localStorage`
  `virgo.locale`, first visit follows the browser language `km*` →
  Khmer, else English); the account preference wins once signed in.
  "Use browser default" in the profile clears the saved preference.
  Only `en`/`km` are accepted — anything else is refused with 400.
  `<html lang>` and the format locale switch together.
- Typography: the bundled Noto Sans Khmer face (`Khmer` in
  `platform/src/style.css`, SIL OFL) leads the font stack when Khmer is
  active, with taller line-height for Khmer ascenders/descenders
  (`platform/src/i18n.css`). No webfont is fetched at runtime.

## Honest limits

- Long-form feature-page body copy (24 docs-site guides are translated;
  other guide bodies fall back to English, labelled), user
  content (chat, documents, ticket
  text, code) and server/API error messages stay in their original
  language; only catalogued UI phrases translate, and anything missing
  falls back to English instead of breaking the page. New feature copy
  should add its phrases/descriptions to `platform/src/i18n.js`.
- Sync is per person + workspace: the same person in two workspaces can
  keep different languages, and a device only picks up a change made
  elsewhere at sign-in/reload (no live push to already-open tabs).
- Technical product names (GitLab, MCP, SBOM, ARTEX…) stay in Latin script
  in both languages, matching how Cambodian IT teams write them.
