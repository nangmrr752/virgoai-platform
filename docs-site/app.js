// Virgo public docs — static client. The slim index comes from
// data.json; page bodies (pages/<slug>.json) and the API catalog
// (api.json) load lazily on first visit. See docs/performance.md.
const STRINGS = {
  en: {
    docs: "Documentation", skip: "Skip to main content", features: "Features", install: "Install",
    release: "Release", search: "Search docs and features…",
    footerNote: "Documentation generated from the repository guides.",
    tagline: "The self-hosted AI platform for IT teams",
    hero: "Connect devices, network, security, server, DevOps and application tools. Turn alerts into tracked incidents, respond with approval-gated AI, and defend against AI-agent attackers — in English and Khmer.",
    getStarted: "Get started", browseFeatures: "Browse features",
    workflows: "Nine workflows", guides: "Guides",
    featureCatalog: "Feature catalog",
    catalogNote: "Every registered feature, grouped by workflow. Deep links open the exact tab in a running Virgo workspace.",
    apiTitle: "API reference",
    apiNote: "Every route registered in the platform source, generated statically with its auth class, module permission, request fields and error statuses. Schemas are inferred from handler fields — see the API reference guide for conventions and limits.",
    apiSearch: "Search routes, groups, fields…", apiAllMethods: "All methods",
    apiAllAuth: "All auth", apiSession: "Session", apiToken: "Token / webhook",
    apiPublic: "Public", apiRoutes: "routes", apiBody: "Body fields",
    apiQuery: "Query fields", apiParams: "Path parameters",
    apiErrors: "Error statuses", apiSource: "Source", apiExample: "Example",
    apiOpenApi: "Download openapi.json", apiGuide: "Auth, errors and examples guide",
    apiNoMatch: "No routes match.",
    releaseTitle: "Releases",
    bodyNote: "",
    notFound: "Page not found", backHome: "Back to documentation home",
    source: "Source", pages: "pages", featuresCount: "features",
    honest: "Alpha, honestly labelled",
    kmBody: "Khmer body available", enFallback: "English body (Khmer translation pending)",
    coverage: "Khmer core guides", coverageNote: "24 guides translated into Khmer (nine core plus 15 more); other guides fall back to English, labelled on the page.",
    honestBody: "Integrations are read-mostly and many are proven against local fixtures or stubs, not live vendor tenants. Each guide states its own limits — read them before connecting real systems.",
  },
  km: {
    docs: "ឯកសារ", skip: "រំលងទៅមាតិកាចម្បង", features: "មុខងារ", install: "ដំឡើង",
    release: "ការចេញផ្សាយ", search: "ស្វែងរកឯកសារ និងមុខងារ…",
    footerNote: "ឯកសារបង្កើតពីមគ្គុទ្ទេសក៍ក្នុង repository។",
    tagline: "វេទិកា AI សម្រាប់ក្រុម IT នៅក្នុងស្ថាប័ន",
    hero: "ភ្ជាប់ឧបករណ៍ បណ្តាញ សុវត្ថិភាព ម៉ាស៊ីនមេ DevOps និងឧបករណ៍កម្មវិធី។ បម្លែងការជូនដំណឹងទៅជាឧប្បត្តិហេតុ ឆ្លើយតបដោយ AI ដែលមានការអនុម័ត និងការពារពីអ្នកវាយប្រហារ AI — ជាភាសាអង់គ្លេស និងខ្មែរ។",
    getStarted: "ចាប់ផ្តើម", browseFeatures: "មើលមុខងារ",
    workflows: "លំហូរការងារទាំងប្រាំបួន", guides: "មគ្គុទ្ទេសក៍",
    featureCatalog: "បញ្ជីមុខងារ",
    catalogNote: "មុខងារដែលបានចុះឈ្មោះទាំងអស់ ដាក់ជាក្រុមតាមលំហូរការងារ។ តំណផ្ទាល់បើកផ្ទាំងជាក់លាក់ក្នុង Virgo។",
    apiTitle: "ឯកសារយោង API",
    apiNote: "គ្រប់ route ដែលបានចុះឈ្មោះក្នុងប្រភព platform បង្កើតដោយស្វ័យប្រវត្តិ ជាមួយប្រភេទការផ្ទៀងផ្ទាត់ សិទ្ធិម៉ូឌុល វាលសំណើ និងស្ថានភាពកំហុស។ Schema ត្រូវបានសន្និដ្ឋានពីវាលដែល handler អាន — សូមមើលមគ្គុទ្ទេសក៍ API សម្រាប់អនុសញ្ញា និងដែនកំណត់។",
    apiSearch: "ស្វែងរក route ក្រុម វាល…", apiAllMethods: "គ្រប់ method",
    apiAllAuth: "គ្រប់ការផ្ទៀងផ្ទាត់", apiSession: "Session", apiToken: "Token / webhook",
    apiPublic: "សាធារណៈ", apiRoutes: "routes", apiBody: "វាល body",
    apiQuery: "វាល query", apiParams: "ប៉ារ៉ាម៉ែត្រ path",
    apiErrors: "ស្ថានភាពកំហុស", apiSource: "ប្រភព", apiExample: "ឧទាហរណ៍",
    apiOpenApi: "ទាញយក openapi.json", apiGuide: "មគ្គុទ្ទេសក៍ការផ្ទៀងផ្ទាត់ កំហុស និងឧទាហរណ៍",
    apiNoMatch: "គ្មាន route ត្រូវគ្នាទេ។",
    releaseTitle: "ការចេញផ្សាយ",
    bodyNote: "មគ្គុទ្ទេសក៍នេះមិនទាន់មានអត្ថបទខ្មែរទេ ដូច្នេះបង្ហាញអត្ថបទអង់គ្លេស។ មគ្គុទ្ទេសក៍ស្នូលមានអត្ថបទខ្មែរពេញលេញ។",
    kmBody: "មានអត្ថបទខ្មែរ", enFallback: "អត្ថបទអង់គ្លេស (កំពុងរង់ចាំការបកប្រែខ្មែរ)",
    coverage: "មគ្គុទ្ទេសក៍ស្នូលជាភាសាខ្មែរ", coverageNote: "មគ្គុទ្ទេសក៍ចំនួន 24 ត្រូវបានបកប្រែជាភាសាខ្មែរ (ស្នូលប្រាំបួន បូក 15 ទៀត); មគ្គុទ្ទេសក៍ផ្សេងទៀតត្រឡប់ទៅអង់គ្លេស ដោយមានស្លាកនៅលើទំព័រ។",
    notFound: "រកមិនឃើញទំព័រ", backHome: "ត្រឡប់ទៅទំព័រដើមឯកសារ",
    source: "ប្រភព", pages: "ទំព័រ", featuresCount: "មុខងារ",
    honest: "Alpha ដែលមានស្លាកស្មោះត្រង់",
    honestBody: "ការរួមបញ្ចូលភាគច្រើនអានតែប៉ុណ្ណោះ ហើយជាច្រើនបានសាកល្បងជាមួយ fixture ឬ stub ក្នុងស្រុក មិនមែនប្រព័ន្ធអ្នកលក់ពិតទេ។ មគ្គុទ្ទេសក៍នីមួយៗបញ្ជាក់ដែនកំណត់របស់ខ្លួន — សូមអានមុនភ្ជាប់ប្រព័ន្ធពិត។",
  },
};

