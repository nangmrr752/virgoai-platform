# Virgo public docs site

Static documentation site generated from `../docs/` and the platform
feature registry. See [`../docs/public-docs-site.md`](../docs/public-docs-site.md)
for what it contains and how to publish it.

```sh
node docs-site/build.mjs          # -> docs-site/dist (gitignored)
python3 -m http.server 4173 --directory docs-site/dist
```

- `build.mjs` — generator: Markdown subset renderer, internal link check
  (build fails on broken doc links), feature catalog, API explorer data
  and `openapi.json`.
- `api-reference.mjs` — static route extractor + OpenAPI generator;
  `node docs-site/api-reference.mjs --write-snapshot` refreshes the
  committed `docs/api-routes.json` drift snapshot.
- `index.html`, `app.js`, `styles.css` — the static client (EN/KM, search,
  dark/light, mobile nav). Copied into `dist/` by the build.
- `pages/` — GitHub Pages deploy pack: owner workflow prepared outside
  `.github/workflows/` (`pages.yml`), artifact validator (`validate.mjs`)
  and preparation script (`prepare.sh`). See
  [`../docs/github-pages-deploy.md`](../docs/github-pages-deploy.md).
- Publishing is an owner step; no workflow deploys this automatically.
