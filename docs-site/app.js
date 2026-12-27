// Virgo public docs — static client. Content comes from data.json, which
// build.mjs generates from docs/ and the platform feature registry.
const STRINGS = {
  en: {
    docs: "Documentation", features: "Features", install: "Install",
    release: "Release", search: "Search docs and features…",
    footerNote: "Documentation generated from the repository guides.",
    tagline: "The self-hosted AI platform for IT teams",
    hero: "Connect devices, network, security, server, DevOps and application tools. Turn alerts into tracked incidents, respond with approval-gated AI, and defend against AI-agent attackers — in English and Khmer.",
    getStarted: "Get started", browseFeatures: "Browse features",
    workflows: "Nine workflows", guides: "Guides",
    featureCatalog: "Feature catalog",
    catalogNote: "Every registered feature, grouped by workflow. Deep links open the exact tab in a running Virgo workspace.",
    apiTitle: "Documented API endpoints",
    apiNote: "Endpoints documented in the guides, each linked to its contract. This index is generated from the guides and is not a complete API reference.",
    releaseTitle: "Releases",
    bodyNote: "",
    notFound: "Page not found", backHome: "Back to documentation home",
    source: "Source", pages: "pages", featuresCount: "features",
    honest: "Alpha, honestly labelled",
    honestBody: "Integrations are read-mostly and many are proven against local fixtures or stubs, not live vendor tenants. Each guide states its own limits — read them before connecting real systems.",
  },
  km: {
    docs: "ឯកសារ", features: "មុខងារ", install: "ដំឡើង",
    release: "ការចេញផ្សាយ", search: "ស្វែងរកឯកសារ និងមុខងារ…",
    footerNote: "ឯកសារបង្កើតពីមគ្គុទ្ទេសក៍ក្នុង repository។",
    tagline: "វេទិកា AI សម្រាប់ក្រុម IT នៅក្នុងស្ថាប័ន",
    hero: "ភ្ជាប់ឧបករណ៍ បណ្តាញ សុវត្ថិភាព ម៉ាស៊ីនមេ DevOps និងឧបករណ៍កម្មវិធី។ បម្លែងការជូនដំណឹងទៅជាឧប្បត្តិហេតុ ឆ្លើយតបដោយ AI ដែលមានការអនុម័ត និងការពារពីអ្នកវាយប្រហារ AI — ជាភាសាអង់គ្លេស និងខ្មែរ។",
    getStarted: "ចាប់ផ្តើម", browseFeatures: "មើលមុខងារ",
    workflows: "លំហូរការងារទាំងប្រាំបួន", guides: "មគ្គុទ្ទេសក៍",
    featureCatalog: "បញ្ជីមុខងារ",
    catalogNote: "មុខងារដែលបានចុះឈ្មោះទាំងអស់ ដាក់ជាក្រុមតាមលំហូរការងារ។ តំណផ្ទាល់បើកផ្ទាំងជាក់លាក់ក្នុង Virgo។",
    apiTitle: "ចំណុច API ដែលមានឯកសារ",
    apiNote: "ចំណុចដែលមានក្នុងមគ្គុទ្ទេសក៍ នីមួយៗភ្ជាប់ទៅកិច្ចសន្យារបស់វា។ បញ្ជីនេះបង្កើតពីមគ្គុទ្ទេសក៍ និងមិនមែនជាឯកសារ API ពេញលេញទេ។",
    releaseTitle: "ការចេញផ្សាយ",
    bodyNote: "អត្ថបទមគ្គុទ្ទេសក៍នៅជាភាសាអង់គ្លេស។ ចំណងជើង បញ្ជីមុខងារ និងការរុករកជាភាសាខ្មែរ។",
    notFound: "រកមិនឃើញទំព័រ", backHome: "ត្រឡប់ទៅទំព័រដើមឯកសារ",
    source: "ប្រភព", pages: "ទំព័រ", featuresCount: "មុខងារ",
    honest: "Alpha ដែលមានស្លាកស្មោះត្រង់",
    honestBody: "ការរួមបញ្ចូលភាគច្រើនអានតែប៉ុណ្ណោះ ហើយជាច្រើនបានសាកល្បងជាមួយ fixture ឬ stub ក្នុងស្រុក មិនមែនប្រព័ន្ធអ្នកលក់ពិតទេ។ មគ្គុទ្ទេសក៍នីមួយៗបញ្ជាក់ដែនកំណត់របស់ខ្លួន — សូមអានមុនភ្ជាប់ប្រព័ន្ធពិត។",
  },
};

let data = null;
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

