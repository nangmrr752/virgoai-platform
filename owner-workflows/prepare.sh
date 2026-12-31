#!/bin/sh
# Owner preparation for the workflow pack: validate, then print the
# exact web-UI steps. This script never copies files into
# .github/workflows, never pushes and never enables anything — those
# are owner clicks in the GitHub web UI. See docs/owner-workflow-pack.md.
set -eu
cd "$(dirname "$0")/.."

node owner-workflows/validate.mjs

cat <<'EOF'

Next steps (owner, GitHub web UI, one workflow at a time):
  1. executors.yml  -> Add file > Create new file >
     .github/workflows/executors.yml, paste owner-workflows/executors.yml
  2. pages.yml      -> .github/workflows/pages.yml, then
     Settings > Pages > Source: GitHub Actions
  3. codeql.yml     -> .github/workflows/codeql.yml
  4. release.yml    -> .github/workflows/release.yml
     (creates draft releases only; publishing stays a human click)
  5. backup-tools.yml -> .github/workflows/backup-tools.yml
     (builds the backup-tools image and proves the restore drill
     against a disposable PostgreSQL 17 server, synthetic data only)

After each copy: Actions tab > confirm the workflow appears > run it
once with "Run workflow" where offered > check the first run is green.
Rollback for any of them: Actions > workflow > "..." > Disable
workflow, or delete the file from .github/workflows/ in the web UI.
EOF
