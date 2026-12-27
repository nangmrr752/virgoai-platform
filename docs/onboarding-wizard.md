# Guided onboarding wizard

Overview opens with a **Guided setup** checklist card, and a fresh
workspace (administrator alone, nothing connected yet) opens the wizard
overlay automatically on first sign-in.

Six steps, each deep-linking into the real feature page:

1. **Organization** — confirm the organization/workspace and who can sign in (`#Admin/people`).
2. **Model** — choose the default chat model and test the model server (`#Admin/models`).
3. **Connectors** — connect device, network, server, security, DevOps and application tools (`#Connect/connectors`).
4. **Security** — review AI-attacker defence, approvals and least-privilege agent access (`#Security/ai-defense`).
5. **Team** — invite the IT team with least-privilege modules (`#Admin/people`).
6. **Demo & finish** — load labelled sample data to explore safely (`#Connect/vendor-validation`).

## Progress, resume, skip

- Progress, current step, completed steps, skipped steps and dismissal
  persist server-side per person + workspace (`onboarding_state`,
  migration `0107_onboarding_wizard`), so closing the wizard, signing
  out, or switching devices resumes at the saved step.
- Any step can be skipped; completing a skipped step later moves it to
  done. **Finish setup** completes the remaining steps, **Dismiss**
  hides the overlay without losing place, and a completed wizard can be
  run again from the Overview card.
- The card and wizard are fully English/Khmer (EN | ខ្មែរ) through the
  shared `platform/src/i18n.js` catalog, including Khmer numerals in
  the progress line.

## Honest limits

- The wizard is a guided checklist: it changes nothing outside its own
  progress row. Each step's real work happens on the linked feature
  page, under that page's own permissions and approvals.
- Signals shown in the wizard (organization name, configured model,
  team size) are read live from the workspace; a step is only marked
  done when the administrator marks it — Virgo does not infer
  completion from signals.
- Auto-open happens only for a fresh workspace; existing teams see the
  Overview card and start it when they choose.