function renderSidebar() {
  const current = location.hash;
  const groups = data.categories.map((cat) => {
    const docs = data.docs.filter((d) => d.category === cat.en);
    if (!docs.length) return "";
    return `<div class="side-group"><h3>${esc(categoryName(cat.en))}</h3>` +
      docs.map((d) => `<a href="#/doc/${d.slug}" class="${current.startsWith(`#/doc/${d.slug}`) ? "active" : ""}">${esc(d.title)}</a>`).join("") +
      "</div>";
  }).join("");
  $("#sidebar").innerHTML =
    `<a class="side-home" href="#/">${esc(t("docs"))}</a>
     <a class="side-home" href="#/features">${esc(t("featureCatalog"))}</a>` + groups;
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
      <h3>${esc(d.title)}</h3><p>${esc(d.text.slice(0, 140))}…</p></a>`).join("");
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
      <div><strong>EN | ខ្មែរ</strong><span>${esc(t("docs"))}</span></div>
    </div>
  </section>
  <h2>${esc(t("workflows"))}</h2>
  <div class="grid">${cards}</div>
  <h2>${esc(t("guides"))}</h2>
  <div class="grid">${featured}</div>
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

function docPage(slug, anchor) {
  const doc = data.docs.find((d) => d.slug === slug);
  if (!doc) return notFound();
  const note = locale === "km" && t("bodyNote")
    ? `<p class="lang-note">${esc(t("bodyNote"))}</p>` : "";
  setTimeout(() => {
    if (anchor) document.getElementById(anchor)?.scrollIntoView();
  }, 0);
  return `${note}<p class="eyebrow">${esc(categoryName(doc.category))} ·
    ${esc(t("source"))}: <code>${esc(doc.source)}</code></p>
    <article class="doc">${doc.html}</article>`;
}

function apiPage() {
  const rows = data.api.map((entry) => {
    const doc = data.docs.find((d) => d.slug === entry.slug);
    return `<tr><td><code>${esc(entry.endpoint)}</code></td>
      <td><a href="#/doc/${entry.slug}">${esc(doc?.title || entry.slug)}</a></td></tr>`;
  }).join("");
  return `<h1>${esc(t("apiTitle"))}</h1><p class="muted">${esc(t("apiNote"))}</p>
    <div class="table-wrap"><table><thead><tr><th>Endpoint</th><th>${esc(t("guides"))}</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

function releasePage() {
  const changelog = data.docs.find((d) => d.slug === "changelog");
  return `<h1>${esc(t("releaseTitle"))}</h1>
    ${data.latestRelease ? `<p class="muted">Latest: <a href="https://github.com/nangmrr752/virgoai-platform/releases/tag/v${esc(data.latestRelease)}" target="_blank" rel="noopener">v${esc(data.latestRelease)}</a></p>` : ""}
    <article class="doc">${changelog?.html || ""}</article>`;
}

function notFound() {
  return `<h1>${esc(t("notFound"))}</h1><p><a href="#/">${esc(t("backHome"))}</a></p>`;
}

function route() {
  if (!data) return;
  const raw = location.hash.replace(/^#\/?/, "");
  const [pathPart, query] = raw.split("?");
  const anchor = new URLSearchParams(query || "").get("a");
  const parts = pathPart.split("/").filter(Boolean);
  let html;
  if (!parts.length) html = homePage();
  else if (parts[0] === "features") html = featuresPage();
  else if (parts[0] === "api") html = apiPage();
  else if (parts[0] === "release") html = releasePage();
  else if (parts[0] === "doc") html = docPage(parts[1], anchor);
  else html = notFound();
  $("#content").innerHTML = html;
  if (!anchor) window.scrollTo(0, 0);
  renderSidebar();
  $("#sidebar").classList.remove("open");
}

function search(query) {
  const q = query.trim().toLowerCase();
  const box = $("#searchResults");
  if (q.length < 2) { box.hidden = true; return; }
  const docHits = data.docs
    .filter((d) => `${d.title} ${d.text}`.toLowerCase().includes(q))
    .slice(0, 6)
    .map((d) => `<a href="#/doc/${d.slug}"><strong>${esc(d.title)}</strong>
      <span>${esc(categoryName(d.category))}</span></a>`);
  const featureHits = data.catalog.features
    .filter((f) => `${f.label} ${f.km} ${f.description} ${f.kmDescription} ${f.keywords}`
      .toLowerCase().includes(q))
    .slice(0, 6)
    .map((f) => `<a href="#/features"><strong>${esc(locale === "km" ? f.km : f.label)}</strong>
      <span>${esc(locale === "km" ? f.kmDescription : f.description)}</span></a>`);
  box.innerHTML = [...docHits, ...featureHits].join("") ||
    `<p class="no-hit">${esc(t("notFound"))}</p>`;
  box.hidden = false;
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
$("#menuBtn").addEventListener("click", () =>
  $("#sidebar").classList.toggle("open"));
$("#search").addEventListener("input", (e) => search(e.target.value));
$("#searchResults").addEventListener("click", () => {
  $("#searchResults").hidden = true;
  $("#search").value = "";
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".search-box")) $("#searchResults").hidden = true;
});
window.addEventListener("hashchange", route);
init().catch(() => {
  $("#content").innerHTML = "<h1>Documentation failed to load</h1>" +
    "<p>Serve this folder over HTTP (data.json cannot load from file://).</p>";
});
