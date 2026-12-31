# កញ្ចប់ workflow ម្ចាស់

GitHub Actions workflow ចំនួនប្រាំដែល Virgo ខ្វះ — បានរៀបចំ បានផ្ទៀងផ្ទាត់ និង **មិនទាន់បើក**។ វាស្ថិតក្នុង `owner-workflows/` ខាងក្រៅ `.github/workflows/` ដោយចេតនា៖ GitHub App ដែលប្រើសម្រាប់ pull request ប្រចាំថ្ងៃគ្មានសិទ្ធិ workflows ដូច្នេះការបន្ថែមឯកសារ workflow គឺជាជំហានម្ចាស់ repository ក្នុង GitHub web UI។ គ្មានអ្វីក្នុងកញ្ចប់នេះដំណើរការ ដាក់ឱ្យដំណើរការ ឬផ្សាយទេ រហូតដល់ម្ចាស់ចម្លងឯកសារចូល។

- **`executors.yml`** → ចម្លងទៅ `.github/workflows/executors.yml`។ ដំណើរការឈុត test executor pentest, computer, relay និង SSH/WinRM ក្នុង CI (coder executor រួចហើយដំណើរការក្នុង `ci.yml`)។ Test fixture/stub តែប៉ុណ្ណោះ — គ្មានគោលដៅបន្តផ្ទាល់ ឬព័ត៌មានសម្ងាត់ទេ។
- **`pages.yml`** → ចម្លងទៅ `.github/workflows/pages.yml`។ ផ្សាយ [គេហទំព័រឯកសារសាធារណៈ](../public-docs-site.md) ទៅ GitHub Pages។ ដូចគ្នានឹង `docs-site/pages/pages.yml`; សូមមើល [កញ្ចប់ដាក់ឱ្យដំណើរការ Pages](../github-pages-deploy.md)។
- **`codeql.yml`** → ចម្លងទៅ `.github/workflows/codeql.yml`។ ការវិភាគ CodeQL `security-extended` សម្រាប់ JavaScript/TypeScript លើ push, pull request និងកាលវិភាគប្រចាំសប្តាហ៍។ ពន្យារពេលនៅពេលចាប់ផ្តើម; run ដំបូងអាចបង្ហាញការងារដែលនៅសល់ក្នុង Security → Code scanning។
- **`backup-tools.yml`** → ចម្លងទៅ `.github/workflows/backup-tools.yml`។ Build `platform/Dockerfile.backup-tools` ហើយដំណើរការ `scripts/backup-tools-proof.sh`៖ restore drill សំយោគលើ PostgreSQL 17 server បណ្តោះអាសន្ន ដោយប្រើ PostgreSQL 19 clients ក្នុង tools image — seed, `pg_dump`, age encrypt/decrypt, `pg_restore` ចូល `drill_*` database និង `drill-check.mjs`។ មិនសាកល្បង S3 transport ទេ ហើយ run ដំបូងបន្ទាប់ពីម្ចាស់ចម្លងចូលគឺជាភស្តុតាង។
- **`release.yml`** → ចម្លងទៅ `.github/workflows/release.yml`។ ការចេញផ្សាយ **draft** ដោយដៃ៖ ផ្ទៀងផ្ទាត់កំណែ និងផ្នែក changelog ដំណើរការ platform tests build និងផ្ទៀងផ្ទាត់គេហទំព័រឯកសារ ទាញយកផ្នែក changelog ជាកំណត់ចំណាំ និងបង្កើត draft release។ វាមិនដែលដាក់ tag ឬផ្សាយដោយខ្លួនឯងទេ — ការផ្សាយនៅតែជាការចុចរបស់មនុស្សលើ draft។

## បញ្ជីផ្ទៀងផ្ទាត់

មុនចម្លងអ្វីចូល៖

```sh
node owner-workflows/validate.mjs   # or: sh owner-workflows/prepare.sh
```

Validator ពិនិត្យថាគ្រប់ឯកសារដែលបានរៀបចំមាន គ្មានមួយណាត្រូវបានបើករួចក្នុង `.github/workflows/` នីមួយៗប្រកាសតែសិទ្ធិតិចបំផុតរបស់វា (គ្មាន `write` ដែលមិនប្រកាស) សញ្ញាសុវត្ថិភាពមាន (បឋមកថាជំហានម្ចាស់, draft តែប៉ុណ្ណោះសម្រាប់ release, ការផ្ទៀងផ្ទាត់ artifact Pages) actions ត្រូវបានកំណត់កំណែ គ្មានអត្ថបទរាង secret និងច្បាប់ចម្លង Pages មិនបានខុសពី `docs-site/pages/pages.yml`។

បន្ទាប់មក ម្តងមួយ workflow (លំដាប់ណែនាំ៖ executors, backup-tools, Pages, CodeQL, release)៖