let data = null;
const pageCache = new Map();
let apiCatalog = null;
async function loadPage(slug) {
  if (!pageCache.has(slug))
    pageCache.set(slug, fetch(`pages/${slug}.json`).then((r) => r.json()));
  return pageCache.get(slug);
}
async function loadApi() {
  if (!apiCatalog) apiCatalog = await (await fetch("api.json")).json();
  return apiCatalog;
}
let locale = (() => {
  const stored = localStorage.getItem("virgo.locale");
  if (stored === "km" || stored === "en") return stored;
  return (navigator.language || "en").toLowerCase().startsWith("km") ? "km" : "en";
})();
const t = (key) => STRINGS[locale][key] || STRINGS.en[key] || key;
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const $ = (sel) => document.querySelector(sel);

function applyChrome() {
  document.documentElement.lang = locale === "km" ? "km" : "en";
  document.body.classList.toggle("km", locale === "km");
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  $("#search").placeholder = t("search");
  $("#langEn").classList.toggle("active", locale === "en");
  $("#langKm").classList.toggle("active", locale === "km");
  $("#langEn").setAttribute("aria-pressed", String(locale === "en"));
  $("#langKm").setAttribute("aria-pressed", String(locale === "km"));
  $("#search").setAttribute("aria-label", t("search"));
}

