import { maskDraft } from "./mask.js";
import { lazyNamed, Lazy } from "./lazy.jsx";
import {
  SUPPORTED_LOCALES, LOCALE_NAMES, LOCALE_STORAGE_KEY, detectLocale,
  translate, workflowLabel, workflowDescription, featureLabel,
  featureDescription,
} from "./i18n.js";
import { localizeDom } from "./localize-dom.js";
import { fmtNumber, setFormatLocale } from "./format.js";
const Routing = lazyNamed(() => import("./routing.jsx"), "Routing");
const Operations = lazyNamed(() => import("./operations.jsx"), "Operations");
const Governance = lazyNamed(() => import("./governance.jsx"), "Governance");
const Sessions = lazyNamed(() => import("./sessions.jsx"), "Sessions");
const Access = lazyNamed(() => import("./access.jsx"), "Access");
const Approvals = lazyNamed(() => import("./approvals.jsx"), "Approvals");
const AuditHistory = lazyNamed(() => import("./audit.jsx"), "AuditHistory");
const Automation = React.lazy(() => import("./automation.jsx"));
const Graph = lazyNamed(() => import("./graph.jsx"), "Graph");
import { graphPrefix } from "./graph-prefix.js";
import { Overview } from "./overview.jsx";
const ServiceDesk = lazyNamed(() => import("./service-desk.jsx"), "ServiceDesk");
const AgentWorkspace = lazyNamed(() => import("./agents.jsx"), "AgentWorkspace");
const SecurityDashboard = lazyNamed(() => import("./security.jsx"), "SecurityDashboard");
import {
  Eye,
  EyeOff,
  SlidersHorizontal,
  Wrench,
  Sparkles,
  ArrowLeft,
  Search,
  FileText,
  PanelLeft,
  ChevronRight,
  AudioLines,
  Headphones,
  Folder,
} from "lucide-react";
const Runtime = lazyNamed(() => import("./tools.jsx"), "Runtime");
const Repository = lazyNamed(() => import("./tools.jsx"), "Repository");
const McpServers = lazyNamed(() => import("./mcp.jsx"), "McpServers");
const Playground = lazyNamed(() => import("./playground.jsx"), "Playground");
const CodeWorkspace = lazyNamed(() => import("./workspace.jsx"), "Workspace");
const Conversation = lazyNamed(() => import("./conversation.jsx"), "Conversation");
import { Answer, LibraryEditor, extract } from "./extras.jsx";
const Voice = lazyNamed(() => import("./voice.jsx"), "Voice");
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Server,
  ClipboardCheck,
  MessagesSquare,
  CodeXml,
  ShieldCheck,
  ShieldAlert,
  Workflow,
  Bot,
  BrainCircuit,
  BookOpen,
  Settings,
  LogOut,
  Menu,
  X,
  ArrowUp,
  Plus,
  Square,
  Paperclip,
  Sun,
  Moon,
  History,
  Trash2,
  Plug,
  Activity,
  Siren,
  Rocket,
  Scale,
  Sparkles as SparklesIcon,
  Star,
  Info,
} from "lucide-react";
import { Palette } from "./palette.jsx";
import {
  WORKFLOWS, featureById, visibleFeatures, workflowFeatures,
  defaultFeature, deskHash, featureHash, featureForPage, resolveHash, featureForTab,
  cleanNavIds, primaryFeature,
} from "./navigation.js";
import { Notices } from "./notices.jsx";
import { ThreadList, Conversations, Suggestions, Steps, Typing } from "./chatui.jsx";
import { Library, Sheet, AUDIENCE_LABEL, describe } from "./build.jsx";
import { CodeStep, TwoStep, LanguageSetting } from "./account.jsx";
import {
  Settings as SettingsSection,
  settingsSections,
} from "./admin.jsx";
const Marketplace = lazyNamed(() => import("./marketplace.jsx"), "Marketplace");
import "./style.css";
import "./refresh.css";
import "./layout.css";
import "./chat.css";
import "./build.css";
import "./admin.css";
import "./review.css";
import "./calm.css";
import "./polish.css";
import "./theme.css";
import "./navigation.css";
import "./i18n.css";
import "./accessibility.css";
const icons = {
  Overview: LayoutDashboard,
  Operations: Server,
  "Service Desk": Headphones,
  Chat: MessagesSquare,
  Coder: CodeXml,
  Security: ShieldCheck,
  Studio: Workflow,
  Bots: Bot,
  Agents: BrainCircuit,
  Approvals: ClipboardCheck,
  Knowledge: BookOpen,
  Admin: Settings,
};
const workflowIcons = {
  Overview: LayoutDashboard,
  Connect: Plug,
  Observe: Activity,
  Respond: Siren,
  Deliver: Rocket,
  Govern: Scale,
  Security: ShieldCheck,
  "AI Workspace": SparklesIcon,
  Admin: Settings,
};
const tips = {
  Chat: "Ask a question or bring a document",
  Coder: "Review code and plan tests",
  Security: "What should we investigate?",
  Studio: "Run a private prompt workflow",
  Bots: "Talk with a published assistant",
  Agents: "Run specialist agents with scoped tools and private memory",
  Knowledge: "Browse shared documents",
};
const storedNavIds = (key) => {
  try { return JSON.parse(localStorage.getItem(key) || "[]"); }
  catch { return []; }
};
async function api(path, data, signal) {
  const r = await fetch(
    "/api/" + path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
          signal,
        }
      : {},
  );
  if (!r.ok) {
    // A proxy or restart can answer with HTML instead of the API's JSON.
    const body = await r.json().catch(() => null);
    throw Error(body?.error || translate(detectLocale(localStorage.getItem(LOCALE_STORAGE_KEY), navigator.language), "boot.unavailable", { status: r.status }));
  }
  return signal ? r.body.pipeThrough(new TextDecoderStream()) : r.json();
}
function form(e) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget));
}
function Brand() {
  return (
    <strong className="brand">
      <img src="/logo.svg" alt="" />
      Virgo AI
    </strong>
  );
}
function LanguageSwitch({ locale, setLocale, t }) {
  return (
    <div className="language-switch" role="group" aria-label={t("nav.language")}>
      {SUPPORTED_LOCALES.map((code) => (
        <button
          type="button"
          key={code}
          lang={code}
          aria-pressed={locale === code}
          aria-label={t("nav.switchLanguage", { language: LOCALE_NAMES[code] })}
          onClick={() => setLocale(code)}
        >
          {code === "en" ? "EN" : LOCALE_NAMES[code]}
        </button>
      ))}
    </div>
  );
}
function Login({ setup, sso, reload, locale, setLocale, t }) {
  const [error, set] = useState(() => {
    const e = new URLSearchParams(location.search).get("signin_error") || "";
    if (e) history.replaceState(null, "", location.pathname + location.hash);
    return e;
  });
  const [visible, setVisible] = useState(false);
  const [ticket, setTicket] = useState(null);
  const [setupKey, setSetupKey] = useState("");
  const [model, setModel] = useState("");
  const [probe, setProbe] = useState(null);
  const [checking, setChecking] = useState(false);
  async function checkModels() {
    setChecking(true);
    setProbe(null);
    try {
      const r = await api("setup/models", { key: setupKey });
      setProbe(r);
      if (r.ok && r.models.length && !r.models.includes(model))
        setModel(r.models[0]);
    } catch (e) {
      setProbe({ ok: false, error: e.message });
    } finally {
      setChecking(false);
    }
  }
  if (ticket)
    return (
      <main className="login">
        <div className="card stack">
          <LanguageSwitch locale={locale} setLocale={setLocale} t={t} />
          <Brand />
          <CodeStep
            api={api}
            ticket={ticket.ticket}
            methods={ticket.methods || ["totp"]}
            done={reload}
            back={() => setTicket(null)}
          />
        </div>
      </main>
    );
  return (
    <main className="login">
      <form
        className="card stack"
        onSubmit={async (e) => {
          try {
            const r = await api("signin", { ...form(e), setup });
            if (r?.mfa) {
              setVisible(false);
              return setTicket(r);
            }
            await reload();
          } catch (e) {
            set(e.message);
          }
        }}
      >
        <LanguageSwitch locale={locale} setLocale={setLocale} t={t} />
        <Brand />
        <h1>{setup ? t("auth.createWorkspace") : t("auth.welcomeBack")}</h1>
        {setup && (
          <>
            <label>
              Installation key
              <input
                name="key"
                type="password"
                required
                value={setupKey}
                onChange={(e) => setSetupKey(e.target.value)}
              />
            </label>
            <label>
              Organization
              <input name="name" required />
            </label>
            <label>
              Default model
              {probe?.ok && probe.models.length ? (
                <select
                  name="model"
                  required
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                >
                  {probe.models.map((id) => (
                    <option key={id} value={id}>
                      {id}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  name="model"
                  placeholder="Exact name from your local server"
                  required
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                />
              )}
            </label>
            <div className="setup-check">
              <button
                type="button"
                onClick={checkModels}
                disabled={!setupKey || checking}
              >
                {checking ? "Checking…" : "Check model server"}
              </button>
              {probe &&
                (probe.ok ? (
                  <p role="status">
                    {probe.models.length
                      ? `Model server reachable — ${probe.models.length} model${probe.models.length === 1 ? "" : "s"} found. Choose your default above.`
                      : "Model server reachable, but it has no models yet. Pull one first (for Ollama: ollama pull llama3.1:8b), then check again."}
                  </p>
                ) : (
                  <p role="alert">
                    {probe.error} Start Ollama (or your model server) on the
                    Docker host, set MODEL_URL in platform/.env if it runs
                    elsewhere, or use the bundled profile: docker compose
                    --profile ollama up -d with
                    MODEL_URL=http://ollama:11434/v1. You can still create the
                    organization now and fix the model later in Admin → Models.
                  </p>
                ))}
            </div>
          </>
        )}
        <label>
          {setup ? "Administrator email" : "Email"}
          <input type="email" name="email" autoComplete="username" required />
        </label>
        <div>
          <label htmlFor="login-password">Password</label>
          <div className="login-password">
            <input
              id="login-password"
              name="password"
              type={visible ? "text" : "password"}
              autoComplete={setup ? "new-password" : "current-password"}
              aria-describedby="password-length"
              minLength="12"
              required
            />
            <button
              type="button"
              aria-label={visible ? "Hide password" : "Show password"}
              onClick={() => setVisible(!visible)}
            >
              {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </button>
          </div>
          <small id="password-length">At least 12 characters</small>
        </div>
        {error && <span role="alert">{error}</span>}
        <button className="primary">
          {setup ? "Create organization" : "Sign in"}
        </button>
        {sso && !setup && <a href="/api/sso">Sign in with your organization</a>}
      </form>
    </main>
  );
}
function Admin({ user, org, reload, fail, tab = "People", onTabChange }) {
  const switchTab = (name) => onTabChange?.(name);
  const [data, set] = useState(),
    [models, list] = useState([]),
    [usage, setUsage] = useState(null),
    [msg, notice] = useState("");
  const load = () => api("admin").then(set).catch(fail);
  useEffect(() => { notice(""); }, [tab]);
  const loadUsage = () => api("admin/usage").then(setUsage).catch(fail);
  useEffect(() => {
    load();
    loadUsage();
  }, []);
  async function save(path, data) {
    try {
      await api("admin/" + path, data);
      await load();
      await loadUsage();
      await reload();
      notice("Changes saved");
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  }
  return (
    <section className="admin-console">
      <div className="admin-main stack">
          {tab === "Marketplace" && data && (
            <Marketplace api={api} fail={fail} teams={data.teams} team={user.team} />
          )}
          {tab==="Routing"&&data&&<Routing teams={data.teams} user={user} api={api} reload={reload}/>}
          {tab === "Governance" && data && (
            <Governance api={api} org={org} user={user} teams={data.teams} reload={reload} />
          )}
          {tab === "Sessions" && <Sessions api={api} admin />}
          {tab === "Roles & groups" && data && (
            <Access api={api} teams={data.teams} user={user} reload={reload} />
          )}
          {settingsSections.includes(tab) && (
            <SettingsSection teams={data?.teams} key={tab} section={tab} api={api} fail={fail} />
          )}
          <div className="stack" hidden={tab !== "Models"}>
            {tab === "Models" && <Runtime api={api} providers={() => switchTab("Providers")} choose={list} />}
          </div>
          {tab === "MCP tools" && (
            <McpServers api={api} fail={fail} teams={data?.teams || []} />
          )}
          {msg && <span role="status">{msg}</span>}
          <form
            hidden={tab !== "Models"}
            className="stack card"
            onSubmit={(e) => save("models", form(e))}
          >
            <div className="row">
              <h2>Model routing</h2>
              <button
                type="button"
                onClick={() =>
                  api("admin/models")
                    .then((m) => {
                      list(m);
                      notice(
                        m.length +
                          (m.length === 1 ? " model" : " models") +
                          " available",
                      );
                    })
                    .catch(fail)
                }
              >
                Discover models
              </button>
            </div>
            {data?.approvedModels?.length ? (
              <p>
                <strong>Approved chat models</strong> · {data.approvedModels.join(", ")}
                <br />
                Deployment policy blocks other model IDs, including existing routes.
              </p>
            ) : data ? (
              <small>No deployment allowlist configured. Set CHAT_MODEL_ALLOWLIST to restrict model IDs.</small>
            ) : null}
            <datalist id="models">
              {models.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </datalist>
            <div className="grid">
              {["Chat", "Coder", "Security", "Studio", "Bots"].map((k) => (
                <label key={k}>
                  {k}
                  <input
                    list="models"
                    name={k}
                    required={k === "Chat"}
                    defaultValue={org.models[k]}
                    placeholder="Use Chat model"
                  />
                </label>
              ))}
            </div>
            <label>
              Additional Chat models (comma separated)
              <input
                name="choices"
                defaultValue={org.models.choices?.join(", ")}
              />
            </label>
            <div className="row wrap">
            <button className="primary">Save routes</button>
            <button
              type="button"
              onClick={(e) => {
                const model = e.target.form.elements.Chat.value;
                notice("Testing…");
                api("admin/probe", { model })
                  .then((r) => notice(model + " responded in " + r.ms + " ms"))
                  .catch((e) => notice(e.message));
              }}
            >
              Test Chat model
            </button>
            </div>
          </form>
          {data && (
            <>
              <div className="stack" hidden={tab !== "People"}>
                <div className="card people-card">
                  <small>The reviewer role adds access to view and decide other non-admin users’ MCP requests in the same workspace.</small>
                  <div className="row wrap people-head">
                    <h2>Accounts</h2>
                    <small className="right">
                      {data.people.length}{" "}
                      {data.people.length === 1 ? "person" : "people"}
                    </small>
                  </div>
                  <div
                    className="people-table"
                    role="table"
                    aria-label="Accounts"
                  >
                    <div className="people-row people-th" role="row">
                      <span role="columnheader">Account</span>
                      <span role="columnheader">Workspace</span>
                      <span role="columnheader">Role</span>
                      <span role="columnheader">Two-step</span>
                    </div>
                    {data.people.map((p) => (
                      <div className="people-row" role="row" key={p.id}>
                        <span role="cell" className="people-who">
                          <span className="avatar" aria-hidden="true">
                            {p.email[0].toUpperCase()}
                          </span>
                          <span className="people-email">
                            {p.email}
                            {p.id === user.id && <small> · you</small>}
                            {p.platform_admin &&
                              <small> · platform admin</small>}
                          </span>
                        </span>
                        <span role="cell" className="people-team">
                          {p.team}
                        </span>
                        <span role="cell">
                          <select
                            aria-label={"Role for " + p.email}
                            disabled={p.id === user.id}
                            value={p.role}
                            onChange={(e) =>
                              save("user", { id: p.id, role: e.target.value })
                            }
                          >
                            {data.roles.map((r) => (
                              <option key={r} value={r}>{r}</option>
                            ))}
                          </select>
                        </span>
                        {data.platform_admin && p.role === "admin" &&
                          p.id !== user.id && (
                            <label>
                              <input
                                type="checkbox"
                                aria-label={"Platform admin for " + p.email}
                                checked={!!p.platform_admin}
                                onChange={(e) =>
                                  save("user", {
                                    id: p.id,
                                    role: p.role,
                                    platform_admin: e.target.checked,
                                  })
                                }
                              />{" "}
                              Platform
                            </label>
                          )}
                        <span role="cell" className="people-mfa">
                          {p.mfa ? (
                            <small className="admin-status live">On</small>
                          ) : (
                            <small className="admin-status">Off</small>
                          )}
                          {p.mfa && p.id !== user.id && (
                            <button
                              type="button"
                              className="admin-link"
                              onClick={() =>
                                confirm(
                                  "Reset two-step sign-in for " +
                                    p.email +
                                    "? They will be signed out and can set it up again.",
                                ) && save("user/mfa-reset", { id: p.id })
                              }
                            >
                              Reset
                            </button>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="people-forms">
                  <form
                    className="card admin-form-card"
                    onSubmit={(e) => {
                      const f = e.currentTarget;
                      save("user", form(e)).then((ok) => ok && f.reset());
                    }}
                  >
                    <h2>Add account</h2>
                    <div className="admin-form-grid">
                      <label>
                        Email
                        <input
                          name="email"
                          type="email"
                          placeholder="name@example.org"
                          required
                        />
                      </label>
                      <label>
                        Password
                        <input
                          name="password"
                          type="password"
                          minLength="12"
                          autoComplete="new-password"
                          placeholder="Leave blank for SSO"
                        />
                      </label>
                      <label>
                        Workspace
                        <select name="team" defaultValue="General">
                          {data.teams.map((t) => (
                            <option key={t} value={t}>{t}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Role
                        <select name="role" defaultValue="member">
                          {data.roles.map((r) => (
                            <option key={r} value={r}>{r}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <button className="primary">Create account</button>
                  </form>
                  <form
                    className="card admin-form-card"
                    onSubmit={(e) => {
                      const f = e.currentTarget;
                      save("team", form(e)).then((ok) => ok && f.reset());
                    }}
                  >
                    <h2>Workspaces</h2>
                    <div className="team-chips">
                      {data.teams.map((t) => (
                        <span key={t}>{t}</span>
                      ))}
                    </div>
                    <label>
                      New workspace
                      <input
                        required
                        maxLength={60}
                        name="name"
                        placeholder="e.g. Finance"
                      />
                    </label>
                    <button>Create workspace</button>
                  </form>
                </div>
              </div>
              <div className="stack" hidden={tab !== "Usage"}>
                <div className="card stack">
                  <div className="row wrap">
                    <h2>Monthly model usage</h2>
                    <small className="right">{usage?.month || "Loading…"}</small>
                  </div>
                  <div className="table-scroll" tabIndex={0} role="region" aria-label="Monthly model usage">
                    <table className="usage-table">
                      <thead>
                        <tr>
                          <th>Workspace</th>
                          <th className="num">Input</th>
                          <th className="num">Output</th>
                          <th className="num">Used</th>
                          <th className="num">Monthly limit</th>
                          <th>Budget used</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(usage?.teams || []).map((team) => {
                          const used = BigInt(team.used_tokens || 0);
                          const limit = BigInt(team.monthly_tokens || 0);
                          const percent =
                            limit > 0n
                              ? Math.min(100, Number((used * 100n) / limit))
                              : 0;
                          return (
                            <tr key={team.team}>
                              <td><strong>{team.team}</strong></td>
                              <td className="num">{fmtNumber(team.input_tokens || 0)}</td>
                              <td className="num">{fmtNumber(team.output_tokens || 0)}</td>
                              <td className="num">{fmtNumber(Number(used))}</td>
                              <td className="num">{limit > 0n ? fmtNumber(Number(limit)) : "Unlimited"}</td>
                              <td>
                                {limit > 0n ? (
                                  <span className="usage-budget">
                                    <progress value={percent} max="100"
                                      aria-label={team.team + " budget usage"} />
                                    {fmtNumber(percent)}%
                                  </span>
                                ) : "—"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className="usage-split">
                  <div className="card stack">
                    <h2>Usage by model</h2>
                    {(usage?.byModel || []).length === 0 && (
                      <small>No model usage recorded yet.</small>
                    )}
                    {(usage?.byModel || []).map((item) => (
                      <div
                        className="row wrap"
                        key={item.team + item.module + item.model}
                      >
                        <small>
                          {item.team} · {item.module} · {item.model}
                        </small>
                        <small className="right">
                          {fmtNumber(item.total_tokens)} tokens ·{" "}
                          {item.requests} requests
                        </small>
                      </div>
                    ))}
                  </div>
                <form
                  className="card stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    save("budget", form(e));
                  }}
                >
                  <h2>Set workspace monthly token budget</h2>
                  <label>
                    Workspace
                    <select name="team" required>
                      {data.teams.map((team) => (
                        <option key={team} value={team}>{team}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Monthly token limit
                    <input
                      name="monthly_tokens"
                      type="number"
                      min="0"
                      max="1000000000000"
                      step="1"
                      defaultValue="0"
                      required
                    />
                  </label>
                  <small>
                    Set 0 for unlimited. Admission uses a conservative estimate;
                    usage records are marked estimated when your model server
                    does not report token totals.
                  </small>
                  <button className="primary">Save budget</button>
                </form>
                </div>
              </div>
              {tab === "Audit" && <AuditHistory api={api} />}
            </>
          )}
      </div>
    </section>
  );
}
function Workspace({ page, user, org, fail, target: wanted }) {
  const [wsTab, setWsTab] = useState("files");
  const [items, list] = useState([]),
    [selected, choose] = useState(""),
    [threads, history] = useState([]),
    [folders, setFolders] = useState([]),
    [target, setTarget] = useState(null),
    [thread, id] = useState(() => crypto.randomUUID()),
    [turns, show] = useState([]),
    [draft, edit] = useState(""),
    [active, run] = useState(null),
    [pending, update] = useState(""),
    [asked, ask] = useState(""), // the message being answered
    [panel, open] = useState(""),
    [step, setStep] = useState(1);
  const [view, changeView] = useState("Chat");
  const [search, filter] = useState("");
  const [graph, canvas] = useState(null);
  const [automating, automate] = useState(false);
  const [home, goHome] = useState(page === "Studio" || page === "Bots");
  const [trace, progress] = useState([]);
  const [live, setLive] = useState([]);
  const [result, outcome] = useState("");
  const [create, creating] = useState(false);
  const [mode, setMode] = useState("Chat");
  const protectedThread = page === "Chat" && turns.some((t) => t.private_context);
  const privateMode =
    page === "Chat" &&
    (protectedThread ||
      mode === "Documents" ||
      !!(selected && org.workloadRules?.Documents));
  const workload =
    page !== "Chat" ? page : privateMode || selected ? "Documents" : mode;
  const assigned =
    org.workloadRules?.[workload] || (page === "Chat" && org.workloadRules?.Chat);
  const [config, settings] = useState(false);
  const Icon = icons[page];
  const prompt = draft;
  const maskedDraft = maskDraft(draft);
  const [talking, setTalking] = useState(false);
  const [indexStatus, indexed] = useState({});
  const [lang, language] = useState(localStorage.voiceLanguage || "default");
  // Show the active route when an administrator has fixed the model.
  const pickable = ["Chat", "Coder", "Security"].includes(page);
  const choices = [
    ...new Set(
      [org.models[page], org.models.Chat, ...(org.models.choices || [])].filter(
        Boolean,
      ),
    ),
  ].filter(id => (!org.allowedModels?.length || org.allowedModels.includes(id)) &&
    (!org.roleModels?.length || org.roleModels.includes(id)));
  const [model, setModelChoice] = useState(() => {
    const saved = localStorage["model:" + page];
    return pickable && choices.includes(saved)
      ? saved
      : (pickable && choices[0]) || org.models[page] || org.models.Chat;
  });
  const pick = (m) => {
    setModelChoice(m);
    localStorage["model:" + page] = m;
  };
  const [toolOptions, setToolOptions] = useState([]);
  const [chatTools, setChatTools] = useState([]);
  useEffect(()=>{if(privateMode)setChatTools([])},[privateMode]);
  const path = "chat/" + page,
    kind = page === "Chat" ? "Knowledge" : page,
    library = kind === "Knowledge" || kind === "Studio" || kind === "Bots",
    canWrite = user.modules.includes("Studio");
  const bot =
    page === "Bots" || page === "Studio"
      ? items.find((i) => String(i.id) === String(selected)) || null
      : null;
  const load = () =>
    api("library")
      .then((data) => list(data.filter((x) => x.kind === kind && (page==="Knowledge"||!x.expired))))
      .catch(fail);
  const recent = () =>
    Promise.all([api(path), api(path + "/folders")])
      .then(([list, own]) => {
        history(list);
        setFolders(own);
      })
      .catch(fail);
  useEffect(() => {
    if (library) load();
    if (page !== "Knowledge") recent();
    if (page === "Chat")
      api("chat-tools")
        .then((tools) => {
          setToolOptions(tools);
          setChatTools((chosen) =>
            chosen.filter((name) => tools.some((tool) => tool.name === name)),
          );
        })
        .catch(() => setToolOptions([]));
  }, []);
  const current = React.useRef(null);
  useEffect(() => () => current.current?.abort(), []);
  // Size the composer to its text however it changed: typing, Ask Coder
  // drafts, suggestions, or clearing after send. Hooks must stay above the
  // early returns below (library home, Knowledge).
  // Security: the incident the conversation is about, set by "Ask Virgo".
  const [about, setAbout] = useState(null);
  useEffect(() => {
    if (page !== "Security") return;
    const ask = (e) => {
      setAbout(e.detail.incident || null);
      edit(e.detail.text || "");
      requestAnimationFrame(() =>
        document.querySelector(".sc-assistant .composer textarea")?.focus(),
      );
    };
    addEventListener("virgo:ask", ask);
    return () => removeEventListener("virgo:ask", ask);
  }, []);
  const composerBox = useRef(null);
  // Buttons that disappear when pressed (Send, Stop) would take the cursor with
  // them. On touch screens focus would open the keyboard over the answer.
  const keepTyping = () => {
    if (matchMedia("(pointer:fine)").matches)
      requestAnimationFrame(() => composerBox.current?.focus());
  };
  useLayoutEffect(() => {
    const box = composerBox.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = Math.min(box.scrollHeight, 240) + "px";
  }, [prompt, view, home]);
  useEffect(() => {
    const log = document.querySelector(".log");
    if (!log) return;
    const last = log.lastElementChild;
    if (last && turns.length && !pending)
      log.scrollTop = Math.min(
        last.offsetTop,
        log.scrollHeight - log.clientHeight,
      );
    else log.scrollTop = log.scrollHeight;
  }, [turns, pending]);
  useEffect(() => {
    if (!draft) {
      const box = document.querySelector(".composer textarea");
      if (box) box.style.height = "";
    }
  }, [draft]);
  function openThread(t) {
    return api(path + "?thread=" + t.thread)
      .then((data) => {
        reset();
        id(t.thread);
        show(data);
        choose("");
        const prev = data.at(-1)?.model;
        if (pickable && choices.includes(prev)) setModelChoice(prev);
      })
      .catch(fail);
  }
  // Opened from search: a conversation here, or a bot in the library.
  useEffect(() => {
    if (wanted?.item) goHome(true);
    if (!wanted?.thread) return;
    if (active || talking)
      return fail(Error("Stop or finish the current answer, then open the conversation."));
    changeView("Chat");
    openThread(wanted);
  }, [wanted]);
  const organize = (data) =>
    api(path + "/organize", data)
      .then(recent)
      .catch(fail);
  const saveFolder = (data) =>
    api(path + "/folders", data).then(recent).catch(fail);
  // With a name, creates that folder first and files the conversation in it.
  const move = async (t, folder, name) => {
    try {
      const target = name ? (await api(path + "/folders", { name })).id : folder;
      await api(path + "/move", { thread: t.thread, folder: target });
    } catch (e) {
      fail(e);
    }
    recent();
  };
  const conversations = {
    label: page === "Coder" ? "Coder sessions" : "Conversations",
    threads,
    folders,
    current: turns.length ? thread : null,
    busy: !!active || talking,
    select: openThread,
    save: organize,
    saveFolder,
    move,
    startIn: (folder) => {
      reset();
      setTarget(folder.id);
      requestAnimationFrame(() =>
        document.querySelector(".composer textarea")?.focus(),
      );
    },
  };
  // The folder a new conversation will be saved in, until its first answer.
  const targetFolder = !turns.length && folders.find((f) => f.id === target);
  function reset() {
    setTarget(null);
    setMode("Chat");
    progress([]);
    show([]);
    id(crypto.randomUUID());
    open("");
    edit("");
    setAbout(null);
  }
  async function send(e, spoken, controller, onText) {
    e?.preventDefault();
    const prompt = spoken || draft;
    if (!prompt.trim() || active) return;
    const ctrl = controller || new AbortController();
    current.current = ctrl;
    run(ctrl);
    ask(prompt);
    if (!spoken) {
      // The box is free for the next message while this one is answered.
      edit("");
      keepTyping();
    }
    update("");
    progress([]);
    setLive([]);
    setStep(1);
    outcome("Running");
    open("");
    try {
      const stream = await api(
        path,
        {
          prompt,
          thread,
          model,
          resource: selected || null,
          folder: targetFolder?.id,
          mode:page==="Chat"?mode:undefined,
          ...(page === "Chat" && chatTools.length ? { tools: chatTools } : {}),
          ...(page === "Security" && about ? { incident: about.id } : {}),
        },
        ctrl.signal,
      );
      let meta = {},
        answer = "",
        buffer = "",
        done = false;
      for await (const chunk of stream) {
        const lines = (buffer + chunk).split("\n");
        buffer = lines.pop();
        for (const line of lines) {
          const packet = JSON.parse(line);
          if (packet.error) throw Error(packet.error);
          if (packet.node) progress((path) => [...path, packet]);
          if (packet.tool)
            setLive((steps) => [
              ...steps.map((x) => ({ ...x, state: "done" })),
              { label: packet.tool, state: "running" },
            ]);
          if (packet.step) {
            setStep(packet.step);
            meta = {
              model: packet.model,
              private_context:packet.private_context,
              sources: packet.sources,
              tools: packet.tools,
            };
          }
          if (packet.text) {
            answer += packet.text;
            update(answer);
            onText?.(packet.text);
          }
          if (packet.done) done = true;
        }
      }
      if (!done) throw Error("Stream interrupted. Try again.");
      outcome("Completed");
      show([...turns, { prompt, answer, ...meta }]);
      update("");
      recent();
      return answer;
    } catch (e) {
      outcome(ctrl.signal.aborted ? "Stopped" : "Failed");
      if (!spoken) edit((next) => next || prompt); // to try again
      if (!ctrl.signal.aborted) fail(e);
    } finally {
      current.current = null;
      run(null);
    }
  }
  const createForm = (
    <form
      className="stack"
      onSubmit={(e) => {
        const f = e.currentTarget;
        api("library", { kind, ...form(e) })
          .then(() => {
            f.reset();
            creating(false);
            filter("");
            load();
          })
          .catch(fail);
      }}
    >
        <label>
          {kind === "Bots" ? "Name" : "Title"}
          <input
            required
            name="title"
            placeholder={
              kind === "Bots"
                ? "e.g. HR policy helper"
                : kind === "Knowledge"
                  ? "e.g. Incident response policy"
                  : "e.g. Weekly incident report"
            }
            maxLength={120}
            defaultValue={create.title ? create.title + " (copy)" : ""}
          />
        </label>
      <LibraryEditor
        kind={kind}
        fail={fail}
        initial={
          create.body
            ? create.body.startsWith("virgo-flow:1\n")
              ? JSON.parse(create.body.slice(13))
              : create.body
                  .split(/\r?\n---\r?\n/)
                  .map((prompt) => ({ prompt, when: "", otherwise: "" }))
            : undefined
        }
      />{" "}
      <button className="primary">
        {kind === "Studio"
          ? "Save private workflow"
          : kind === "Bots"
            ? "Publish bot"
            : "Publish document"}
      </button>
    </form>
  );
  const manager =
    kind === "Studio" && automating ? (
      <>
        <button onClick={() => automate(false)}>Back to workflows</button>
        <Automation items={items} api={api} fail={fail} />
      </>
    ) : (
      <div className="stack">
        {kind === "Studio" && !create && (
          <button className="primary" onClick={() => canvas(true)}>
            <Workflow />
            Advanced canvas
          </button>
        )}
        {kind === "Studio" && !create && (
          <button onClick={() => automate(true)}>Automations</button>
        )}
        {graph && (
          <Graph
            item={graph === true ? null : graph}
            api={api}
            close={() => canvas(null)}
            saved={() => {
              canvas(null);
              filter("");
              load();
            }}
          />
        )}
        <div className="row wrap">
          <label className="filter">
            <Search />
            <input
              aria-label="Search library"
              type="search"
              placeholder="Search titles"
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
          </label>
          {canWrite && (
            <button className="primary" onClick={() => creating(!create)}>
              {create ? <X /> : <Plus />}
              {create
                ? "Cancel"
                : kind === "Studio"
                  ? "New workflow"
                  : kind === "Bots"
                    ? "New bot"
                    : "Add document"}
            </button>
          )}
        </div>
        {!create &&
          items
            .filter((x) => x.title.toLowerCase().includes(search.toLowerCase()))
            .map((x) => (
              <details className="entry" key={x.id}>
                <summary>
                  <Icon />
                  <strong>{x.title}</strong>
                  <small className="right">
                    {kind === "Studio"
                      ? "Private"
                      : AUDIENCE_LABEL[x.audience] || x.audience}
                  </small>
                  <ChevronRight />
                </summary>
                {kind === "Studio" && x.body.startsWith(graphPrefix) ? (
                  <button onClick={() => canvas(x)}>
                    Open canvas · v{x.revision}
                  </button>
                ) : kind === "Studio" && x.body.startsWith("virgo-flow:1\n") ? (
                  <ol>
                    {JSON.parse(x.body.slice(13)).map((s, i) => (
                      <li key={i}>
                        {s.when.trim()
                          ? "If contains “" +
                            s.when +
                            "” → " +
                            s.prompt +
                            " · Otherwise → " +
                            s.otherwise
                          : s.prompt}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <pre>{x.body}</pre>
                )}
                {kind === "Studio" && (
                  <div className="row wrap">
                    {!x.body.startsWith(graphPrefix) && (
                      <button onClick={() => creating(x)}>Edit a copy</button>
                    )}
                    <button
                      className="primary"
                      disabled={!!active}
                      onClick={() => {
                        choose(String(x.id));
                        reset();
                        open("");
                      }}
                    >
                      Use workflow
                    </button>
                  </div>
                )}
                {kind === "Knowledge" &&
                  org.semantic &&
                  canWrite &&
                  (x.author === user.id || user.role === "admin") && (
                    <button
                      onClick={() =>
                        api("library/index", { id: x.id })
                          .then((r) =>
                            indexed((v) => ({
                              ...v,
                              [x.id]: r.count + " passages indexed",
                            })),
                          )
                          .catch(fail)
                      }
                    >
                      {indexStatus[x.id] || "Index for semantic search"}
                    </button>
                  )}
                {canWrite &&
                  (x.author === user.id || user.role === "admin") && (
                    <button
                      onClick={() =>
                        confirm("Remove " + x.title + "?") &&
                        api("library", { id: x.id, kind })
                          .then(() => {
                            choose("");
                            load();
                          })
                          .catch(fail)
                      }
                    >
                      Remove
                    </button>
                  )}
              </details>
            ))}
        {!create &&
          !items.some((x) =>
            x.title.toLowerCase().includes(search.toLowerCase()),
          ) && (
            <p>{items.length ? "No matching titles." : "No entries yet."}</p>
          )}
        {canWrite && create && createForm}
      </div>
    );
  const libraryPage =
    page === "Studio" || page === "Bots" || page === "Knowledge";
  const graphView = graph && (
    <Graph
      item={graph === true ? null : graph}
      api={api}
      close={() => canvas(null)}
      saved={() => {
        canvas(null);
        filter("");
        load();
      }}
    />
  );
  if (libraryPage && (home || page === "Knowledge")) {
    if (kind === "Studio" && automating)
      return (
        <section className="build">
          <div className="page-head build-head">
            <button className="crumb" onClick={() => automate(false)}>
              <ArrowLeft /> Studio
            </button>
            <h1>Automations</h1>
          </div>
          <div className="card">
            <Automation items={items} api={api} fail={fail} />
          </div>
        </section>
      );
    return (
      <>
        <Library
          wanted={wanted}
          reload={load}
          api={api}
          kind={kind}
          Icon={Icon}
          items={items}
          user={user}
          canWrite={canWrite}
          graphPrefix={graphPrefix}
          busy={!!active}
          indexStatus={indexStatus}
          semantic={org.semantic}
          onCreate={() => creating(true)}
          onTemplate={async (template) => {
            try {
              await api("library", {
                kind,
                title: template.title,
                body: template.body,
                audience: template.audience || "all",
              });
              filter("");
              await load();
            } catch (e) {
              fail(e);
              throw e;
            }
          }}
          onCanvas={kind === "Studio" ? (x) => canvas(x) : null}
          onAutomations={kind === "Studio" ? () => automate(true) : null}
          onRun={(x) => {
            choose(String(x.id));
            reset();
            goHome(false);
            keepTyping();
          }}
          onCopy={(x) => creating(x)}
          onRemove={(x) =>
            confirm("Remove " + x.title + "?") &&
            api("library", { id: x.id, kind })
              .then(() => {
                choose("");
                load();
              })
              .catch(fail)
          }
          onIndex={(x) =>
            api("library/index", { id: x.id })
              .then((r) =>
                indexed((v) => ({
                  ...v,
                  [x.id]: r.count + " passages indexed",
                })),
              )
              .catch(fail)
          }
        />
        {graphView}
        {canWrite && create && (
          <Sheet
            wide
            title={
              create.title
                ? "Edit a copy of " + create.title
                : kind === "Studio"
                  ? "New workflow"
                  : kind === "Bots"
                    ? "New bot"
                    : "Add document"
            }
            close={() => creating(false)}
          >
            {createForm}
          </Sheet>
        )}
      </>
    );
  }
  if (page === "Knowledge")
    return (
      <section className="stack">
        <div className="page-head">
          <h1>Shared knowledge</h1>
          <p>Select a document or search accessible passages in Chat.</p>
        </div>
        <div className="card">{manager}</div>
      </section>
    );
  const sidebar = page === "Chat" || page === "Coder";
  const empty = !turns.length && !active && !panel;
  const focusComposer = () =>
    requestAnimationFrame(() =>
      document.querySelector(".composer textarea")?.focus(),
    );
  return (
    <section
      className={
        "conversation area-" +
        page +
        (panel ? " panel-open" : "") +
        (sidebar ? " has-threads" : "")
      }
    >
      {page === "Coder" && (
        <nav className="tabs coding" aria-label="Coder views">
          {["Chat", "Code"].map((v) => (
            <button
              key={v}
              aria-pressed={view === v}
              onClick={() => changeView(v)}
            >
              {v}
            </button>
          ))}
        </nav>
      )}
      <div className={"desk " + (view === "Code" ? "coding-active" : "")}>
        {sidebar && (
          <ThreadList
            {...conversations}
            create={() => {
              reset();
              focusComposer();
            }}
          />
        )}
        <div className={"thread" + (empty ? " is-empty" : "")}>
          <div className="row tools">
            {(page === "Studio" || page === "Bots") && (
              <button
                className="crumb"
                disabled={!!active || talking}
                onClick={() => {
                  goHome(true);
                  open("");
                  load();
                }}
              >
                <ArrowLeft /> {page}
              </button>
            )}
            <button
              disabled={!!active || talking}
              className="right"
              aria-label="History"
              onClick={() => open(panel === "history" ? "" : "history")}
            >
              <History />
            </button>
            <button
              className="tools-new"
              disabled={!!active || talking}
              onClick={reset}
            >
              <Plus />
              New
            </button>
            {turns.length > 0 && (
              <button
                disabled={!!active || talking}
                aria-label="Delete thread"
                onClick={() =>
                  confirm("Delete this conversation?") &&
                  api(path + "/clear", { thread })
                    .then(() => {
                      reset();
                      recent();
                    })
                    .catch(fail)
                }
              >
                <Trash2 />
              </button>
            )}
          </div>
          {library && (page !== "Chat" || config) && (
            <div className="row picker">
              {page === "Chat" && (
                <span className="picker-label">Answer from</span>
              )}
              <select
                aria-label={kind}
                disabled={!!active || talking}
                value={selected}
                onChange={(e) => {
                  choose(e.target.value);
                  if (page !== "Chat") reset();
                  else settings(false);
                }}
              >
                <option value="">
                  {page === "Chat"
                    ? "No document"
                    : items.length
                      ? kind === "Studio"
                        ? "Select a workflow"
                        : "Select an assistant"
                      : kind === "Studio"
                        ? "No workflows yet"
                        : "No assistants yet"}
                </option>
                {page === "Chat" && (
                  <option value="auto">Search shared knowledge</option>
                )}
                {page === "Chat" && org.semantic && (
                  <option value="semantic">
                    Hybrid search · keywords and vectors
                  </option>
                )}
                {items.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.title}
                  </option>
                ))}
              </select>
              {page !== "Chat" && canWrite && (
                <button
                  disabled={!!active || talking}
                  onClick={() => open(panel === "edit" ? "" : "edit")}
                >
                  Manage
                </button>
              )}
            </div>
          )}
          {["Coder", "Security"].includes(page) && (
            <div className="row wrap">
              {user.feeds
                .filter((k) =>
                  page === "Coder" ? k === "Repository" : k !== "Repository",
                )
                .map((k) => (
                  <button
                    disabled={!!active || talking}
                    key={k}
                    onClick={() => {
                      if (
                        !prompt ||
                        confirm("Replace your draft with imported text?")
                      )
                        api("feed/" + k)
                          .then((x) => edit(x.text))
                          .catch(fail);
                    }}
                  >
                    Import {k}
                  </button>
                ))}
            </div>
          )}
          {page === "Chat" && config && (
            <div className="row picker">
              <span className="picker-label">Routing</span>
              <select
                aria-label="Chat routing"
                value={privateMode ? "Documents" : mode}
                disabled={!!active || protectedThread || talking || !!(selected && org.workloadRules?.Documents)}
                onChange={(e) => setMode(e.target.value)}
              >
                <option value="Chat">Standard</option>
                {org.workloadRules?.Reasoning && <option value="Reasoning" disabled={!!selected}>Complex reasoning</option>}
                <option value="Documents">Private documents</option>
              </select>
            </div>
          )}
          {privateMode && config && (
            <small>Private inference only. Tools and voice are off. Start a new chat to leave a protected thread.</small>
          )}
          {page === "Chat" && !privateMode && config && !!toolOptions.length && (
            <fieldset className="chat-tools" disabled={!!active || talking}>
              <legend>Tools</legend>
              {toolOptions.map((tool) => (
                <label
                  key={tool.name}
                  className="check"
                  title={tool.description}
                >
                  <input
                    type="checkbox"
                    checked={chatTools.includes(tool.name)}
                    onChange={(e) =>
                      setChatTools(
                        e.target.checked
                          ? [...chatTools, tool.name]
                          : chatTools.filter((name) => name !== tool.name),
                      )
                    }
                  />
                  {tool.name}
                  {tool.effect === "write" ? " · can change data" : ""}
                </label>
              ))}
              <small className="muted">
                Approved by your administrator. Tools that need a person to
                review each call are available in Agents.
              </small>
            </fieldset>
          )}
          {page === "Chat" && !privateMode && (org.stt || org.tts) && (
            <div className="row voice-options">
              <select
                hidden={!config}
                value={lang}
                disabled={talking || !!active}
                onChange={(e) => {
                  language(e.target.value);
                  localStorage.voiceLanguage = e.target.value;
                }}
                aria-label="Voice language"
              >
                <option value="default">Server voice</option>
                <option value="auto">Auto</option>
                <option value="km">ខ្មែរ</option>
                <option value="en">English</option>
              </select>
            </div>
          )}
          {panel && (
            <div className="card stack panel">
              <div className="row">
                <strong>
                  {panel === "history"
                    ? "Conversation history"
                    : kind === "Studio"
                      ? "Workflow studio"
                      : "Manage assistants"}
                </strong>
                <button
                  className="right"
                  aria-label="Close panel"
                  onClick={() => open("")}
                >
                  <X />
                </button>
              </div>
              {panel === "edit" ? (
                manager
              ) : (
                <div className="history-list">
                  <Conversations {...conversations} />
                </div>
              )}
            </div>
          )}
          <div className="log">
            {!turns.length && !active && !panel && (
              <div className="welcome">
                <Icon className="module-icon" />
                {React.createElement(page === "Security" ? "h2" : "h1", null,
                  page === "Chat"
                    ? (new Date().getHours() < 12
                        ? "Good morning"
                        : new Date().getHours() < 18
                          ? "Good afternoon"
                          : "Good evening") +
                      ", " +
                      user.email
                        .split("@")[0]
                        .replace(/[._-]+/g, " ")
                        .replace(/\b\w/g, (c) => c.toUpperCase())
                    : bot
                      ? bot.title
                      : tips[page])}
                <p>
                  {library && page !== "Chat" && !items.length
                    ? canWrite
                      ? "Select Manage to create the first one."
                      : "None have been shared with you yet."
                    : page === "Studio" && bot
                      ? (({ type, detail, excerpt }) =>
                          (type === "Canvas"
                            ? "Canvas workflow, " + excerpt
                            : "Workflow with " + detail) +
                          ". Type or attach the input and Virgo runs every step.")(
                          describe("Studio", bot, graphPrefix),
                        )
                      : page === "Bots" && bot
                        ? bot.body.replace(/\s+/g, " ").slice(0, 160) +
                          (bot.body.length > 160 ? "…" : "")
                        : page === "Security"
                          ? "Virgo can see your incident queue. Ask a question, or open an incident and choose Ask Virgo."
                          : page === "Coder"
                            ? "Attach a source file for a text review."
                            : "Conversations are saved to your account."}
                </p>
                {targetFolder && (
                  <p className="folder-target">
                    <Folder aria-hidden="true" />
                    <span>
                      New {page === "Coder" ? "session" : "chat"} in{" "}
                      <strong>{targetFolder.name}</strong>
                    </span>
                    <button
                      aria-label="Do not save in this folder"
                      onClick={() => setTarget(null)}
                    >
                      <X />
                    </button>
                  </p>
                )}
              </div>
            )}
            {turns.map((t, i) => (
              <article key={i} className="turn">
                <pre className="bubble">{t.prompt}</pre>
                <div className="turn-ai">
                  <span className="avatar" aria-hidden="true">
                    <Sparkles />
                  </span>
                  <div className="turn-body">
                    <Steps
                      items={(t.tools || []).map((x) => ({
                        label: x.tool,
                        state: x.ok ? "done" : "failed",
                      }))}
                    />
                    <Answer
                      preview={page === "Coder"}
                      turn={t}
                      edit={(text) => {
                        edit(text);
                        focusComposer();
                      }}
                      fail={fail}
                    />
                    {page === "Chat" && org.tts && t.answer.length <= 4096 && (
                      <Voice
                        language={lang}
                        key={thread + lang}
                        text={t.answer}
                        fail={fail}
                      />
                    )}
                  </div>
                </div>
              </article>
            ))}
            {active && (
              <article className="turn" aria-busy="true">
                <pre className="bubble">{asked}</pre>
                <div className="turn-ai">
                  <span className="avatar" aria-hidden="true">
                    <Sparkles />
                  </span>
                  <div className="turn-body">
                    <Steps items={live} />
                    {pending ? (
                      <pre className="streaming">{pending}</pre>
                    ) : (
                      <Typing label={"Working · step " + step} />
                    )}
                  </div>
                </div>
              </article>
            )}
          </div>
          {page === "Studio" && !panel && trace.length > 0 && (
            <div className="vg-trace" aria-live="polite">
              {trace.map((t, i) => (
                <span key={i}>
                  {t.node} {t.detail}
                </span>
              ))}
              <strong>{result}</strong>
            </div>
          )}
          <form className="card composer" onSubmit={send}>
            {draft !== maskedDraft && (
              <div className="row wrap" role="status">
                <small>Possible credential in draft. Review before sending.</small>
                <button type="button" disabled={talking}
                  onClick={() => { edit(maskedDraft); composerBox.current?.focus(); }}>
                  Mask credentials
                </button>
              </div>
            )}
            <textarea
              disabled={talking}
              rows="1"
              aria-label="Message"
              ref={composerBox}
              placeholder={"Message Virgo " + page}
              value={prompt}
              maxLength="32000"
              onChange={(e) => edit(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  matchMedia("(pointer:fine)").matches
                ) {
                  e.preventDefault();
                  e.currentTarget.form.requestSubmit();
                }
              }}
            />
            <div className="row">
              <label className="attach" title="Attach a file">
                <Paperclip />
                <span className="sr-only">Attach</span>
                <input
                  type="file"
                  disabled={!!active || talking}
                  onChange={async (e) => {
                    const f = e.target.files[0];
                    if (!f) return;
                    try {
                      const text = await extract(f, 31999 - prompt.length);
                      if(page==="Chat"&&org.workloadRules?.Documents)setMode("Documents");
                      edit(prompt + "\n" + text);
                      keepTyping();
                    } catch (err) {
                      fail(err);
                    }
                    e.target.value = "";
                  }}
                />
              </label>
              {page === "Chat" && (
                <button
                  type="button"
                  className="composer-icon"
                  aria-label="Sources and tools"
                  title="Sources and tools"
                  aria-expanded={config}
                  onClick={() => settings(!config)}
                >
                  <SlidersHorizontal />
                </button>
              )}
              {page === "Chat" && !!chatTools.length && (
                <button
                  type="button"
                  className="composer-chip tools-on"
                  aria-label={"Tools on: " + chatTools.join(", ")}
                  onClick={() => settings(!config)}
                >
                  <Wrench /> {chatTools.length}
                </button>
              )}
              {page === "Chat" && selected && !config && (
                <button
                  type="button"
                  className="composer-chip context"
                  onClick={() => settings(true)}
                >
                  <FileText />
                  <span>
                    {items.find((i) => String(i.id) === selected)?.title ||
                      "Knowledge search"}
                  </span>
                </button>
              )}
              {page === "Security" && about && (
                <button
                  type="button"
                  className="composer-chip context"
                  title="Stop including this incident's evidence"
                  onClick={() => setAbout(null)}
                >
                  <ShieldAlert />
                  <span>
                    #{about.id} {about.title}
                  </span>
                  <X />
                </button>
              )}
              {page === "Chat" && !privateMode && org.stt && !active && !talking && (
                <Voice
                  language={lang}
                  key={thread + lang}
                  edit={edit}
                  fail={fail}
                />
              )}
              {page === "Chat" && !privateMode && org.stt && org.tts && (
                <Conversation
                  language={lang}
                  key={thread}
                  send={send}
                  setTalking={setTalking}
                  disabled={!!active || !!prompt || !!panel}
                  fail={fail}
                />
              )}
              {assigned || privateMode ? (
                <small className="composer-model right" title="Workspace routing">
                  {privateMode ? "Private · " : ""}{assigned || model}
                </small>
              ) : pickable && choices.length > 1 ? (
                <select
                  className="composer-model right"
                  aria-label="Model"
                  title="Model"
                  disabled={!!active || talking}
                  value={model}
                  onChange={(e) => pick(e.target.value)}
                >
                  {choices.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              ) : (
                <small className="composer-model right">{pickable && !choices.length ? "No approved model" : model}</small>
              )}
              {active && !talking ? (
                <button
                  key="stop"
                  type="button"
                  aria-label="Stop"
                  className="primary send"
                  onClick={() => {
                    active.abort();
                    keepTyping();
                  }}
                >
                  <Square />
                </button>
              ) : (
                <button
                  key="send"
                  className="primary send"
                  aria-label="Send"
                  disabled={
                    talking ||
                    !prompt.trim() ||
                    (["Bots", "Studio"].includes(page) && !selected)
                  }
                >
                  <ArrowUp />
                </button>
              )}
            </div>
          </form>
          {empty && (
            <Suggestions
              page={page}
              use={(text) => {
                edit(text);
                focusComposer();
              }}
            />
          )}
          <small className="composer-hint">
            Enter to send · Shift + Enter for a new line · Virgo can make
            mistakes, so check important answers.
          </small>
        </div>
        {page === "Coder" && (
          <div className="workbench">
            <div className="row">
              <CodeXml />
              <h2>Workspace</h2>
            </div>{" "}
            <nav className="ws-tabs" aria-label="Workspace views">
              {[
                ["files", "Files"],
                ["tests", "Test runner"],
                ...(user.project ? [["repo", "Project files"]] : []),
              ].map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={wsTab === k}
                  onClick={() => setWsTab(k)}
                >
                  {label}
                </button>
              ))}
            </nav>
            {wsTab === "files" && (
              <CodeWorkspace
                api={api}
                fail={fail}
                active={active}
                edit={(text) => {
                  edit(text);
                  changeView("Chat");
                  focusComposer();
                }}
              />
            )}
            {wsTab === "tests" && (
              <Playground
                active={active}
                draft={draft}
                edit={(text) => {
                  edit(text);
                  changeView("Chat");
                }}
              />
            )}
            {wsTab === "repo" && user.project && (
              <Repository
                info={user.project}
                api={api}
                edit={(text) => {
                  edit(text);
                  changeView("Chat");
                }}
                draft={draft}
                fail={fail}
              />
            )}
          </div>
        )}
      </div>
    </section>
  );
}
function App() {
  const [deskDraft, setDeskDraft] = useState(null);
  const [state, set] = useState(),
    [expanded, expand] = useState("Overview"),
    [help, explain] = useState(false),
    [feature, setFeature] = useState(() => featureById("overview")),
    [favorites, setFavorites] = useState(() => storedNavIds("virgo.nav.favorites")),
    [recent, setRecent] = useState(() => storedNavIds("virgo.nav.recent")),
    page = feature.page,
    [incidentId, selectIncident] = useState(null),
    [collapsed, compact] = useState(
      () => matchMedia("(max-width: 1100px)").matches,
    ),
    [drawer, open] = useState(false),
    [error, warn] = useState(""),
    [dark, theme] = useState(localStorage.theme === "dark"),
    [locale, setLocale] = useState(() =>
      detectLocale(localStorage.getItem(LOCALE_STORAGE_KEY), navigator.language),
    ),
    [account, setAccount] = useState(false),
    [accountLocale, setAccountLocale] = useState(null),
    [localeSaving, setLocaleSaving] = useState(false),
    [localeStatus, setLocaleStatus] = useState(""),
    [palette, setPalette] = useState(false),
    [query, setQuery] = useState(""),
    // The conversation, document or bot to show, chosen in search.
    [target, setTarget] = useState(null),
    [visit, setVisit] = useState(0);
  const drawerRef = useRef(null);
  const suppressLocaleStore = useRef(false);
  const mainRef = useRef(null);
  const t = (key, params) => translate(locale, key, params);
  // Synchronous: children render after this body, so their dates/numbers
  // must already see the new locale (an effect would lag one render).
  setFormatLocale(locale);
  useLayoutEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dataset.locale = locale;
    if (suppressLocaleStore.current) suppressLocaleStore.current = false;
    else localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    setFormatLocale(locale);
  }, [locale]);
  // Deep Khmer: localize feature-page headings/actions/forms/status/empty/
  // error copy already rendered by feature components (catalog + fallback).
  useEffect(() => localizeDom(mainRef.current, locale), [locale, state?.user?.id]);
  useEffect(() => {
    const narrow = matchMedia("(max-width: 1100px)");
    const phone = matchMedia("(max-width: 760px)");
    const resize = () => compact(narrow.matches);
    const closeDrawer = () => open(false);
    narrow.addEventListener("change", resize);
    phone.addEventListener("change", closeDrawer);
    return () => {
      narrow.removeEventListener("change", resize);
      phone.removeEventListener("change", closeDrawer);
    };
  }, []);
  useEffect(() => {
    document.title = feature.id === "overview"
      ? "Virgo AI"
      : `${featureLabel(locale, feature)} · ${workflowLabel(locale, feature.workflow)} · Virgo AI`;
  }, [feature, locale]);
  const fail = (e) => warn(e.message);
  const reload = () => api("state").then((next) => {
    if (next?.locale?.locale) setLocale(next.locale.locale);
    set(next);
  });
  // Account language sync: a saved preference wins after sign-in on any
  // device; without one this browser's choice stands.
  useEffect(() => {
    if (!state?.user) { setAccountLocale(null); return; }
    const saved = state.locale?.locale || null;
    setAccountLocale(saved);
    if (saved) setLocale(saved);
  }, [state?.user?.id, state?.user?.team, state?.locale?.locale]);
  async function changeLocale(code) {
    setLocale(code);
    setLocaleStatus("");
    if (!state?.user) return; // signed out: browser choice only
    setLocaleSaving(true);
    try {
      const r = await api("account/locale", { locale: code });
      setAccountLocale(r.locale);
      setLocaleStatus(translate(code, "profile.languageSaved"));
    } catch (e) {
      warn(translate(code, "profile.languageFailed", { error: e.message }));
    } finally { setLocaleSaving(false); }
  }
  async function useBrowserLocale() {
    setLocaleSaving(true);
    setLocaleStatus("");
    try {
      const r = await api("account/locale", { locale: null });
      setAccountLocale(r.locale);
      localStorage.removeItem(LOCALE_STORAGE_KEY);
      suppressLocaleStore.current = true;
      setLocale(detectLocale(null, navigator.language));
    } catch (e) {
      warn(t("profile.languageFailed", { error: e.message }));
    } finally { setLocaleSaving(false); }
  }
  useEffect(() => {
    reload().catch(fail);
  }, []);
  // Canonical workflow links (#Observe/uptime) and legacy page links
  // (#Security, #Operations, #Service Desk/12) both resolve here.
  useEffect(() => {
    if (!state?.user) return;
    const follow = () => {
      const next = resolveHash(location.hash);
      if (!next.module || state.user.modules.includes(next.module))
        goFeature(next, { push: false });
    };
    follow();
    addEventListener("hashchange", follow);
    return () => removeEventListener("hashchange", follow);
  }, [state?.user?.id]);
  useEffect(() => {
    const onKey = (e) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setQuery(""); setPalette((v) => !v); }
      else if (e.key === "Escape") setPalette(false);
      else if (!typing && e.key === "?") { e.preventDefault(); setQuery(""); setPalette(true); }
    };
    const onSearch = (e) => { setQuery(e.detail || ""); setPalette(true); };
    addEventListener("keydown", onKey);
    addEventListener("virgo:search", onSearch);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("virgo:search", onSearch);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.theme = document.documentElement.dataset.theme;
  }, [dark]);
  // The phone drawer covers the page, so give it what the native <Sheet> dialog
  // gets for free: Escape closes it, focus moves inside and returns to the opener.
  useEffect(() => {
    if (!drawer || !matchMedia("(max-width: 760px)").matches) return;
    const opener = document.activeElement;
    const controls = () => [
      ...(drawerRef.current?.querySelectorAll("button:not([disabled])") || []),
    ];
    controls()[0]?.focus();
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        open(false);
        return;
      }
      if (e.key !== "Tab") return;
      const list = controls();
      if (!list.length) return;
      const first = list[0],
        last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, [drawer]);
  function remember(id) {
    setRecent((ids) => {
      const next = [id, ...ids.filter((x) => x !== id)].slice(0, 8);
      localStorage.setItem("virgo.nav.recent", JSON.stringify(next));
      return next;
    });
  }
  function toggleFavorite(id) {
    setFavorites((ids) => {
      const pins = cleanNavIds(ids, state.user.modules);
      const next = pins.includes(id) ? pins.filter((x) => x !== id) : [id, ...pins].slice(0, 8);
      localStorage.setItem("virgo.nav.favorites", JSON.stringify(next));
      return next;
    });
  }
  function goFeature(next, { draft = null, push = true } = {}) {
    if (!next) return;
    next = primaryFeature(next);
    expand(next.workflow);
    explain(false);
    setDeskDraft(next.page === "Agents" ? draft : null);
    selectIncident(null);
    setTarget(null);
    document.querySelector("main")?.scrollTo(0, 0);
    setFeature(next);
    remember(next.id);
    const hash = featureHash(next);
    if (push && location.hash !== hash) {
      if (next.id === "service-desk" && feature.id === next.id) location.hash = hash;
      else history.pushState(null, "", hash);
    }
    else if (!push && !location.hash.startsWith("#Service%20Desk/") && location.hash !== hash)
      history.replaceState(null, "", hash);
    open(false);
    warn("");
  }
  // Legacy callers still navigate by page name.
  function go(k, draft = null) {
    goFeature(featureForPage(k) || featureById("overview"), { draft });
  }
  function openResult(r) {
    if (r.page === "Service Desk") {
      const link = deskHash(r.id);
      if (location.hash === link) dispatchEvent(new HashChangeEvent("hashchange"));
      else location.hash = link;
      return;
    }
    goFeature(r.type === "Incidents" ? featureById("incidents") : featureForPage(r.page));
    if (r.page === "Approvals") return setVisit((n) => n + 1);
    if (r.type === "Incidents") selectIncident({ id: r.id });
    else setTarget(r.thread ? { thread: r.thread } : { item: r.id });
  }
  if (!state)
    return (
      <main className="boot" role={error ? "alert" : "status"}>
        <Brand />
        <p>{error || t("boot.opening")}</p>
        {error && (
          <button className="primary" onClick={() => location.reload()}>
            {t("boot.tryAgain")}
          </button>
        )}
      </main>
    );
  if (!state.user) return <Login {...state} reload={reload} locale={locale} setLocale={setLocale} t={t} />;
  if (state.user.mfaSetupRequired)
    return (
      <main className="login">
        <div className="card stack">
          <LanguageSwitch locale={locale} setLocale={changeLocale} t={t} />
          <Brand />
          <h1>{t("auth.setupTwoStep")}</h1>
          <TwoStep api={api} fail={fail} onChange={reload} forced />
          {error && <span role="alert">{error}</span>}
          <button
            className="link-button"
            onClick={() => api("logout", {}).then(() => location.reload())}
          >
            {t("nav.signOut")}
          </button>
        </div>
      </main>
    );
  const props = { ...state, page, go, reload, fail, target, locale, t };
  const modules = state.user.modules;
  const headerIsTitle = ["Admin", "Operations", "Security"].includes(page);
  const pins = cleanNavIds(favorites, modules);
  const favoriteFeatures = pins.map(featureById).filter((item) => item.workflow !== expanded);
  const recentIds = cleanNavIds(recent, modules).filter((id) => id !== feature.id);
  const palettePages = [
    ...recentIds.map(featureById),
    ...visibleFeatures(modules).filter((item) => !recentIds.includes(item.id)),
  ];
  const featureRow = (item, compactRow = false) => (
    <div className="nav-feature" key={item.id}>
      <button
        title={`${workflowLabel(locale, item.workflow)} · ${featureLabel(locale, item)}`}
        aria-current={feature.id === item.id ? "page" : undefined}
        onClick={() => goFeature(item)}
      >
        <span>{compactRow && item.workflow !== item.label ? `${workflowLabel(locale, item.workflow)} · ${featureLabel(locale, item)}` : featureLabel(locale, item)}</span>
      </button>
      <button
        className={"nav-star" + (pins.includes(item.id) ? " active" : "")}
        aria-label={t(pins.includes(item.id) ? "nav.removeFavorite" : "nav.favorite", { label: featureLabel(locale, item) })}
        aria-pressed={pins.includes(item.id)}
        onClick={() => toggleFavorite(item.id)}
      >
        <Star />
      </button>
    </div>
  );
  return (
    <div className={collapsed ? "shell collapsed" : "shell"}>
      <a
        className="skip-link"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          mainRef.current?.focus();
          mainRef.current?.scrollTo(0, 0);
        }}
      >
        {t("nav.skipToContent")}
      </a>
      {drawer && (
        <button
          aria-label={t("nav.closeMenu")}
          className="veil"
          onClick={() => open(false)}
        />
      )}
      <aside ref={drawerRef} className={drawer ? "visible" : ""}
        aria-label={t("nav.primary")}>
        <Brand />
        <small>
          {state.org.name} · {state.user.team}
        </small>
        <nav className="side-nav workflow-nav" aria-label={t("nav.workflows")}>
          {favoriteFeatures.length > 0 && (
            <div className="nav-shortcuts" role="group" aria-label={t("nav.favorites")}>
              <span className="side-label"><Star /> {t("nav.favorites")}</span>
              {favoriteFeatures.map((item) => featureRow(item, true))}
            </div>
          )}
          {WORKFLOWS.map(([name, description]) => {
            const items = workflowFeatures(name, modules);
            if (!items.length) return null;
            const Icon = workflowIcons[name];
            const active = feature.workflow === name;
            const multiple = items.length > 1;
            const shown = multiple && expanded === name && (!collapsed || drawer);
            return (
              <div key={name} className={"workflow-group" + (active ? " active" : "")}
                role="group" aria-label={workflowLabel(locale, name)}>
                <button
                  className="workflow-button"
                  title={`${workflowLabel(locale, name)} — ${workflowDescription(locale, name, description)}`}
                  aria-label={workflowLabel(locale, name)}
                  aria-current={active && !shown ? "page" : undefined}
                  aria-expanded={multiple ? shown : undefined}
                  onClick={() => {
                    if (!multiple) return goFeature(items[0]);
                    if (!drawer && collapsed) compact(false);
                    expand(shown ? null : name);
                  }}
                >
                  <Icon />
                  <span>{workflowLabel(locale, name)}</span>
                  {multiple && <ChevronRight className="workflow-chevron" />}
                </button>
                {shown && (
                  <div className="workflow-features">
                    {items.map((item) => featureRow(item))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <button
          className="account"
          title={t("nav.account")}
          onClick={() => (setAccount(true), open(false))}
        >
          <span className="avatar" aria-hidden="true">
            {state.user.email[0].toUpperCase()}
          </span>
          <span className="account-text">
            <strong>{state.user.email}</strong>
            <small>
              {state.user.role}
              {state.user.mfa && " · " + t("nav.twoStepOn")}
            </small>
          </span>
        </button>
        <button
          aria-label={t("nav.signOut")}
          onClick={() =>
            api("logout", {})
              .then(() => location.reload())
              .catch(fail)
          }
        >
          <LogOut /> <span>{t("nav.signOut")}</span>
        </button>
      </aside>
      {account && (
        <Sheet
          title={t("nav.accountTitle")}
          close={() => setAccount(false)}
        >
          <LanguageSetting locale={locale} accountLocale={accountLocale}
            saving={localeSaving} status={localeStatus}
            onChoose={changeLocale} onBrowserDefault={useBrowserLocale} t={t} />
          <TwoStep api={api} fail={fail} onChange={reload} />
          <Lazy><Sessions api={api} /></Lazy>
        </Sheet>
      )}
      <main ref={mainRef} id="main-content" tabIndex={-1}
        aria-label={featureLabel(locale, feature)}>
        <header className="row">
          <button
            className="mobile"
            aria-label={t("nav.openMenu")}
            onClick={() => open(true)}
          >
            <Menu />
          </button>
          <button
            className="collapse"
            aria-label={t("nav.toggleSidebar")}
            onClick={() => compact(!collapsed)}
          >
            <PanelLeft />
          </button>
          <span className="crumbs" data-no-localize>
            {feature.id !== "overview" && <span>{workflowLabel(locale, feature.workflow)}</span>}
            <strong>{featureLabel(locale, feature)}</strong>
          </span>
          {feature.id !== "overview" && !headerIsTitle && (
            <button className="feature-info" title={t("feature.about")}
              aria-label={t("feature.about")} aria-expanded={help}
              onClick={() => explain(!help)}><Info size={16} /></button>
          )}
          <button className="palette-trigger right" onClick={() => { setQuery(""); setPalette(true); }} aria-label={t("nav.searchOrJump")}>
            <Search /> <span>{t("nav.searchOrJump")}</span> <kbd>{navigator.platform.includes("Mac") ? "⌘K" : "Ctrl K"}</kbd>
          </button>
          <LanguageSwitch locale={locale} setLocale={changeLocale} t={t} />
          <Notices user={state.user} api={api} openResult={openResult} />
          <button
            className=""
            aria-label={t("theme.toggle")}
            onClick={() => theme(!dark)}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
        </header>
        {error && (
          <div role="alert">
            <button onClick={() => warn("")}>
              {error}
              <X />
            </button>
          </div>
        )}
        {headerIsTitle && (
          <div className="page-title">
            <div data-no-localize>
              <h1>{featureLabel(locale, feature)}</h1>
              <p>{featureDescription(locale, feature)}</p>
            </div>
            <div id="page-actions" />
          </div>
        )}
        {help && !headerIsTitle && (
          <div className="feature-help" data-no-localize>
            {featureDescription(locale, feature)}
          </div>
        )}
        <Lazy>
        {page === "Overview" ? (
          <Overview {...props} api={api} icons={icons} openResult={openResult} />
        ) : page === "Admin" ? (
          <Admin {...props} tab={feature.tab}
            onTabChange={(tab) => goFeature(featureForTab("Admin", tab, feature.workflow))} />
        ) : page === "Operations" ? (
          <Operations api={api} org={state.org} tab={feature.tab}
            onTabChange={(tab) => goFeature(featureForTab("Operations", tab))}
            openIncident={state.user.modules.includes("Security") ? (id) => {
              goFeature(featureById("incidents"));
              selectIncident({ id });
            } : null}
          />
        ) : page === "Service Desk" ? (
          <ServiceDesk api={api} user={state.user} handoff={draft => go("Agents", draft)} />
        ) : page === "Approvals" ? (
          <Approvals key={visit} user={state.user} api={api} />
        ) : page === "Agents" ? (
          <AgentWorkspace {...props} api={api} draft={deskDraft} />
        ) : page === "Security" ? (
          <SecurityDashboard
            initialIncident={incidentId}
            {...props}
            view={feature.tab}
            onViewChange={(view) => goFeature(featureForTab("Security", view))}
            api={api}
            assistant={<Workspace key={page} {...props} />}
          />
        ) : (
          <Workspace key={page} {...props} />
        )}
        </Lazy>
        {palette && (
          <Palette
            t={t}
            api={api}
            initial={query}
            close={() => setPalette(false)}
            openResult={openResult}
            actions={[
              ...palettePages.map((item) => ({
                label: featureLabel(locale, item),
                hint: workflowLabel(locale, item.workflow),
                keywords: `${item.label} ${featureDescription(locale, item)} ${item.keywords}`,
                run: () => goFeature(item),
              })),
              { label: dark ? t("theme.toLight") : t("theme.toDark"), hint: t("theme.appearance"), run: () => theme(!dark) },
              { label: t("nav.account"), hint: t("settings.label"), run: () => setAccount(true) },
              ...SUPPORTED_LOCALES.filter((code) => code !== locale).map((code) => ({
                label: t("nav.switchLanguage", { language: LOCALE_NAMES[code] }),
                hint: t("nav.language"),
                run: () => changeLocale(code),
              })),
            ]}
          />
        )}
        <nav className="dock" aria-label={t("nav.shortcuts")}>
          {["Overview", "Connect", "Respond", "Security", "AI Workspace"]
            .filter((name) => workflowFeatures(name, modules).length)
            .map((name) => {
              const Icon = workflowIcons[name];
              return (
                <button
                  key={name}
                  aria-current={feature.workflow === name ? "page" : undefined}
                  onClick={() => goFeature(feature.workflow === name ? feature : defaultFeature(name, modules))}
                >
                  <Icon />
                  {name === "Overview" ? t("nav.home") : name === "AI Workspace" ? "AI" : workflowLabel(locale, name)}
                </button>
              );
            })}
          <button onClick={() => open(true)}>
            <Menu />
            {t("nav.more")}
          </button>
        </nav>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
// Installable PWA: offline shell + Web Push (see docs/mobile-approval-pwa.md).
if ("serviceWorker" in navigator)
  window.addEventListener("load", () =>
    navigator.serviceWorker.register("/sw.js").catch(() => {}));
