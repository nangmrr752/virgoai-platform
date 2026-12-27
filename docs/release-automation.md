# Release automation

Admin → Release (`#Admin/release`) prepares a release plan inside Virgo:
version bump, changelog section, release notes, QA checklist,
screenshot/poster prompts, tag/release **dry-run** validation and a
rollback plan. It is preparation only — Virgo never tags, pushes or
publishes from here. Publishing a GitHub release stays a separate owner
gate, exactly like the push and merge gates.

## Creating a plan

An administrator enters:

- **Current version** (default `0.9.0-alpha`) and a **bump**:
  patch, minor, major or prerelease (channel-aware: `0.9.0-alpha` →
  `0.9.0-alpha.1`; a stable version gains `-alpha`).
- **Feature count** for the notes/poster copy.
- **Merged pull requests**, one per line (`#138 Live vendor validation
  pack`); the notes derive the PR range automatically.
- **Highlights**, one per line; they become the “What's new” bullets and
  the changelog *Added* entries.

The generated plan contains:

- **Release notes** (Markdown): intro, PR range, highlights, merged PR
  list and a standing *Honest limits* section. Downloadable and
  copy-ready for the GitHub release form.
- **Changelog section**: `## [x.y.z] - YYYY-MM-DD` with the highlights,
  ready to paste above a fresh `## [Unreleased]`.
- **QA checklist**: tests, build, CI smoke, full UI sweep
  (desktop/mobile, dark/light, EN/KM), changelog rename, README
  screenshot/counts, migration review, honest-limits review and rollback
  target. Items persist per workspace, so the checklist survives reloads
  and hand-offs.
- **Screenshot prompt**: the QA preview capture spec (Overview + newest
  pages, desktop/mobile, dark/light, EN/KM, `docs/qa-preview.png`).
- **Poster prompt**: the 1080×1350 KSN Group poster spec with exact text,
  GitHub link and AGPL footer; no invented discount or live claim.
- **Rollback plan**: keep the previous tag, unpublish/repoint links,
  redeploy the previous image digest, forward-only migrations (restore
  from backup if a migration must be undone), announce, and cut a new
  version instead of re-tagging.

## Dry-run validation

*Validate dry run* checks: valid semver, tag equals `v<version>`,
version actually changed, notes present with honest limits, changelog
section prepared, PRs listed, **no secret-shaped text** in notes/prompts,
prompts prepared, rollback present, QA checklist complete, and that the
plan is dry-run only. A plan becomes `ready` only when every check
passes; `validated` means validation ran with checks still open. Any
request carrying `publish`/`tag_now` is refused (400).

## Honest limits

- Preparation only: no GitHub API call, tag, push, workflow or publish
  happens here; counts and PR titles are whatever the administrator
  entered, so verify them against the live repository before publishing.
- Notes are a starting draft — review the honest-limits section per
  release; the secret-shaped check is pattern triage, not proof.
- English/Khmer UI; generated notes/prompts are English (the poster
  prompt asks for a Khmer + English caption).

Migration `0110_release_automation`.
