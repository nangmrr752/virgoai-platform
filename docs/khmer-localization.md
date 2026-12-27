# English / Khmer localization

Virgo's shell speaks English and Khmer (ខ្មែរ). Use the **EN | ខ្មែរ**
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
- A shared catalog of common actions (Save/Cancel/Approve…) and status
  words (Healthy/Pending/Critical…) in `platform/src/i18n.js` for feature
  pages as they migrate.
- Dates, times, numbers, percents and currency through
  `platform/src/format.js`: Khmer uses `km-KH-u-nu-khmr`, so month names and
  numerals localize (២៧ ធ្នូ ២០២៦). Khmer plurals take no suffix.

## How it works

- `platform/src/i18n.js` is the catalog and framework: `translate(locale,
  key, params)` with `{name}` interpolation and a locale → English → key
  fallback chain, so a missing string degrades to English instead of
  breaking the page. Tests assert the English and Khmer catalogs have
  identical keys and that every workflow/feature has a Khmer label.
- The choice persists per browser in `localStorage` (`virgo.locale`);
  first visit follows the browser language (`km*` → Khmer, else English).
  `<html lang>` and the format locale switch together.
- Typography: the bundled Noto Sans Khmer face (`Khmer` in
  `platform/src/style.css`, SIL OFL) leads the font stack when Khmer is
  active, with taller line-height for Khmer ascenders/descenders
  (`platform/src/i18n.css`). No webfont is fetched at runtime.

## Honest limits

- This is the shell/navigation/common pass. Deep feature-page body copy,
  form labels inside individual features, and server/API error messages
  remain English until each feature migrates its strings into the catalog;
  the fallback chain makes that incremental.
- The locale is per-browser, not synced to the user account or workspace,
  so a second device starts from its own browser language.
- Technical product names (GitLab, MCP, SBOM, ARTEX…) stay in Latin script
  in both languages, matching how Cambodian IT teams write them.
