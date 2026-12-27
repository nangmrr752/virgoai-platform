// English / Khmer localization for the Virgo shell.
//
// Scope of this first pass: navigation, workflows, feature labels, common
// actions, status words, search palette, sign-in shell, and locale-aware
// dates/numbers (see format.js). Deep feature-page body copy and server/API
// messages stay English until each feature migrates its strings here; the
// fallback chain (locale -> English -> key) makes that migration incremental
// and safe. The chosen locale is per-browser (localStorage `virgo.locale`),
// not synced to the user account.

export const SUPPORTED_LOCALES = ["en", "km"];
export const LOCALE_STORAGE_KEY = "virgo.locale";
// BCP-47 tags handed to Intl for dates/numbers.
// km-KH alone keeps Latin digits in most ICU builds; nu-khmr asks for
// Khmer numerals so dates/numbers visibly follow the language choice.
export const INTL_LOCALE = { en: "en-US", km: "km-KH-u-nu-khmr" };
export const LOCALE_NAMES = { en: "English", km: "ខ្មែរ" };

export function normalizeLocale(value) {
  const tag = String(value || "").toLowerCase();
  if (tag === "km" || tag.startsWith("km-") || tag.startsWith("km_")) return "km";
  return "en";
}

// Stored choice wins; otherwise honour the browser language; else English.
export function detectLocale(stored, browserLanguage) {
  if (stored) return normalizeLocale(stored);
  return normalizeLocale(browserLanguage);
}

const en = {
  "app.tagline": "The self-hosted AI platform for IT teams",
  "nav.workflows": "Workflows",
  "nav.favorites": "Favorites",
  "nav.recent": "Recent",
  "nav.favoritesAndRecent": "Favorites and recent",
  "nav.favorite": "Favorite {label}",
  "nav.removeFavorite": "Remove favorite {label}",
  "nav.openMenu": "Open menu",
  "nav.closeMenu": "Close menu",
  "nav.toggleSidebar": "Toggle sidebar",
  "nav.home": "Home",
  "nav.more": "More",
  "nav.shortcuts": "Workflow shortcuts",
  "nav.searchOrJump": "Search or jump to…",
  "nav.account": "Account and two-step sign-in",
  "nav.accountTitle": "Account · two-step sign-in",
  "nav.twoStepOn": "2-step on",
  "nav.signOut": "Sign out",
  "nav.language": "Language",
  "nav.switchLanguage": "Switch language to {language}",
  "theme.toggle": "Toggle theme",
  "theme.toLight": "Switch to light theme",
  "theme.toDark": "Switch to dark theme",
  "theme.appearance": "Appearance",
  "settings.label": "Settings",
  "boot.opening": "Opening Virgo…",
  "boot.tryAgain": "Try again",
  "boot.unavailable": "Virgo is unavailable ({status}). Try again shortly.",
  "auth.welcomeBack": "Welcome back",
  "auth.createWorkspace": "Create your workspace",
  "auth.setupTwoStep": "Set up two-step sign-in",
  "palette.label": "Search and jump to",
  "palette.searchEverything": "Search everything",
  "palette.placeholder": "Search chats, tickets, documents, pages…",
  "palette.close": "Close search",
  "palette.results": "Results",
  "palette.pagesAndActions": "Pages and actions",
  "palette.unavailable": "Search is unavailable: {error}",
  "palette.searching": "Searching…",
  "palette.noMatches": "No matches for “{query}”",
  "palette.typeToSearch": "Type to search inside your chats, tickets and documents.",
  "palette.navigate": "navigate",
  "palette.open": "open",
  "palette.openSearch": "open search",
  "palette.group.Conversations": "Conversations",
  "palette.group.Tickets": "Tickets",
  "palette.group.Incidents": "Incidents",
  "palette.group.Documents": "Documents",
  "palette.group.Bots": "Bots",
  // Common actions for feature pages as they migrate.
  "action.save": "Save",
  "action.cancel": "Cancel",
  "action.close": "Close",
  "action.delete": "Delete",
  "action.edit": "Edit",
  "action.add": "Add",
  "action.create": "Create",
  "action.search": "Search",
  "action.refresh": "Refresh",
  "action.approve": "Approve",
  "action.reject": "Reject",
  "action.retry": "Retry",
  "action.back": "Back",
  "action.next": "Next",
  "action.done": "Done",
  "action.loading": "Loading…",
  "action.viewAll": "View all",
  "action.export": "Export",
  "action.import": "Import",
  // Status words shared across features.
  "status.healthy": "Healthy",
  "status.degraded": "Degraded",
  "status.down": "Down",
  "status.unknown": "Unknown",
  "status.pending": "Pending",
  "status.approved": "Approved",
  "status.rejected": "Rejected",
  "status.expired": "Expired",
  "status.active": "Active",
  "status.paused": "Paused",
  "status.failed": "Failed",
  "status.passed": "Passed",
  "status.open": "Open",
  "status.closed": "Closed",
  "status.resolved": "Resolved",
  "status.critical": "Critical",
  "status.high": "High",
  "status.medium": "Medium",
  "status.low": "Low",
  "overview.title": "Overview",
  "overview.newChat": "New chat",
  "overview.workspaceActivity": "Workspace activity",
  "overview.myActivity": "My activity",
  "overview.reportingPeriod": "Reporting period",
  "overview.lastDays": "Last {days} days",
};

