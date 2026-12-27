#!/bin/sh
# Owner deploy-preparation script: build + validate the docs site locally.
# It deliberately does NOT deploy, push, or touch GitHub settings.
# Publishing happens only after the owner copies pages.yml into
# .github/workflows/ and enables Pages (docs/github-pages-deploy.md).
set -eu
cd "$(dirname "$0")/../.."

echo "== Build docs site =="
node docs-site/build.mjs

echo "== Validate Pages artifact =="
node docs-site/pages/validate.mjs docs-site/dist

echo
echo "Ready. Nothing was deployed."
echo "Owner next steps (one time):"
echo "  1. Copy docs-site/pages/pages.yml to .github/workflows/pages.yml"
echo "     (GitHub web UI: Add file -> Create new file)."
echo "  2. Settings -> Pages -> Source: GitHub Actions."
echo "  3. Actions -> 'Deploy docs site to GitHub Pages' -> Run workflow."
echo "Preview locally: python3 -m http.server 4173 --directory docs-site/dist"
