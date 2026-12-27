# Virgo public docs site

Static documentation site generated from `../docs/` and the platform
feature registry. See [`../docs/public-docs-site.md`](../docs/public-docs-site.md)
for what it contains and how to publish it.

```sh
node docs-site/build.mjs          # -> docs-site/dist (gitignored)
python3 -m http.server 4173 --directory docs-site/dist
```

- `build.mjs` — generator: Markdown subset renderer, internal link check
  (build fails on broken doc links), feature catalog, API index.
- `index.html`, `app.js`, `styles.css` — the static client (EN/KM, search,
  dark/light, mobile nav). Copied into `dist/` by the build.
- Publishing is an owner step; no workflow deploys this automatically.