const km = {
  "app.tagline": "វេទិកា AI សម្រាប់ក្រុម IT នៅក្នុងស្ថាប័ន",
  "nav.workflows": "លំហូរការងារ",
  "nav.favorites": "ចំណូលចិត្ត",
  "nav.recent": "ថ្មីៗនេះ",
  "nav.favoritesAndRecent": "ចំណូលចិត្ត និងថ្មីៗនេះ",
  "nav.favorite": "ដាក់ចំណូលចិត្ត {label}",
  "nav.removeFavorite": "ដកចំណូលចិត្ត {label}",
  "nav.openMenu": "បើកម៉ឺនុយ",
  "nav.closeMenu": "បិទម៉ឺនុយ",
  "nav.toggleSidebar": "បិទ/បើករបារចំហៀង",
  "nav.home": "ទំព័រដើម",
  "nav.more": "បន្ថែម",
  "nav.shortcuts": "ផ្លូវកាត់លំហូរការងារ",
  "nav.searchOrJump": "ស្វែងរក ឬទៅកាន់…",
  "nav.account": "គណនី និងការចូលពីរជំហាន",
  "nav.accountTitle": "គណនី · ការចូលពីរជំហាន",
  "nav.twoStepOn": "ពីរជំហានបើក",
  "nav.signOut": "ចាកចេញ",
  "nav.language": "ភាសា",
  "nav.switchLanguage": "ប្តូរភាសាទៅ {language}",
  "theme.toggle": "ប្តូររូបរាង",
  "theme.toLight": "ប្តូរទៅរូបរាងភ្លឺ",
  "theme.toDark": "ប្តូរទៅរូបរាងងងឹត",
  "theme.appearance": "រូបរាង",
  "settings.label": "ការកំណត់",
  "boot.opening": "កំពុងបើក Virgo…",
  "boot.tryAgain": "សាកល្បងម្តងទៀត",
  "boot.unavailable": "Virgo មិនអាចប្រើបាន ({status})។ សូមសាកល្បងម្តងទៀតបន្តិចទៀត។",
  "auth.welcomeBack": "សូមស្វាគមន៍មកវិញ",
  "auth.createWorkspace": "បង្កើតកន្លែងការងាររបស់អ្នក",
  "auth.setupTwoStep": "រៀបចំការចូលពីរជំហាន",
  "palette.label": "ស្វែងរក និងទៅកាន់",
  "palette.searchEverything": "ស្វែងរកគ្រប់យ៉ាង",
  "palette.placeholder": "ស្វែងរកការជជែក សំបុត្រ ឯកសារ ទំព័រ…",
  "palette.close": "បិទការស្វែងរក",
  "palette.results": "លទ្ធផល",
  "palette.pagesAndActions": "ទំព័រ និងសកម្មភាព",
  "palette.unavailable": "ការស្វែងរកមិនអាចប្រើបាន៖ {error}",
  "palette.searching": "កំពុងស្វែងរក…",
  "palette.noMatches": "គ្មានលទ្ធផលសម្រាប់ “{query}”",
  "palette.typeToSearch": "វាយដើម្បីស្វែងរកក្នុងការជជែក សំបុត្រ និងឯកសាររបស់អ្នក។",
  "palette.navigate": "រុករក",
  "palette.open": "បើក",
  "palette.openSearch": "បើកការស្វែងរក",
  "palette.group.Conversations": "ការជជែក",
  "palette.group.Tickets": "សំបុត្រ",
  "palette.group.Incidents": "ឧប្បត្តិហេតុ",
  "palette.group.Documents": "ឯកសារ",
  "palette.group.Bots": "បុត",
  "action.save": "រក្សាទុក",
  "action.cancel": "បោះបង់",
  "action.close": "បិទ",
  "action.delete": "លុប",
  "action.edit": "កែសម្រួល",
  "action.add": "បន្ថែម",
  "action.create": "បង្កើត",
  "action.search": "ស្វែងរក",
  "action.refresh": "ផ្ទុកឡើងវិញ",
  "action.approve": "អនុម័ត",
  "action.reject": "បដិសេធ",
  "action.retry": "សាកល្បងម្តងទៀត",
  "action.back": "ថយក្រោយ",
  "action.next": "បន្ទាប់",
  "action.done": "រួចរាល់",
  "action.loading": "កំពុងផ្ទុក…",
  "action.viewAll": "មើលទាំងអស់",
  "action.export": "នាំចេញ",
  "action.import": "នាំចូល",
  "status.healthy": "ល្អ",
  "status.degraded": "ធ្លាក់ចុះ",
  "status.down": "ដាច់",
  "status.unknown": "មិនដឹង",
  "status.pending": "កំពុងរង់ចាំ",
  "status.approved": "បានអនុម័ត",
  "status.rejected": "បានបដិសេធ",
  "status.expired": "ផុតកំណត់",
  "status.active": "កំពុងដំណើរការ",
  "status.paused": "បានផ្អាក",
  "status.failed": "បរាជ័យ",
  "status.passed": "ជាប់",
  "status.open": "បើក",
  "status.closed": "បិទ",
  "status.resolved": "បានដោះស្រាយ",
  "status.critical": "ធ្ងន់ធ្ងរបំផុត",
  "status.high": "ខ្ពស់",
  "status.medium": "មធ្យម",
  "status.low": "ទាប",
  "overview.title": "ទិដ្ឋភាពទូទៅ",
  "overview.newChat": "ការជជែកថ្មី",
  "overview.workspaceActivity": "សកម្មភាពកន្លែងការងារ",
  "overview.myActivity": "សកម្មភាពរបស់ខ្ញុំ",
  "overview.reportingPeriod": "រយៈពេលរបាយការណ៍",
  "overview.lastDays": "{days} ថ្ងៃចុងក្រោយ",
};

