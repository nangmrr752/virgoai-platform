# Owner workflow pack

Four GitHub Actions workflows Virgo is missing — prepared, validated,
and **not enabled**. They live in `owner-workflows/`, outside
`.github/workflows/`, on purpose: the GitHub App used for day-to-day
pull requests has no workflows permission, so adding a workflow file is
a repository-owner step in the GitHub web UI. Nothing in this pack
runs, deploys or publishes until the owner copies a file in.

- **`executors.yml`** → copy to `.github/workflows/executors.yml`.
  Runs the pentest, computer, relay and SSH/WinRM executor test suites
  in CI (the coder executor already runs in `ci.yml`). Fixture/stub
  tests only — no live target or credential.
- **`pages.yml`** → copy to `.github/workflows/pages.yml`. Publishes
  the [public docs site](public-docs-site.md) to GitHub Pages.
  Identical to `docs-site/pages/pages.yml`; see the
  [Pages deploy pack](github-pages-deploy.md).
- **`codeql.yml`** → copy to `.github/workflows/codeql.yml`. CodeQL
  `security-extended` analysis for JavaScript/TypeScript on push, pull
  request and a weekly schedule. Deferred at launch; the first run can
  surface a backlog in Security → Code scanning.
- **`release.yml`** → copy to `.github/workflows/release.yml`. Manual
  **draft** release: validates the version and changelog section, runs
  platform tests, builds and validates the docs site, extracts the
  changelog section as notes, and creates a draft release. It never
  tags or publishes by itself — publishing stays a human click on the
  draft.

## Validation checklist

Before copying anything in:

```sh
node owner-workflows/validate.mjs   # or: sh owner-workflows/prepare.sh
```

The validator checks that every prepared file exists, none is already
enabled in `.github/workflows/`, each declares only its least-privilege
permissions (no undeclared `write`), the safety markers are present
(owner-step header, draft-only release, Pages artifact validation),
actions are version-pinned, no secret-shaped text is present, and the
Pages copy has not drifted from `docs-site/pages/pages.yml`.

Then, one workflow at a time (recommended order: executors, Pages,
CodeQL, release):

1. GitHub web UI → **Add file → Create new file** → path
   `.github/workflows/<name>.yml` → paste the prepared file → commit
   to `main`.
2. **Actions** tab → confirm the workflow appears.
3. Where offered, **Run workflow** once by hand and check the first
   run is green before relying on it.
4. Pages only: **Settings → Pages → Build and deployment → Source:
   GitHub Actions** (custom domain and HTTPS steps are in the
   [Pages deploy pack](github-pages-deploy.md)).
5. Release only: run it with the next version after the changelog
   section exists; review the draft, attach screenshots, then click
   **Publish release** yourself.

## Rollback

Every workflow can be switched off without touching code:

- **Disable:** Actions → select the workflow → **… → Disable
  workflow**. It stops triggering immediately; history is kept.
- **Remove:** delete the file from `.github/workflows/` in the web UI
  (or revert the commit that added it). The prepared copy in
  `owner-workflows/` remains for a later retry.
- **Pages:** disabling the workflow stops new deployments; unpublish
  under Settings → Pages if the site itself must come down.
- **Release:** the workflow only creates drafts — delete an unwanted
  draft under Releases; a published release is rolled back by
  unpublishing it and redeploying the previous version, never by
  re-tagging (see [release automation](release-automation.md)).

## Honest limits

- Nothing here is enabled, run or proven on GitHub yet: the YAML is
  parsed and structurally validated locally, and the commands inside
  mirror suites that pass locally, but the first real run happens
  after the owner copy. Treat that first run as the proof.
- The validator is a shape/permission/secret-pattern check, not a
  security audit of the workflows.
- Executor CI remains fixture/stub-proven; it does not contact a live
  customer device, host or site.
- CodeQL covers JavaScript/TypeScript only and its alerts need human
  triage; enabling it does not fix anything by itself.
- The release workflow drafts from the changelog section — if the
  section is wrong, the draft is wrong. Review before publishing.

## សង្ខេបជាភាសាខ្មែរ

កញ្ចប់នេះរៀបចំ GitHub Actions workflow ចំនួនបួនដែល Virgo នៅខ្វះ —
executor tests, GitHub Pages, CodeQL និង draft release — ដាក់នៅ
`owner-workflows/` ខាងក្រៅ `.github/workflows/` ដោយចេតនា ព្រោះ
GitHub App សម្រាប់ pull request គ្មានសិទ្ធិ workflows ទេ។ ម្ចាស់ repo
ត្រូវចម្លងឯកសារនីមួយៗចូលតាម GitHub web UI ដោយខ្លួនឯង ម្តងមួយៗ
ហើយពិនិត្យ run ដំបូងឱ្យបៃតង។ មុនចម្លង សូមដំណើរការ
`node owner-workflows/validate.mjs` ដើម្បីពិនិត្យសិទ្ធិ និងសុវត្ថិភាព។
Release workflow បង្កើតតែ draft ប៉ុណ្ណោះ ការផ្សាយនៅតែជាការចុចរបស់
មនុស្ស។ បើចង់បិទវិញ៖ Actions → workflow → Disable workflow ឬលុប
ឯកសារចេញពី `.github/workflows/`។