1. GitHub web UI → **Add file → Create new file** → ផ្លូវ `.github/workflows/<name>.yml` → បិទភ្ជាប់ឯកសារដែលបានរៀបចំ → commit ទៅ `main`។
2. ផ្ទាំង **Actions** → បញ្ជាក់ workflow លេចឡើង។
3. នៅកន្លែងដែលផ្តល់ **Run workflow** ម្តងដោយដៃ ហើយពិនិត្យ run ដំបូងបៃតងមុនពឹងលើវា។
4. Pages តែប៉ុណ្ណោះ៖ **Settings → Pages → Build and deployment → Source: GitHub Actions** (ជំហានដែនផ្ទាល់ខ្លួន និង HTTPS នៅក្នុង [កញ្ចប់ដាក់ឱ្យដំណើរការ Pages](../github-pages-deploy.md))។
5. Release តែប៉ុណ្ណោះ៖ ដំណើរការវាជាមួយកំណែបន្ទាប់បន្ទាប់ពីផ្នែក changelog មាន; ពិនិត្យ draft ភ្ជាប់រូបថតអេក្រង់ បន្ទាប់មកចុច **Publish release** ដោយខ្លួនឯង។

## ត្រឡប់ក្រោយ

គ្រប់ workflow អាចបិទដោយមិនប៉ះកូដ៖

- **បិទ៖** Actions → ជ្រើសរើស workflow → **… → Disable workflow**។ វាបញ្ឈប់ការបង្កភ្លាមៗ; ប្រវត្តិត្រូវបានរក្សាទុក។
- **លុប៖** លុបឯកសារចេញពី `.github/workflows/` ក្នុង web UI (ឬត្រឡប់ commit ដែលបានបន្ថែមវា)។ ច្បាប់ចម្លងដែលបានរៀបចំក្នុង `owner-workflows/` នៅសម្រាប់ការសាកល្បងក្រោយ។
- **Pages៖** ការបិទ workflow បញ្ឈប់ការដាក់ឱ្យដំណើរការថ្មី; លុបការផ្សាយក្រោម Settings → Pages ប្រសិនបើគេហទំព័រខ្លួនឯងត្រូវចុះ។
- **Release៖** workflow បង្កើតតែ draft ប៉ុណ្ណោះ — លុប draft ដែលមិនចង់បានក្រោម Releases; release ដែលបានផ្សាយត្រូវបានត្រឡប់ក្រោយដោយលុបការផ្សាយ និងដាក់កំណែមុនឡើងវិញ មិនដែលដាក់ tag ម្តងទៀតទេ (សូមមើល [ស្វ័យប្រវត្តិកម្មការចេញផ្សាយ](../release-automation.md))។

## ដែនកំណត់ស្មោះត្រង់

- គ្មានអ្វីនៅទីនេះត្រូវបានបើក ដំណើរការ ឬបញ្ជាក់នៅលើ GitHub នៅឡើយ៖ YAML ត្រូវបានវិភាគ និងផ្ទៀងផ្ទាត់រចនាសម្ព័ន្ធក្នុងស្រុក ហើយពាក្យបញ្ជាខាងក្នុងឆ្លុះបញ្ចាំងឈុតដែលឆ្លងកាត់ក្នុងស្រុក ប៉ុន្តែ run ពិតដំបូងកើតឡើងបន្ទាប់ពីការចម្លងរបស់ម្ចាស់។ ចាត់ទុក run ដំបូងនោះជាភស្តុតាង។
- Validator គឺជាការត្រួតពិនិត្យរាង/សិទ្ធិ/លំនាំ secret មិនមែនជាសវនកម្មសុវត្ថិភាព workflows ទេ។
- Executor CI នៅតែបញ្ជាក់ដោយ fixture/stub; វាមិនទាក់ទងឧបករណ៍ ម៉ាស៊ីន ឬគេហទំព័រអតិថិជនបន្តផ្ទាល់ទេ។
- CodeQL គ្របដណ្តប់ JavaScript/TypeScript តែប៉ុណ្ណោះ ហើយការជូនដំណឹងរបស់វាត្រូវការការចាត់ថ្នាក់មនុស្ស; ការបើកវាមិនកែអ្វីដោយខ្លួនឯងទេ។
- Release workflow ព្រាងពីផ្នែក changelog — ប្រសិនបើផ្នែកខុស draft ខុស។ ពិនិត្យមុនផ្សាយ។

## ការពង្រឹងសុវត្ថិភាព

Job ដែលដំណើរការកូដក្នុង repo លែងកាន់ token ដែលសរសេរបានទៀតហើយ (Pages build ទល់នឹង deploy, release validate ទល់នឹង draft) checkout មិនរក្សាទុក credential ទេ ហើយគ្រប់ job មាន timeout។ `executors.yml` ក៏មាន job សវនកម្ម dependency ផងដែរ (platform រួមទាំង dev និង cloudflare ពី lockfile)។ ការដាក់ pin action ទៅ SHA ពេញ និងការកែ `ci.yml` (persist-credentials, timeout, pin Playwright) នៅតែជាជំហានម្ចាស់ក្នុង GitHub web UI — សូមមើលឯកសារអង់គ្លេសសម្រាប់ព័ត៌មានលម្អិត។