export const MESSAGES = { en, km };

export function translate(locale, key, params = {}) {
  const dict = MESSAGES[normalizeLocale(locale)] || en;
  const template = dict[key] ?? en[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_, name) =>
    params[name] == null ? `{${name}}` : String(params[name]),
  );
}

// Workflow names/descriptions, keyed by the stable English registry name.
export const WORKFLOW_LABELS = {
  Overview: { km: "ទិដ្ឋភាពទូទៅ", kmDescription: "សុខភាព ការងាររបស់ខ្ញុំ និងរូបភាពប្រចាំថ្ងៃ" },
  Connect: { km: "ភ្ជាប់", kmDescription: "ឧបករណ៍ បណ្តាញ ម៉ាស៊ីនមេ និងឧបករណ៍កម្មវិធី" },
  Observe: { km: "សង្កេត", kmDescription: "សុខភាព ការត្រួតពិនិត្យ SLO និងការត្រួតពិនិត្យសំយោគ" },
  Respond: { km: "ឆ្លើយតប", kmDescription: "ឧប្បត្តិហេតុ សំបុត្រ និងការអនុម័ត" },
  Deliver: { km: "បញ្ជូន", kmDescription: "ការសាងសង់ ការផ្លាស់ប្តូរ GitOps និងភាពធន់" },
  Govern: { km: "គ្រប់គ្រង", kmDescription: "ហានិភ័យ ចំណាយ ការអនុលោម និងខ្សែសង្វាក់ផ្គត់ផ្គង់" },
  Security: { km: "សុវត្ថិភាព", kmDescription: "ការសាកល្បងបែប ARTEX ភស្តុតាង និងការរកឃើញ" },
  "AI Workspace": { km: "កន្លែងការងារ AI", kmDescription: "ជជែក កូដ ភ្នាក់ងារ បុត និងចំណេះដឹង" },
  Admin: { km: "អ្នកគ្រប់គ្រង", kmDescription: "មនុស្ស ម៉ូដែល ការចូលប្រើ និងការរួមបញ្ចូល" },
};

export function workflowLabel(locale, name) {
  if (normalizeLocale(locale) === "km") return WORKFLOW_LABELS[name]?.km || name;
  return name;
}
export function workflowDescription(locale, name, fallback = "") {
  if (normalizeLocale(locale) === "km")
    return WORKFLOW_LABELS[name]?.kmDescription || fallback;
  return fallback;
}

