# English / Khmer localization

Virgo speaks English and Khmer (ខ្មែរ) across the shell and feature pages. Use the **EN | ខ្មែរ**
switcher in the header (also on the sign-in screen) or the command palette
(**Ctrl/⌘ K** → "Switch language…").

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
- The choice persists per browser in `localStorage` (`virgo.locale`);
  first visit follows the browser language (`km*` → Khmer, else English).
  `<html lang>` and the format locale switch together.
- Typography: the bundled Noto Sans Khmer face (`Khmer` in
  `platform/src/style.css`, SIL OFL) leads the font stack when Khmer is
  active, with taller line-height for Khmer ascenders/descenders
  (`platform/src/i18n.css`). No webfont is fetched at runtime.

## Honest limits

- Long-form feature-page body copy, user content (chat, documents, ticket
  text, code) and server/API error messages stay in their original
  language; only catalogued UI phrases translate, and anything missing
  falls back to English instead of breaking the page. New feature copy
  should add its phrases/descriptions to `platform/src/i18n.js`.
- The locale is per-browser, not synced to the user account or workspace,
  so a second device starts from its own browser language.
- Technical product names (GitLab, MCP, SBOM, ARTEX…) stay in Latin script
  in both languages, matching how Cambodian IT teams write them.
