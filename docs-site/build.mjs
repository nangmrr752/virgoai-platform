// Public docs site generator: renders docs/ (+ README/SECURITY/CHANGELOG/
// ROADMAP/CONTRIBUTING/platform guide) into a plain static site in
// docs-site/dist — no server, relative paths, .nojekyll, ready to publish
// as a GitHub Pages artifact. No workflow is added here; publishing stays
// an owner step (see docs/public-docs-site.md).
import { cp, lstat, mkdir, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FEATURES, WORKFLOWS, featureHash } from "../platform/src/navigation.js";
import {
  FEATURE_DESCRIPTIONS, FEATURE_LABELS_KM, workflowDescription, workflowLabel,
} from "../platform/src/i18n.js";
import { curlExample, extractRoutes, openApiDocument }
  from "./api-reference.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GITHUB = "https://github.com/nangmrr752/virgoai-platform";

export const esc = (s) => String(s ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");
export const slugify = (s) => String(s).toLowerCase()
  .replace(/&/g, "and").replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
  .replace(/^-|-$/g, "");

// Core guides with a full Khmer body in docs/km/<slug>.md. Every other
// guide falls back to its English body in Khmer mode, labelled as such.
export const CORE_KM_SLUGS = ["install", "security-policy", "api-reference",
  "onboarding-wizard", "demo-data-studio", "release-automation",
  "github-pages-deploy", "owner-workflow-pack", "accessibility"];
// Next highest-value guides translated after the core nine (24 total).
export const MORE_KM_SLUGS = ["connector-hub", "vendor-validation",
  "enterprise-sso", "backup-restore-dr", "performance", "load-test-harness",
  "khmer-localization", "public-docs-site", "ai-defense", "mcp-gateway",
  "lan-relay-agent", "ssh-winrm-executor", "computer-agent",
  "plugin-sdk-marketplace", "alertmanager", "live-proof-center",
  "upgrade-assistant"];
export const TRANSLATED_KM_SLUGS = [...CORE_KM_SLUGS, ...MORE_KM_SLUGS];

// Category by doc slug; anything unlisted lands in Guides.
const CATEGORIES = [
  ["Start", "ចាប់ផ្តើម", ["install", "platform-guide", "onboarding-wizard",
    "demo-data-studio", "navigation", "khmer-localization", "public-docs-site",
    "github-pages-deploy", "owner-workflow-pack"]],
  ["Connect", "ភ្ជាប់", ["connector-hub", "connector-network",
    "connector-server-security", "connector-devops-apps", "lan-relay-agent",
    "vendor-validation", "live-proof-center", "plugin-sdk-marketplace", "kubernetes",
    "marketplace", "live-validation", "cloudflare-containers"]],
  ["Observe", "សង្កេត", ["alertmanager", "slo", "uptime", "browser-journeys",
    "alert-noise", "log-anomaly", "capacity", "db-health", "daily-brief",
    "notifications", "status-page", "search"]],
  ["Respond", "ឆ្លើយតប", ["incident-commander", "incident-recovery",
    "root-cause", "remediation", "oncall", "postmortem", "service-desk",
    "slack-jira", "mobile-approval-pwa"]],
  ["Deliver", "បញ្ជូន", ["change-intelligence", "gitops-tracker",
    "feature-flags", "dr-drills", "chaos", "backup-restore-dr"]],
  ["Govern", "គ្រប់គ្រង", ["sbom-risk", "cloud-assets", "cloud-cost",
    "threat-intel", "secrets-rotation", "compliance", "vendor-risk",
    "cert-watch", "retention-legal-hold", "msp-console",
    "governance-reporting", "data-protection"]],
  ["Security", "សុវត្ថិភាព", ["security-policy", "pentest", "pentest-mission-control", "pentest-ai-planner", "pentest-evidence-retest", "pentest-client-report", "ai-defense",
    "ai-honeypot", "ai-red-team", "ai-response", "ai-output-guard",
    "agent-identity", "mcp-gateway", "api-shield", "computer-agent",
    "executor-provenance", "ssh-winrm-executor", "enterprise-sso",
    "security-audit"]],
  ["AI Workspace", "កន្លែងការងារ AI", ["ai-operations", "knowledge",
    "agent-templates", "studio-reviews", "model-routing"]],
  ["Admin & scale", "អ្នកគ្រប់គ្រង និងការពង្រីក", ["airgap-bundle",
    "ha-scale-workers", "ui-placement-audit", "accessibility", "performance",
    "load-test-harness", "upgrade-assistant"]],
  ["API & release", "API និងការចេញផ្សាយ", ["api", "api-reference", "release",
    "changelog", "roadmap", "contributing"]],
];
export const categoryFor = (slug) =>
  CATEGORIES.find(([, , slugs]) => slugs.includes(slug))?.[0] || "Guides";

// Resolve a markdown link target from a source file to a site route,
// a copied asset, a GitHub URL, or null when it cannot be resolved.
export function resolveLink(target, sourceRel, docSlugs) {
  if (/^(https?:|mailto:|#)/.test(target)) return target;
  const [file, anchor] = target.split("#");
  const clean = decodeURIComponent(file);
  const rel = path.posix.normalize(
    path.posix.join(path.posix.dirname(sourceRel), clean));
  const slug = docSlugs.get(rel);
  if (slug) return `#/doc/${slug}${anchor ? `?a=${anchor}` : ""}`;
  if (/\.(png|jpe?g|svg|webp|gif)$/i.test(rel))
    return `assets/${path.posix.basename(rel)}`;
  if (existsSync(path.join(ROOT, rel)))
    return `${GITHUB}/blob/main/${rel}${anchor ? `#${anchor}` : ""}`;
  return null;
}

function inline(text, sourceRel, docSlugs, broken) {
  const codes = [];
  let s = String(text).replace(/`([^`]+)`/g, (_, c) => {
    codes.push(`<code>${esc(c)}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  s = esc(s);
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => {
    const href = resolveLink(src.replace(/&amp;/g, "&"), sourceRel, docSlugs);
    if (!href) { broken.push(`${sourceRel} -> ${src}`); return esc(alt); }
    return `<img src="${esc(href)}" alt="${alt}" loading="lazy">`;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
    const resolved = resolveLink(href.replace(/&amp;/g, "&"), sourceRel, docSlugs);
    if (!resolved) { broken.push(`${sourceRel} -> ${href}`); return label; }
    const ext = /^https?:/.test(resolved) ? ' target="_blank" rel="noopener"' : "";
    return `<a href="${esc(resolved)}"${ext}>${label}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[Number(i)]);
}

// Small, safe Markdown subset renderer: headings, paragraphs, lists,
// tables, code fences, blockquotes, rules, inline code/links/images.
// Raw HTML in sources is escaped, never passed through.
export function renderMarkdown(md, sourceRel, docSlugs, broken = []) {
  const lines = String(md).replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let i = 0, list = null, para = [];
  const flushPara = () => {
    if (para.length) out.push(`<p>${inline(para.join(" "), sourceRel, docSlugs, broken)}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^```(\w*)/);
    if (fence) {
      flushPara(); flushList();
      const body = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(body.join("\n"))}</code></pre>`);
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)/);
    if (heading) {
      flushPara(); flushList();
      const level = heading[1].length;
      const text = heading[2].replace(/\s+#*$/, "");
      out.push(`<h${level} id="${slugify(text)}">${inline(text, sourceRel, docSlugs, broken)}</h${level}>`);
      i++; continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || "")) {
      flushPara(); flushList();
      const cells = (row) => row.trim().replace(/^\||\|$/g, "").split("|")
        .map((c) => inline(c.trim(), sourceRel, docSlugs, broken));
      out.push("<div class=\"table-wrap\"><table><thead><tr>",
        cells(line).map((c) => `<th>${c}</th>`).join(""), "</tr></thead><tbody>");
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        out.push("<tr>", cells(lines[i]).map((c) => `<td>${c}</td>`).join(""), "</tr>");
        i++;
      }
      out.push("</tbody></table></div>");
      continue;
    }
    const item = line.match(/^(\s*)([-*]|\d+\.)\s+(.*)/);
    if (item) {
      flushPara();
      const kind = /\d/.test(item[2]) ? "ol" : "ul";
      if (list !== kind) { flushList(); out.push(`<${kind}>`); list = kind; }
      const task = item[3].match(/^\[([ xX])\]\s+(.*)/);
      out.push(task
        ? `<li class="task"><input type="checkbox" disabled${task[1] !== " " ? " checked" : ""}> ${inline(task[2], sourceRel, docSlugs, broken)}</li>`
        : `<li>${inline(item[3], sourceRel, docSlugs, broken)}</li>`);
      i++; continue;
    }
    if (/^\s*>\s?/.test(line)) {
      flushPara(); flushList();
      const body = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i]))
        body.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push(`<blockquote>${renderMarkdown(body.join("\n"), sourceRel, docSlugs, broken)}</blockquote>`);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flushPara(); flushList(); out.push("<hr>"); i++; continue;
    }
    if (!line.trim()) { flushPara(); flushList(); i++; continue; }
    para.push(line.trim());
    i++;
  }
  flushPara(); flushList();
  return out.join("\n");
}