// Feature labels keyed by stable feature id (navigation.js). Technical
// product names (GitLab, MCP, SBOM…) stay as-is in both languages.
export const FEATURE_LABELS_KM = {
  overview: "ទិដ្ឋភាពទូទៅ",
  "ops-connectors": "ឧបករណ៍ភ្ជាប់",
  "ops-lan-relay": "LAN relay",
  "ops-computer": "ភ្នាក់ងារកុំព្យូទ័រ",
  "ops-vendor-validation": "ផ្ទៀងផ្ទាត់អ្នកលក់",
  "ops-plugins": "Plugin SDK",
  "connect-infrastructure": "ហេដ្ឋារចនាសម្ព័ន្ធ",
  "connect-marketplace": "ទីផ្សារ",
  "connect-mcp": "ឧបករណ៍ MCP",
  "connect-knowledge-sources": "ប្រភព",
  "ops-health": "សុខភាព",
  "ops-ai": "សេវា AI",
  "ops-monitoring": "ការត្រួតពិនិត្យ",
  "ops-uptime": "ពេលដំណើរការ",
  "ops-journeys": "ដំណើរកម្មវិធីរុករក",
  "ops-brief": "សេចក្តីសង្ខេបប្រចាំសប្តាហ៍",
  "ops-search": "ស្វែងរកកំណត់ហេតុ",
  "ops-logs": "វិភាគកំណត់ហេតុ",
  "ops-capacity": "សមត្ថភាព",
  "ops-database": "មូលដ្ឋានទិន្នន័យ",
  "ops-noise": "សំឡេងរំខានការជូនដំណឹង",
  "ops-anomaly": "ភាពមិនប្រក្រតីកំណត់ហេតុ",
  incidents: "ឧប្បត្តិហេតុ",
  "service-desk": "តុសេវាកម្ម",
  approvals: "ការអនុម័ត",
  "ops-mobile": "ការអនុម័តតាមទូរស័ព្ទ",
  "ops-ci": "ការសាងសង់",
  "ops-gitlab": "GitLab",
  "ops-changes": "ការផ្លាស់ប្តូរ",
  "ops-iac": "IaC",
  "ops-flags": "ទង់មុខងារ",
  "ops-gitops": "GitOps",
  "ops-dr": "DR",
  "ops-chaos": "Chaos",
  "ops-cost": "ចំណាយ",
  "ops-vendors": "អ្នកលក់",
  "ops-compliance": "ការអនុលោម",
  "ops-secrets": "អាថ៌កំបាំង",
  "ops-shield": "ខែល API",
  "ops-sbom": "SBOM",
  "ops-assets": "ទ្រព្យសម្បត្តិ",
  "ops-intel": "ព័ត៌មានគំរាមកំហែង",
  "ops-certs": "វិញ្ញាបនបត្រ",
  "ops-retention": "ការរក្សាទុក និងការឃាត់តាមច្បាប់",
  "ops-msp": "កុងសូល MSP",
  "attack-correlation": "ទំនាក់ទំនងការវាយប្រហារ",
  "ai-defense": "ការពារ AI",
  "prompt-firewall": "ជញ្ជាំងភ្លើង prompt",
  "agent-identity": "អត្តសញ្ញាណភ្នាក់ងារ",
  "ai-honeypot": "អន្ទាក់ AI",
  "ai-response": "ការឆ្លើយតប AI",
  "mcp-gateway": "ច្រក MCP",
  "output-guard": "ការពារលទ្ធផល",
  provenance: "ប្រភពដើម",
  "ai-red-team": "ក្រុមក្រហម AI",
  pentest: "Pentest · ARTEX",
  chat: "ជជែក",
  coder: "សរសេរកូដ",
  agents: "ភ្នាក់ងារ",
  bots: "បុត",
  studio: "Studio",
  knowledge: "ចំណេះដឹង",
  "admin-people": "មនុស្ស",
  "admin-roles-and-groups": "តួនាទី និងក្រុម",
  "admin-usage": "ការប្រើប្រាស់",
  "admin-audit": "សវនកម្ម",
  "admin-models": "ម៉ូដែល",
  "admin-governance": "អភិបាលកិច្ច",
  "admin-ai-secrets": "អាថ៌កំបាំង AI",
  "admin-providers": "អ្នកផ្តល់សេវា",
  "admin-routing": "ការកំណត់ផ្លូវ",
  "admin-sessions": "វគ្គ",
  "admin-sign-in": "ការចូល",
  "admin-two-step": "ពីរជំហាន",
  "admin-notifications": "ការជូនដំណឹង",
  "admin-source-control": "គ្រប់គ្រងកូដប្រភព",
  "admin-marketplace": "ទីផ្សារ",
  "admin-infrastructure": "ហេដ្ឋារចនាសម្ព័ន្ធ",
  "admin-connectors": "ឧបករណ៍ភ្ជាប់",
  "admin-mcp-tools": "ឧបករណ៍ MCP",
  "ops-airgap": "កញ្ចប់ Air-gap",
  "ops-ha": "កម្មករ HA",
  "ops-backup": "បម្រុងទុក និង DR",
  "ops-sso": "SSO សហគ្រាស",
};

export function featureLabel(locale, feature) {
  if (!feature) return "";
  if (normalizeLocale(locale) === "km")
    return FEATURE_LABELS_KM[feature.id] || feature.label;
  return feature.label;
}
