# GitHub Pages deploy pack

Everything needed to publish the [public docs site](public-docs-site.md)
on GitHub Pages — prepared, validated, and **not deployed**. The workflow
file lives outside `.github/workflows/` on purpose: enabling deployment is
a separate owner gate, so no automation in this repository can publish the
site until the owner copies one file and flips one setting.

## What's in the pack

- `docs-site/pages/pages.yml` — the owner workflow, ready to copy to
  `.github/workflows/pages.yml`. It builds the site, validates the
  artifact, and deploys with the official Pages actions
  (`configure-pages`, `upload-pages-artifact`, `deploy-pages`) using
  least-privilege permissions split by job: the build job that runs
  repository code holds only `contents: read` + `pages: read`, and
  only the deploy job (no repository code) holds `pages: write` +
  `id-token: write`. Checkout does not persist credentials and both
  jobs have timeouts. It runs on pushes to `main` that touch docs, and on
  manual dispatch. One deployment at a time; a publishing deployment is
  never cancelled.
- `docs-site/pages/validate.mjs` — read-only artifact validation:
  required files, relative (sub-path-safe) asset paths, `.nojekyll`,
  `data.json` shape (docs pages, feature catalog, nine workflows, Khmer
  labels, API index, latest release), internal doc routes resolve, and a
  secret-shaped-text scan so a credential can never ship in the public
  artifact. The workflow runs it before upload; run it locally any time
  with `node docs-site/build.mjs` followed by
  `node docs-site/pages/validate.mjs docs-site/dist`.

- `docs-site/pages/prepare.sh` — owner preparation script: build +
  validate + print the next steps. It deliberately does not deploy, push,
  or change GitHub settings.

## Owner checklist (one time)

1. **Copy the workflow.** GitHub web UI → Add file → Create new file →
   path `.github/workflows/pages.yml` → paste the contents of
   `docs-site/pages/pages.yml` → commit to `main`.
2. **Enable Pages.** Settings → Pages → Build and deployment → Source:
   **GitHub Actions**.
3. **First deploy.** Actions → "Deploy docs site to GitHub Pages" →
   Run workflow. When it finishes, the site is live at
   `https://nangmrr752.github.io/virgoai-platform/` and the deployment
   URL is shown on the workflow run and in Settings → Pages.
4. **Verify.** Open the site, switch EN | ខ្មែរ, search, open a feature
   and a guide, and check the release page shows the latest version.

After that, docs changes merged to `main` redeploy automatically; the
build still fails on broken internal links and the validator still runs
before anything is uploaded.

## Custom domain (optional)

1. Settings → Pages → Custom domain → enter the domain (for example
   `docs.example.org`) and save. GitHub creates the `CNAME` in the
   deployment; do not commit a `CNAME` file by hand.
2. At the DNS provider add a `CNAME` record for the subdomain pointing to
   `nangmrr752.github.io`. For an apex domain use GitHub's published
   `A`/`AAAA` records instead.
3. Wait for the DNS check to pass, then enable **Enforce HTTPS**.
4. The site uses relative paths throughout, so it works unchanged under
   the default `github.io` sub-path and under a custom domain root.

## Rollback

- **Bad content, site must come down now:** Settings → Pages → unpublish
  (or set Source to None). The repository and workflow are untouched.
- **Bad deploy, previous version was good:** Actions → the last good
  "Deploy docs site to GitHub Pages" run → Re-run all jobs. It rebuilds
  and republishes that exact commit's site.
- **Stop automatic deploys:** disable the workflow in the Actions tab, or
  delete `.github/workflows/pages.yml`. The pack in `docs-site/pages/`
  stays ready to re-enable later.
- Rollback never rewrites history: fix forward on `main` and let the next
  deploy publish the correction.

## Honest limits

- Nothing here is deployed: until the owner copies the workflow and
  enables Pages, the site exists only as a local build.
- The validator is a shape/secret-pattern check, not a security audit of
  guide content; guides are public repository content by design.
- GitHub Pages is a public static host: no authentication, no server-side
  search, and custom-domain HTTPS depends on GitHub's certificate
  provisioning after DNS verifies.

---

## សង្ខេបជាភាសាខ្មែរ

កញ្ចប់នេះរៀបចំគ្រប់យ៉ាងសម្រាប់ផ្សាយគេហទំព័រឯកសារ Virgo នៅលើ GitHub Pages
ប៉ុន្តែ **មិនទាន់បានផ្សាយទេ**។ ឯកសារ workflow ស្ថិតនៅ
`docs-site/pages/pages.yml` (នៅក្រៅ `.github/workflows/` ដោយចេតនា)។
ម្ចាស់ repository ត្រូវធ្វើតែមួយដង៖

1. ចម្លង `docs-site/pages/pages.yml` ទៅ `.github/workflows/pages.yml`
   តាម GitHub web UI។
2. Settings → Pages → Source: **GitHub Actions**។
3. Actions → "Deploy docs site to GitHub Pages" → Run workflow។

មុនផ្សាយរាល់ដង ប្រព័ន្ធនឹង build និងពិនិត្យ artifact ដោយស្វ័យប្រវត្តិ
(ឯកសារចាំបាច់ ផ្លូវ relative ស្លាកខ្មែរ តំណភ្ជាប់ខាងក្នុង និងការស្កេនរក
secret)។ បើមានបញ្ហា អាចបិទ Pages ក្នុង Settings ឬដំណើរការ workflow
ចាស់ដែលល្អឡើងវិញ ដើម្បីត្រឡប់ទៅកំណែមុន។ ដែនផ្ទាល់ខ្លួន (custom domain)
អាចបន្ថែមបានតាម Settings → Pages ដោយបន្ថែម DNS CNAME ទៅ
`nangmrr752.github.io` រួចបើក Enforce HTTPS។
