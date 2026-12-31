# Owner workflow pack

Five GitHub Actions workflows Virgo is missing — prepared, validated,
and **not enabled**. They live in `owner-workflows/`, outside
`.github/workflows/`, on purpose: the GitHub App used for day-to-day
pull requests has no workflows permission, so adding a workflow file is
a repository-owner step in the GitHub web UI. Nothing in this pack
runs, deploys or publishes until the owner copies a file in.

- **`executors.yml`** → copy to `.github/workflows/executors.yml`.
  Runs the pentest, computer, relay and SSH/WinRM executor test suites
  in CI (the coder executor already runs in `ci.yml`), plus a
  dependency-audit job: active `ci.yml` audits only platform
  production dependencies, so this job audits the platform tree
  including devDependencies and the `cloudflare/` tree from their
  committed lockfiles (`npm audit --package-lock-only
  --audit-level=high`, no install scripts run). Fixture/stub tests
  only — no live target or credential.
- **`pages.yml`** → copy to `.github/workflows/pages.yml`. Publishes
  the [public docs site](public-docs-site.md) to GitHub Pages.
  Identical to `docs-site/pages/pages.yml`; see the
  [Pages deploy pack](github-pages-deploy.md).
- **`codeql.yml`** → copy to `.github/workflows/codeql.yml`. CodeQL
  `security-extended` analysis for JavaScript/TypeScript on push, pull
  request and a weekly schedule. Deferred at launch; the first run can
  surface a backlog in Security → Code scanning.
- **`release.yml`** → copy to `.github/workflows/release.yml`. Manual
  **draft** release, split into two jobs: `validate` (read-only token)
  checks the version and changelog section, runs platform tests and
  builds/validates the docs site; `draft` (the only job with
  `contents: write`, executing no repository code) re-checks the tag
  and changelog, extracts the changelog section as notes, and creates
  a draft release. It never tags or publishes by itself — publishing
  stays a human click on the draft.
- **`backup-tools.yml`** → copy to `.github/workflows/backup-tools.yml`.
  Builds `platform/Dockerfile.backup-tools` (never built by active CI)
  and runs `scripts/backup-tools-proof.sh`: tool/user assertions, then
  a synthetic restore drill against a disposable PostgreSQL 17 server
  — the shipped database version — using the tools image's PostgreSQL
  19 clients: seed a migrated database, `pg_dump` with the Helm
  backup flags, age encrypt/decrypt roundtrip, `pg_restore` into a
  `drill_*` database, `drill-check.mjs`. S3 transport is not
  exercised and no bucket or credential is contacted; the first run
  after the owner copy is the proof the image and drill path work.

## Validation checklist

Before copying anything in:

```sh
node owner-workflows/validate.mjs   # or: sh owner-workflows/prepare.sh
```

The validator checks that every prepared file exists, none is already
enabled in `.github/workflows/`, each declares only its least-privilege
permissions (no undeclared `write`, and no write permission granted
workflow-wide — write scopes sit on the single job that needs them),
every checkout sets `persist-credentials: false`, every job has a
`timeout-minutes`, the safety markers are present (owner-step header,
draft-only release, Pages artifact validation), actions are
version-pinned, no secret-shaped text is present, and the Pages copy
has not drifted from `docs-site/pages/pages.yml`.

## Hardening notes and remaining owner steps

From the 2026-12-28 security scan (Low): jobs that run repository code
no longer hold write tokens (Pages build vs deploy, release validate
vs draft), checkout never persists the token into git config, and
every job is time-bounded. Two items are deliberately **not** done in
the prepared files:

- **Action SHA pinning.** Actions are pinned to major-version tags
  (`actions/checkout@v4`, …), which Dependabot's weekly
  `github-actions` updates keep current. Pinning to a full 40-character
  commit SHA is stronger, but a SHA must be verified against each
  action's repository before use — never invent or copy one from an
  untrusted source. The validator already accepts `@<40-hex-sha>`, so
  the owner can SHA-pin each action (GitHub UI: open the action repo,
  copy the commit SHA for the release tag, keep the tag in a trailing
  comment) without touching the validator.
- **Active workflows in `.github/workflows/`.** The connector cannot
  push workflow files, so `ci.yml` / `deploy-cloudflare.yml` hardening
  is an owner edit in the web UI: add `persist-credentials: false` to
  every `actions/checkout` step, add a `timeout-minutes` to every job,
  and pin the browser-smoke Playwright install — replace
  `python -m pip install --upgrade pip playwright` with
  `python -m pip install playwright==1.56.1` (the version already
  referenced by `coder-executor/preview/Dockerfile`'s
  `mcr.microsoft.com/playwright:v1.56.1-noble` image; verify the first
  run, and bump both places together). The dependency-audit gap in
  `ci.yml` (production-only) is covered by the `executors.yml` audit
  job above once copied in; the owner may also add a Helm render with
  `--set networkPolicy.enabled=true` and a sample `imageDigest` to the
  `helm` job so those opt-in templates stay render-tested.

Then, one workflow at a time (recommended order: executors, backup-tools, Pages,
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
- The audit job fails on any high/critical advisory in the platform
  dev or cloudflare trees; if one already exists, the first run is red
  until the dependency is updated — that is the gate working, not a
  broken workflow. CodeQL's job keeps `security-events: write` because
  the analyze step uploads results from the same job; JavaScript
  analysis parses rather than executes repository code.
- Executor CI remains fixture/stub-proven; it does not contact a live
  customer device, host or site.
- The backup-tools proof uses synthetic data on a disposable
  PostgreSQL 17 server and does not exercise S3 transport
  (`offsite.sh`, bucket listing/download in `restore-drill.sh`) or a
  production-sized archive; run the real drill against your bucket.
- CodeQL covers JavaScript/TypeScript only and its alerts need human
  triage; enabling it does not fix anything by itself.
- The release workflow drafts from the changelog section — if the
  section is wrong, the draft is wrong. Review before publishing.

## សង្ខេបជាភាសាខ្មែរ

កញ្ចប់នេះរៀបចំ GitHub Actions workflow ចំនួនប្រាំដែល Virgo នៅខ្វះ —
executor tests, backup-tools proof, GitHub Pages, CodeQL និង draft release — ដាក់នៅ
`owner-workflows/` ខាងក្រៅ `.github/workflows/` ដោយចេតនា ព្រោះ
GitHub App សម្រាប់ pull request គ្មានសិទ្ធិ workflows ទេ។ ម្ចាស់ repo
ត្រូវចម្លងឯកសារនីមួយៗចូលតាម GitHub web UI ដោយខ្លួនឯង ម្តងមួយៗ
ហើយពិនិត្យ run ដំបូងឱ្យបៃតង។ មុនចម្លង សូមដំណើរការ
`node owner-workflows/validate.mjs` ដើម្បីពិនិត្យសិទ្ធិ និងសុវត្ថិភាព។
Release workflow បង្កើតតែ draft ប៉ុណ្ណោះ ការផ្សាយនៅតែជាការចុចរបស់
មនុស្ស។ បើចង់បិទវិញ៖ Actions → workflow → Disable workflow ឬលុប
ឯកសារចេញពី `.github/workflows/`។