function setLocale(next) {
  locale = next;
  localStorage.setItem("virgo.locale", next);
  applyChrome();
  renderSidebar();
  route();
}

function categoryName(cat) {
  const entry = data.categories.find((c) => c.en === cat);
  return locale === "km" && entry ? entry.km : cat;
}

const docTitle = (d) => locale === "km" && d.km ? d.km.title : d.title;
const docText = (d) => locale === "km" && d.km ? d.km.text : d.text;
const coveragePill = (d) => d.km
  ? `<span class="pill km-badge">${esc(t("kmBody"))}</span>`
  : `<span class="pill fallback-badge">${esc(t("enFallback"))}</span>`;

function renderSidebar() {
  const current = location.hash;
  const groups = data.categories.map((cat) => {
    const docs = data.docs.filter((d) => d.category === cat.en);
    if (!docs.length) return "";
    return `<div class="side-group"><h3>${esc(categoryName(cat.en))}</h3>` +
      docs.map((d) => `<a href="#/doc/${d.slug}" class="${current.startsWith(`#/doc/${d.slug}`) ? "active" : ""}"${current.startsWith(`#/doc/${d.slug}`) ? ' aria-current="page"' : ""}>${esc(docTitle(d))}${locale === "km" && d.km ? ' <span class="km-dot" aria-label="ខ្មែរ">ខ្មែរ</span>' : ""}</a>`).join("") +
      "</div>";
  }).join("");
  $("#sidebar").innerHTML =
    `<a class="side-home" href="#/">${esc(t("docs"))}</a>
     <a class="side-home" href="#/features">${esc(t("featureCatalog"))}</a>
     <a class="side-home" href="#/api">${esc(t("apiTitle"))}</a>` + groups;
}

function homePage() {
  const { workflows, features } = data.catalog;
  const cards = workflows.map((w) => `
    <a class="card" href="#/features">
      <h3>${esc(locale === "km" ? w.km : w.name)}</h3>
      <p>${esc(locale === "km" ? w.kmDescription : w.description)}</p>
      <span class="pill">${w.count} ${esc(t("featuresCount"))}</span>
    </a>`).join("");
  const featured = ["install", "connector-hub", "pentest", "ai-defense",
    "khmer-localization", "onboarding-wizard"]
    .map((slug) => data.docs.find((d) => d.slug === slug)).filter(Boolean)
    .map((d) => `<a class="card" href="#/doc/${d.slug}">
      <span class="pill">${esc(categoryName(d.category))}</span>
      <h3>${esc(docTitle(d))}</h3><p>${esc(docText(d).slice(0, 140))}…</p>${coveragePill(d)}</a>`).join("");
  return `
  <section class="hero">
    <img class="hero-art" src="assets/angkor.svg" alt="">
    <p class="eyebrow">Virgo AI Platform${data.latestRelease ? ` · v${esc(data.latestRelease)}` : ""}</p>
    <h1>${esc(t("tagline"))}</h1>
    <p class="hero-sub">${esc(t("hero"))}</p>
    <div class="hero-actions">
      <a class="btn primary" href="#/doc/install">${esc(t("getStarted"))}</a>
      <a class="btn" href="#/features">${esc(t("browseFeatures"))}</a>
    </div>
    <div class="stats">
      <div><strong>${features.length}</strong><span>${esc(t("featuresCount"))}</span></div>
      <div><strong>${workflows.length}</strong><span>${esc(t("workflows"))}</span></div>
      <div><strong>${data.docs.length}</strong><span>${esc(t("pages"))}</span></div>
      <div><strong>${data.coverage ? `${data.coverage.coreTranslated}/${data.coverage.coreTotal}` : "EN | ខ្មែរ"}</strong><span>${esc(t("coverage"))}</span></div>
    </div>
  </section>
  <h2>${esc(t("workflows"))}</h2>
  <div class="grid">${cards}</div>
  <h2>${esc(t("guides"))}</h2>
  <div class="grid">${featured}</div>
  <section class="honest"><h2>${esc(t("coverage"))}</h2><p>${esc(t("coverageNote"))}</p>
    <div class="coverage-bar" role="img" aria-label="${esc(t("coverage"))}: ${data.coverage?.translated ?? 0}/${data.coverage?.total ?? data.docs.length}">
      <span style="width:${data.coverage?.total ? Math.round(100 * data.coverage.translated / data.coverage.total) : 0}%"></span>
    </div>
    <p class="muted">${data.coverage?.coreTranslated ?? 0}/${data.coverage?.coreTotal ?? 0} · ${data.coverage?.translated ?? 0}/${data.coverage?.total ?? data.docs.length} ${esc(t("pages"))}</p></section>
  <section class="honest"><h2>${esc(t("honest"))}</h2><p>${esc(t("honestBody"))}</p></section>`;
}

function featuresPage() {
  const sections = data.catalog.workflows.map((w) => {
    const items = data.catalog.features.filter((f) => f.workflow === w.name)
      .map((f) => `<article class="card feature">
        <h3>${esc(locale === "km" ? f.km : f.label)}</h3>
        <p>${esc(locale === "km" ? f.kmDescription : f.description)}</p>
        <code>${esc(f.hash)}</code></article>`).join("");
    return `<h2>${esc(locale === "km" ? w.km : w.name)}</h2>
      <p class="muted">${esc(locale === "km" ? w.kmDescription : w.description)}</p>
      <div class="grid">${items}</div>`;
  }).join("");
  return `<h1>${esc(t("featureCatalog"))}</h1><p class="muted">${esc(t("catalogNote"))}</p>${sections}`;
}

function docPage(slug, anchor, body) {
  const doc = data.docs.find((d) => d.slug === slug);
  if (!doc) return notFound();
  const translated = locale === "km" && doc.km;
  const note = locale === "km" && !doc.km && t("bodyNote")
    ? `<p class="lang-note">${esc(t("bodyNote"))}</p>` : "";
  setTimeout(() => {
    if (anchor) document.getElementById(anchor)?.scrollIntoView();
  }, 0);
  return `${note}<p class="eyebrow">${esc(categoryName(doc.category))} ·
    ${esc(t("source"))}: <code>${esc(translated ? doc.km.source : doc.source)}</code>
    ${coveragePill(doc)}</p>
    <article class="doc" lang="${translated ? "km" : "en"}">${translated ? body.kmHtml : body.html}</article>`;
}

const apiState = { q: "", method: "", auth: "" };
function apiPage() {
  const ref = apiCatalog || { routes: [], groups: [] };
  const q = apiState.q.trim().toLowerCase();
  const matches = ref.routes.filter((r) =>
    (!apiState.method || r.method === apiState.method)
    && (!apiState.auth || r.auth === apiState.auth)
    && (!q || `${r.method} ${r.path} ${r.group} ${r.summary} ${r.module || ""} ${r.bodyFields.join(" ")} ${r.queryFields.join(" ")}`
      .toLowerCase().includes(q)));
  const authLabel = { session: t("apiSession"), token: t("apiToken"),
    public: t("apiPublic") };
  const fieldRow = (label, fields) => fields.length
    ? `<p><strong>${esc(label)}:</strong> ${fields.map((f) =>
      `<code>${esc(f)}</code>`).join(" ")}</p>` : "";
  const cards = matches.slice(0, 200).map((r) => `
    <details class="api-route">
      <summary><span class="method m-${esc(r.method.toLowerCase())}">${esc(r.method)}</span>
        <code>${esc(r.path)}</code>
        <span class="pill">${esc(authLabel[r.auth] || r.auth)}</span>
        ${r.module ? `<span class="pill">${esc(r.module)}</span>` : ""}
        <span class="muted">${esc(r.group)}</span></summary>
      <div class="api-detail">
        ${fieldRow(t("apiParams"), r.params)}
        ${fieldRow(t("apiBody"), r.bodyFields)}
        ${fieldRow(t("apiQuery"), r.queryFields)}
        ${fieldRow(t("apiErrors"), r.statuses.map(String))}
        <p><strong>${esc(t("apiSource"))}:</strong> <code>${esc(r.source)}</code></p>
        <p><strong>${esc(t("apiExample"))}</strong></p>
        <pre><code>${esc(r.curl)}</code></pre>
      </div>
    </details>`).join("");
  const methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "ALL"];
  return `<h1>${esc(t("apiTitle"))}</h1><p class="muted">${esc(t("apiNote"))}</p>
    <p><a href="openapi.json" download>${esc(t("apiOpenApi"))}</a> ·
       <a href="#/doc/api-reference">${esc(t("apiGuide"))}</a></p>
    <div class="api-filters">
      <input id="apiSearch" type="search" value="${esc(apiState.q)}"
        placeholder="${esc(t("apiSearch"))}" aria-label="${esc(t("apiSearch"))}">
      <select id="apiMethod" aria-label="${esc(t("apiAllMethods"))}">
        <option value="">${esc(t("apiAllMethods"))}</option>
        ${methods.map((m) => `<option ${apiState.method === m ? "selected" : ""}>${m}</option>`).join("")}
      </select>
      <select id="apiAuth" aria-label="${esc(t("apiAllAuth"))}">
        <option value="">${esc(t("apiAllAuth"))}</option>
        ${["session", "token", "public"].map((a) =>
          `<option value="${a}" ${apiState.auth === a ? "selected" : ""}>${esc(authLabel[a])}</option>`).join("")}
      </select>
      <span class="pill">${matches.length} / ${ref.routes.length} ${esc(t("apiRoutes"))}</span>
    </div>
    ${cards || `<p class="muted">${esc(t("apiNoMatch"))}</p>`}`;
}
function bindApiFilters() {
  const search = $("#apiSearch");
  if (!search) return;
  search.addEventListener("input", (e) => {
    apiState.q = e.target.value;
    const pos = e.target.selectionStart;
    route();
    const next = $("#apiSearch");
    next.focus();
    next.setSelectionRange(pos, pos);
  });
  $("#apiMethod").addEventListener("change", (e) => {
    apiState.method = e.target.value; route();
  });
  $("#apiAuth").addEventListener("change", (e) => {
    apiState.auth = e.target.value; route();
  });
}

