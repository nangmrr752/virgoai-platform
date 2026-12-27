# Accessibility

Virgo targets WCAG 2.2 AA for the platform shell, every feature page
and the public docs site, in English and Khmer, light and dark,
desktop and mobile.

## What is guaranteed

- **Keyboard**: a skip-to-main-content link is the first tab stop;
  every control is reachable and shows a 2px focus outline
  (`:focus-visible`, including inputs, summaries and links). The
  command palette is a combobox/listbox with arrow-key navigation;
  the onboarding wizard, phone drawer, notifications panel and
  `Sheet` dialogs move focus in, trap Tab, close on Escape and
  return focus to the opener.
- **Landmarks and headings**: one `main` (labelled with the current
  feature), a labelled primary `aside`/`nav`, workflow shortcuts
  navigation, and one `h1` per page — including Admin, whose heading
  is visually hidden but announced instead of `display: none`.
- **Names and labels**: icon buttons, search boxes, filters and
  progress bars carry accessible names in English and Khmer;
  placeholder text is never the only label. Toggle state is exposed
  (`aria-pressed`, `aria-expanded`, `aria-current`).
- **Contrast**: text meets 4.5:1 (3:1 for large text) in both
  themes, including status pills — ok/warn/bad/overdue colours are
  theme-aware instead of flattened by the generic pill wash.
- **Target size**: interactive targets are at least 24×24 CSS px
  (WCAG 2.5.8 AA); summaries, block links, language/theme buttons
  and checkbox/radio labels were raised from 16–22px.
- **Motion and forced colors**: `prefers-reduced-motion` disables
  animation, transitions and smooth scrolling in the platform and
  the docs site; `forced-colors` keeps focus, pills and pressed /
  current state visible in Windows High Contrast.

## How it is checked

An automated sweep renders all 86 features across the nine
workflows in six modes (desktop, mobile, dark, Khmer, Khmer mobile,
reduced motion) plus the docs site (home, features, API, install,
release) and probes accessible names, placeholder-only labels,
target sizes, heading structure, landmarks, computed contrast,
overflow and animation under reduced motion. Keyboard tab order,
focus visibility and palette focus behaviour are checked directly.
A platform test guards the skip link, landmarks, CSS rules, dialog
contract and docs-site equivalents so regressions fail CI.

## Honest limits

- The sweep uses a fresh empty workspace with no model server;
  populated-data layouts rely on per-feature previews. Contrast is
  computed from solid backgrounds — text over gradients, images or
  canvas charts (workflow graph, capacity charts) is checked
  visually, not by the probe.
- Long-form feature body copy and server/API messages remain
  English in Khmer mode (see `docs/khmer-localization.md`); their
  accessible names follow the same rule.
- No screen-reader pass with a real assistive technology
  (NVDA/JAWS/VoiceOver) has been run yet; names, roles and states
  are verified in the accessibility tree only.

## សង្ខេបជាភាសាខ្មែរ

Virgo មានគោលដៅ WCAG 2.2 AA សម្រាប់គ្រប់ទំព័រមុខងារ និងគេហទំព័រឯកសារ
ជាភាសាអង់គ្លេស និងខ្មែរ ទាំងភ្លឺ និងងងឹត ទាំង desktop និង mobile។
មានតំណរំលងទៅមាតិកាចម្បង ការផ្តោតដែលមើលឃើញច្បាស់ដោយក្តារចុច
ឈ្មោះសម្រាប់ប៊ូតុង និងវាលស្វែងរក កម្រិតពណ៌គ្រប់គ្រាន់
ទំហំគោលដៅយ៉ាងតិច 24px និងការគោរព `prefers-reduced-motion`។
ដែនកំណត់៖ មិនទាន់បានសាកល្បងជាមួយ screen reader ពិតនៅឡើយ។