const plainText = (md) => String(md)
  .replace(/```[\s\S]*?```/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
  .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[#>*|`_-]/g, " ")
  .replace(/\s+/g, " ").trim();

async function readRepoFile(rel) {
  const full = path.join(ROOT, rel);
  if ((await lstat(full)).isSymbolicLink())
    throw new Error(`Refusing symlinked docs source: ${rel}`);
  const real = await realpath(full);
  if (real !== ROOT && !real.startsWith(ROOT + path.sep))
    throw new Error(`Docs source escapes repository: ${rel}`);
  return readFile(full, "utf8");
}
export async function collectDocs() {
  const sources = [
    ["README.md", "install"], ["platform/README.md", "platform-guide"],
    ["SECURITY.md", "security-policy"], ["CHANGELOG.md", "changelog"],
    ["ROADMAP.md", "roadmap"], ["CONTRIBUTING.md", "contributing"],
  ];
  for (const dir of ["docs", "docs/design"]) {
    for (const name of (await readdir(path.join(ROOT, dir))).sort())
      if (name.endsWith(".md"))
        sources.push([`${dir}/${name}`, slugify(name.replace(/\.md$/, ""))]);
  }
  const docSlugs = new Map(sources.map(([rel, slug]) => [rel, slug]));
  const broken = [];
  const docs = [];
  for (const [rel, slug] of sources) {
    const md = await readRepoFile(rel);
    const title = md.match(/^#\s+(.+)/m)?.[1]?.replace(/[*`]/g, "").trim()
      || slug.replace(/-/g, " ");
    const doc = {
      slug, title, source: rel, category: categoryFor(slug),
      html: renderMarkdown(md, rel, docSlugs, broken),
      text: plainText(md).slice(0, 4000),
      core: CORE_KM_SLUGS.includes(slug),
      km: null,
    };
    // Optional Khmer body: docs/km/<slug>.md, same slug, links resolved
    // relative to that folder. A missing file is an honest English
    // fallback, never a broken page.
    const kmRel = `docs/km/${slug}.md`;
    if (existsSync(path.join(ROOT, kmRel))) {
      const kmMd = await readRepoFile(kmRel);
      doc.km = {
        title: kmMd.match(/^#\s+(.+)/m)?.[1]?.replace(/[*`]/g, "").trim()
          || title,
        source: kmRel,
        html: renderMarkdown(kmMd, kmRel, docSlugs, broken),
        text: plainText(kmMd).slice(0, 4000),
      };
    }
    docs.push(doc);
  }
  const core = docs.filter((d) => d.core);
  const coverage = {
    total: docs.length,
    translated: docs.filter((d) => d.km).length,
    coreTotal: core.length,
    coreTranslated: core.filter((d) => d.km).length,
    coreSlugs: CORE_KM_SLUGS,
    translatedSlugs: TRANSLATED_KM_SLUGS,
    missingTranslated: TRANSLATED_KM_SLUGS.filter(
      (slug) => !docs.find((d) => d.slug === slug)?.km),
    missingCore: core.filter((d) => !d.km).map((d) => d.slug),
  };
  return { docs, broken, coverage };
}

// Documented Virgo endpoints mentioned in the guides, with their source
// page. The complete route catalog comes from api-reference.mjs; this
// index links the subset the guides discuss to their contract page.
const API_PREFIXES = ["/api/webhooks/", "/api/prompt-firewall/", "/api/output-guard/",
  "/api/mcp-gateway/", "/api/agent-identity/", "/api/shield/", "/api/flags/",
  "/api/account/", "/api/relay/", "/api/state", "/api/studio-hook"];
export function apiIndex(docs) {
  const found = new Map();
  for (const doc of docs)
    for (const m of doc.html.matchAll(/\/api\/[a-z0-9/_-]+/gi)) {
      const endpoint = m[0].replace(/\/$/, "");
      if (API_PREFIXES.some((p) => endpoint.startsWith(p)) && !found.has(endpoint))
        found.set(endpoint, doc.slug);
    }
  return [...found.entries()].sort().map(([endpoint, slug]) => ({ endpoint, slug }));
}

export function featureCatalog() {
  return {
    workflows: WORKFLOWS.map(([name, description]) => ({
      name, description,
      km: workflowLabel("km", name),
      kmDescription: workflowDescription("km", name, description),
      count: FEATURES.filter((f) => f.workflow === name).length,
    })),
    features: FEATURES.map((f) => ({
      id: f.id, workflow: f.workflow, label: f.label,
      km: FEATURE_LABELS_KM[f.id] || f.label,
      description: FEATURE_DESCRIPTIONS[f.id]?.en || "",
      kmDescription: FEATURE_DESCRIPTIONS[f.id]?.km || "",
      hash: featureHash(f), keywords: f.keywords || "",
    })),
  };
}

export async function buildSite(outDir = path.join(ROOT, "docs-site/dist")) {
  const resolvedOut = path.resolve(outDir);
  const allowedRoot = path.join(ROOT, "docs-site");
  const tmpRoot = path.resolve(os.tmpdir());
  if (resolvedOut === ROOT || resolvedOut === allowedRoot ||
      resolvedOut === tmpRoot ||
      !(resolvedOut.startsWith(allowedRoot + path.sep) ||
        resolvedOut.startsWith(tmpRoot + path.sep)))
    throw new Error("Docs output directory must be inside docs-site/ (refusing recursive delete elsewhere)");
  outDir = resolvedOut;
  const { docs, broken, coverage } = await collectDocs();
  if (broken.length)
    throw new Error(`Broken internal links:\n${broken.join("\n")}`);
  const changelogMd = await readRepoFile("CHANGELOG.md");
  const latest = changelogMd.match(/^## \[(\d+\.\d+\.\d+-alpha)\]/m)?.[1] || null;
  const { routes, unresolved } = await extractRoutes(ROOT);
  if (unresolved.length)
    throw new Error(`Unresolved API routes:\n${unresolved.join("\n")}`);
  // Slim index: metadata + search text only. Page bodies and the API
  // route catalog load lazily (pages/<slug>.json, api.json) so the
  // first docs visit does not download every guide. See
  // docs/performance.md.
  const data = {
    generatedFrom: "docs/",
    latestRelease: latest,
    categories: CATEGORIES.map(([en, km]) => ({ en, km }))
      .concat([{ en: "Guides", km: "មគ្គុទ្ទេសក៍" }]),
    docs: docs.map(({ html, km, ...meta }) => ({
      ...meta,
      km: km ? { title: km.title, source: km.source, text: km.text } : null,
    })),
    coverage, api: apiIndex(docs), catalog: featureCatalog(),
    apiReference: {
      count: routes.length,
      groups: [...new Set(routes.map((r) => r.group))].sort(),
    },
  };
  await rm(outDir, { recursive: true, force: true });
  await mkdir(path.join(outDir, "assets"), { recursive: true });
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const file of ["index.html", "app.js", "styles.css"])
    await cp(path.join(here, file), path.join(outDir, file));
  await cp(path.join(here, "index.html"), path.join(outDir, "404.html"));
  await writeFile(path.join(outDir, ".nojekyll"), "");
  await writeFile(path.join(outDir, "data.json"), JSON.stringify(data));
  await mkdir(path.join(outDir, "pages"), { recursive: true });
  for (const doc of docs)
    await writeFile(path.join(outDir, "pages", `${doc.slug}.json`),
      JSON.stringify({ slug: doc.slug, html: doc.html,
        kmHtml: doc.km?.html || null }));
  await writeFile(path.join(outDir, "api.json"), JSON.stringify({
    count: routes.length,
    groups: data.apiReference.groups,
    routes: routes.map((r) => ({ ...r, curl: curlExample(r) })),
  }));
  await writeFile(path.join(outDir, "openapi.json"),
    JSON.stringify(openApiDocument(routes, latest || undefined), null, 1));
  for (const asset of ["logo.svg", "angkor.svg", "noto-sans-khmer.woff2",
    "OFL-NotoSansKhmer.txt"])
    await cp(path.join(ROOT, "platform/public", asset),
      path.join(outDir, "assets", asset));
  for (const name of await readdir(path.join(ROOT, "docs")))
    if (/\.(png|jpe?g|svg|webp|gif)$/i.test(name)) {
      if ((await lstat(path.join(ROOT, "docs", name))).isSymbolicLink())
        throw new Error(`Refusing symlinked docs asset: docs/${name}`);
      await cp(path.join(ROOT, "docs", name), path.join(outDir, "assets", name));
    }
  return { docs: docs.length, kmDocs: coverage.translated,
    features: data.catalog.features.length,
    api: routes.length, latestRelease: latest, outDir };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await buildSite(process.argv[2]
    ? path.resolve(process.argv[2]) : undefined);
  console.log(`Docs site built: ${result.docs} pages (${result.kmDocs} Khmer bodies), ${result.features} features, ` +
    `${result.api} documented endpoints, latest ${result.latestRelease} -> ${result.outDir}`);
}