function releasePage(body) {
  const changelog = data.docs.find((d) => d.slug === "changelog");
  return `<h1>${esc(t("releaseTitle"))}</h1>
    ${locale === "km" ? `<p class="lang-note">${esc(t("bodyNote"))}</p>` : ""}
    ${data.latestRelease ? `<p class="muted">Latest: <a href="https://github.com/nangmrr752/virgoai-platform/releases/tag/v${esc(data.latestRelease)}" target="_blank" rel="noopener">v${esc(data.latestRelease)}</a></p>` : ""}
    <article class="doc">${(body?.html || "").replace(/<h1(\s|>)/, "<h2$1").replace("</h1>", "</h2>")}</article>`;
}

function notFound() {
  return `<h1>${esc(t("notFound"))}</h1><p><a href="#/">${esc(t("backHome"))}</a></p>`;
}

let routeToken = 0;
async function route() {
  if (!data) return;
  const token = ++routeToken;
  const raw = location.hash.replace(/^#\/?/, "");
  const [pathPart, query] = raw.split("?");
  const anchor = new URLSearchParams(query || "").get("a");
  const parts = pathPart.split("/").filter(Boolean);
  let html;
  try {
    if (!parts.length) html = homePage();
    else if (parts[0] === "features") html = featuresPage();
    else if (parts[0] === "api") { await loadApi(); html = apiPage(); }
    else if (parts[0] === "release") html = releasePage(await loadPage("changelog"));
    else if (parts[0] === "doc" && data.docs.some((d) => d.slug === parts[1]))
      html = docPage(parts[1], anchor, await loadPage(parts[1]));
    else html = notFound();
  } catch { html = notFound(); }
  if (token !== routeToken) return;
  $("#content").innerHTML = html;
  bindApiFilters();
  if (!anchor) window.scrollTo(0, 0);
  renderSidebar();
  $("#sidebar").classList.remove("open");
  $("#menuBtn").setAttribute("aria-expanded", "false");
}

function search(query) {
  const q = query.trim().toLowerCase();
  const box = $("#searchResults");
  if (q.length < 2) { box.hidden = true; $("#search").setAttribute("aria-expanded", "false"); return; }
  const docHits = data.docs
    .filter((d) => `${d.title} ${d.text} ${d.km?.title || ""} ${d.km?.text || ""}`.toLowerCase().includes(q))
    .slice(0, 6)
    .map((d) => `<a role="option" href="#/doc/${d.slug}"><strong>${esc(docTitle(d))}</strong>
      <span>${esc(categoryName(d.category))}${d.km ? ` · ${esc(t("kmBody"))}` : ""}</span></a>`);
  const featureHits = data.catalog.features
    .filter((f) => `${f.label} ${f.km} ${f.description} ${f.kmDescription} ${f.keywords}`
      .toLowerCase().includes(q))
    .slice(0, 6)
    .map((f) => `<a role="option" href="#/features"><strong>${esc(locale === "km" ? f.km : f.label)}</strong>
      <span>${esc(locale === "km" ? f.kmDescription : f.description)}</span></a>`);
  const routeHits = (apiCatalog?.routes ?? [])
    .filter((r) => `${r.method} ${r.path} ${r.group}`.toLowerCase().includes(q))
    .slice(0, 4)
    .map((r) => `<a role="option" href="#/api"><strong>${esc(r.method)} ${esc(r.path)}</strong>
      <span>${esc(t("apiTitle"))} · ${esc(r.group)}</span></a>`);
  box.innerHTML = [...docHits, ...featureHits, ...routeHits].join("") ||
    `<p class="no-hit">${esc(t("notFound"))}</p>`;
  box.hidden = false;
  $("#search").setAttribute("aria-expanded", "true");
}

async function init() {
  const theme = localStorage.getItem("virgo.docs.theme");
  if (theme) document.documentElement.dataset.theme = theme;
  applyChrome();
  data = await (await fetch("data.json")).json();
  route();
}

$("#langEn").addEventListener("click", () => setLocale("en"));
$("#langKm").addEventListener("click", () => setLocale("km"));
$("#themeBtn").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("virgo.docs.theme", next);
});
$("#menuBtn").addEventListener("click", () => {
  const open = $("#sidebar").classList.toggle("open");
  $("#menuBtn").setAttribute("aria-expanded", String(open));
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  $("#searchResults").hidden = true;
  $("#search").setAttribute("aria-expanded", "false");
  if ($("#sidebar").classList.contains("open")) {
    $("#sidebar").classList.remove("open");
    $("#menuBtn").setAttribute("aria-expanded", "false");
    $("#menuBtn").focus();
  }
});
$("#search").addEventListener("input", (e) => search(e.target.value));
$("#searchResults").addEventListener("click", () => {
  $("#searchResults").hidden = true;
  $("#search").setAttribute("aria-expanded", "false");
  $("#search").value = "";
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".search-box")) {
    $("#searchResults").hidden = true;
    $("#search").setAttribute("aria-expanded", "false");
  }
});
window.addEventListener("hashchange", route);
init().catch(() => {
  $("#content").innerHTML = "<h1>Documentation failed to load</h1>" +
    "<p>Serve this folder over HTTP (data.json cannot load from file://).</p>";
});
