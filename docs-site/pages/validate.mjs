// Validate a built docs-site/dist folder before it is published to
// GitHub Pages (or any static host). Read-only: it never deploys.
// Usage: node docs-site/pages/validate.mjs [dist-dir]
import { readFile, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SECRET_SHAPES = [
  /ghp_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/,
  /AKIA[0-9A-Z]{16}/, /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /xox[baprs]-[A-Za-z0-9-]{10,}/, /sk-[A-Za-z0-9]{20,}/,
];

export async function validateDist(dir) {
  const checks = [];
  const add = (name, ok, detail = "") => checks.push({ name, ok, detail });
  const required = ["index.html", "404.html", "app.js", "styles.css",
    "data.json", "api.json", "openapi.json", ".nojekyll"];
  for (const file of required)
    add(`exists ${file}`, existsSync(path.join(dir, file)));
  if (checks.some((c) => !c.ok)) return { ok: false, checks };

  const index = await readFile(path.join(dir, "index.html"), "utf8");
  add("index loads app.js relatively", /src="app\.js"/.test(index));
  add("index loads styles.css relatively", /href="styles\.css"/.test(index));
  add("no absolute asset paths (sub-path safe)",
    !/(?:src|href)="\/(?!\/)/.test(index));
  add("nojekyll is empty",
    (await readFile(path.join(dir, ".nojekyll"), "utf8")) === "");

  let data = null;
  try {
    data = JSON.parse(await readFile(path.join(dir, "data.json"), "utf8"));
  } catch { /* reported below */ }
  add("data.json parses", Boolean(data));
  if (data) {
    add("docs pages present", (data.docs?.length ?? 0) >= 85,
      `${data.docs?.length ?? 0} docs`);
    add("feature catalog present",
      (data.catalog?.features?.length ?? 0) >= 85,
      `${data.catalog?.features?.length ?? 0} features`);
    add("nine workflows", data.catalog?.workflows?.length === 9);
    add("Khmer labels present",
      (data.catalog?.features ?? []).every((f) => f.km && f.kmDescription));
    add("Khmer guide bodies present (core + more)",
      (data.coverage?.coreTranslated ?? 0) >= 9
        && (data.coverage?.missingCore ?? []).length === 0
        && (data.coverage?.translated ?? 0) >= 24
        && (data.coverage?.missingTranslated ?? []).length === 0
        && (data.docs ?? []).filter((d) => d.km?.title).length >= 24,
      `${data.coverage?.translated ?? 0} translated, ` +
      `${data.coverage?.coreTranslated ?? 0}/${data.coverage?.coreTotal ?? 0} core`);
    add("API index present", (data.api?.length ?? 0) > 0,
      `${data.api?.length ?? 0} endpoints`);
    let apiCatalog = null;
    try {
      apiCatalog = JSON.parse(await readFile(path.join(dir, "api.json"), "utf8"));
    } catch { /* reported below */ }
    add("API route catalog present (lazy api.json)",
      (apiCatalog?.routes?.length ?? 0) >= 300
        && (data.apiReference?.count ?? 0) >= 300,
      `${apiCatalog?.routes?.length ?? 0} routes`);
    add("index stays slim (no page bodies or routes inline)",
      (data.docs ?? []).every((d) => !d.html && !d.km?.html)
        && !data.apiReference?.routes);
    let openapi = null;
    try {
      openapi = JSON.parse(await readFile(path.join(dir, "openapi.json"), "utf8"));
    } catch { /* reported below */ }
    add("openapi.json is OpenAPI 3.1 with paths",
      openapi?.openapi === "3.1.0"
        && Object.keys(openapi.paths ?? {}).length >= 200,
      `${Object.keys(openapi?.paths ?? {}).length} paths`);
    add("latest release recorded", /^\d+\.\d+\.\d+/.test(data.latestRelease ?? ""),
      data.latestRelease ?? "");
    const slugs = new Set((data.docs ?? []).map((d) => d.slug));
    let bodiesOk = true, routesOk = true;
    for (const d of data.docs ?? []) {
      try {
        const body = JSON.parse(await readFile(
          path.join(dir, "pages", `${d.slug}.json`), "utf8"));
        if (!body.html?.includes("<h")) bodiesOk = false;
        if (d.km && !body.kmHtml?.includes("<h")) bodiesOk = false;
        if ([...(body.html + (body.kmHtml || ""))
          .matchAll(/href="#\/doc\/([a-z0-9-]+)/g)]
          .some((m) => !slugs.has(m[1]))) routesOk = false;
      } catch { bodiesOk = false; }
    }
    add("lazy page bodies present for every doc", bodiesOk,
      `${data.docs?.length ?? 0} pages`);
    add("internal doc routes resolve", routesOk);
  }

  // Every local file referenced by the client must exist in dist.
  const app = await readFile(path.join(dir, "app.js"), "utf8");
  add("client fetches data.json relatively", app.includes("data.json")
    && !app.includes('"/data.json"'));

  // Secret-shaped text must never ship in a public artifact.
  const names = await readdir(dir);
  const pageNames = await readdir(path.join(dir, "pages")).catch(() => []);
  for (const name of pageNames) names.push(path.join("pages", name));
  let secretHit = "";
  let totalBytes = 0;
  for (const name of names) {
    const full = path.join(dir, name);
    const info = await stat(full);
    if (!info.isFile()) continue;
    totalBytes += info.size;
    if (/\.(html|js|css|json)$/.test(name)) {
      const text = await readFile(full, "utf8");
      const hit = SECRET_SHAPES.find((re) => re.test(text));
      if (hit) secretHit = name;
    }
  }
  add("no secret-shaped text in artifact", !secretHit, secretHit);
  add("artifact under 100 MB", totalBytes < 100 * 1024 * 1024,
    `${(totalBytes / 1024).toFixed(0)} KB top-level`);

  return { ok: checks.every((c) => c.ok), checks };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] || "docs-site/dist";
  const { ok, checks } = await validateDist(dir);
  for (const c of checks)
    console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name}${c.detail ? ` (${c.detail})` : ""}`);
  console.log(ok ? `Pages artifact OK: ${dir}` : `Pages artifact INVALID: ${dir}`);
  process.exit(ok ? 0 : 1);
}
