import { fmtDate, plural } from "./format.js";
import { lazyNamed, Lazy } from "./lazy.jsx";
const AiOperations = lazyNamed(() => import("./ai-operations.jsx"), "AiOperations");
const LogSearch = lazyNamed(() => import("./log-search.jsx"), "LogSearch");
const Monitoring = lazyNamed(() => import("./monitoring.jsx"), "Monitoring");
const GitlabCI = lazyNamed(() => import("./gitlab-ci.jsx"), "GitlabCI");
const Changes = lazyNamed(() => import("./changes.jsx"), "Changes");
const Iac = lazyNamed(() => import("./iac.jsx"), "Iac");
const Cost = lazyNamed(() => import("./cost.jsx"), "Cost");
const Dr = lazyNamed(() => import("./dr.jsx"), "Dr");
const Compliance = lazyNamed(() => import("./compliance.jsx"), "Compliance");
const Capacity = lazyNamed(() => import("./capacity.jsx"), "Capacity");
const Chaos = lazyNamed(() => import("./chaos.jsx"), "Chaos");
const Vendors = lazyNamed(() => import("./vendor.jsx"), "Vendors");
const Certs = lazyNamed(() => import("./certs.jsx"), "Certs");
const DbHealth = lazyNamed(() => import("./database.jsx"), "DbHealth");
const Flags = lazyNamed(() => import("./flags.jsx"), "Flags");
const Secrets = lazyNamed(() => import("./secrets.jsx"), "Secrets");
const ShieldPage = lazyNamed(() => import("./shield.jsx"), "ShieldPage");
const Uptime = lazyNamed(() => import("./uptime.jsx"), "Uptime");
const Journeys = lazyNamed(() => import("./journeys.jsx"), "Journeys");
const Sbom = lazyNamed(() => import("./sbom.jsx"), "Sbom");
const Gitops = lazyNamed(() => import("./gitops.jsx"), "Gitops");
const WeeklyBrief = lazyNamed(() => import("./weekly-brief.jsx"), "WeeklyBrief");
const CloudAssets = lazyNamed(() => import("./cloud-assets.jsx"), "CloudAssets");
const ThreatIntel = lazyNamed(() => import("./threat-intel.jsx"), "ThreatIntel");
const Connectors = lazyNamed(() => import("./connectors.jsx"), "Connectors");
const AlertNoise = lazyNamed(() => import("./alert-noise.jsx"), "AlertNoise");
const LogAnomaly = lazyNamed(() => import("./log-anomaly.jsx"), "LogAnomaly");
const AiDefense = lazyNamed(() => import("./ai-defense.jsx"), "AiDefense");
const PromptFirewall = lazyNamed(() => import("./prompt-firewall.jsx"), "PromptFirewall");
const AgentIdentity = lazyNamed(() => import("./agent-identity.jsx"), "AgentIdentity");
const AiHoneypot = lazyNamed(() => import("./ai-honeypot.jsx"), "AiHoneypot");
const AiRedTeam = lazyNamed(() => import("./ai-red-team.jsx"), "AiRedTeam");
const AiResponse = lazyNamed(() => import("./ai-response.jsx"), "AiResponse");
const McpGateway = lazyNamed(() => import("./mcp-gateway.jsx"), "McpGateway");
const AiOutputGuard = lazyNamed(() => import("./ai-output-guard.jsx"), "AiOutputGuard");
const LanRelay = lazyNamed(() => import("./lan-relay.jsx"), "LanRelay");
const ExecutorProvenance = lazyNamed(() => import("./executor-provenance.jsx"), "ExecutorProvenance");
const MspConsole = lazyNamed(() => import("./msp-console.jsx"), "MspConsole");
const AirgapBundle = lazyNamed(() => import("./airgap-bundle.jsx"), "AirgapBundle");
const EnterpriseSso = lazyNamed(() => import("./enterprise-sso.jsx"), "EnterpriseSso");
const Retention = lazyNamed(() => import("./retention.jsx"), "Retention");
const MobilePwa = lazyNamed(() => import("./mobile-pwa.jsx"), "MobilePwa");
const HaWorkers = lazyNamed(() => import("./ha-workers.jsx"), "HaWorkers");
const BackupDr = lazyNamed(() => import("./backup-dr.jsx"), "BackupDr");
const PluginMarketplace = lazyNamed(() => import("./plugin-marketplace.jsx"), "PluginMarketplace");
const VendorValidation = lazyNamed(() => import("./vendor-validation.jsx"), "VendorValidation");
const DemoStudio = lazyNamed(() => import("./demo-studio.jsx"), "DemoStudio");
const ReleaseAutomation = lazyNamed(() => import("./release-automation.jsx"), "ReleaseAutomation");
const LoadTest = lazyNamed(() => import("./load-test.jsx"), "LoadTest");
const ComputerAgent = lazyNamed(() => import("./computer-agent.jsx"), "ComputerAgent");
import React, { useEffect, useState } from "react";
import {
  Activity,
  Boxes,
  Server,
  RefreshCw,
  FileText,
  Timer,
  Workflow,
  Sparkles,
} from "lucide-react";
import "./operations.css";

const units = (value, unit) => (value == null ? "—" : value + " " + unit);
function Metric({ icon: Icon, label, value, alert }) {
  return (
    <div className="card ops-metric">
      <small>
        <Icon size={17} />
        {label}
      </small>
      <strong className={alert ? "ops-warn" : ""}>{value}</strong>
    </div>
  );
}

function Workloads({ cluster, logs, open }) {
  const [kind, change] = useState("Pods"),
    [query, search] = useState(""),
    [issues, only] = useState(false);
  if (!cluster)
    return (
      <section className="card stack">
        <h2>Kubernetes</h2>
        <strong>No cluster connected to this workspace</strong>
        <p>
          Ask your administrator to enable a Kubernetes connection in Admin →
          Infrastructure. You can still analyze a pasted log excerpt.
        </p>
      </section>
    );
  if (cluster.error)
    return (
      <p className="card" role="alert">
        {cluster.error}
      </p>
    );
  const { pods, deployments, namespace, namespaces, nodes, events } = cluster;
  const showPods = kind === "Pods";
  const rows = showPods ? pods : kind === "Deployments" ? deployments : kind === "Nodes" ? nodes : events;
  const healthy = (r) =>
    showPods
      ? r.phase === "Succeeded" || (r.ready && r.phase === "Running")
      : kind === "Nodes" ? r.ready && !r.unschedulable
      : kind === "Events" ? false
      : r.available >= r.desired && r.updated >= r.desired;
  const shown = rows?.filter(
    (r) =>
      (r.name || r.object || r.reason).toLowerCase().includes(query.trim().toLowerCase()) && (!issues || !healthy(r)),
  );
  return (
    <section className="card stack">
      <div className="row wrap">
        <Boxes />
        <h2>Kubernetes</h2>
        <small className="right">Namespaces · {(namespaces || [namespace]).join(", ")}</small>
      </div>
      <div className="ops-summary">
        <span>
          {pods
            ? pods.filter((p) => p.ready).length +
              " / " +
              pods.length +
              " pods ready"
            : "Pods unavailable"}
        </span>
        <span>
          {pods
            ? pods.reduce((n, r) => n + r.restarts, 0) + " container restarts"
            : "Restarts unavailable"}
        </span>
        <span>
          {cluster.metrics ? "Metrics connected" : "CPU and memory unavailable"}
        </span>
        <span>{nodes ? nodes.filter((n) => n.ready).length + " / " + nodes.length + " nodes ready" : "Nodes unavailable"}</span>
        <span>{plural((events || []).length, "warning event")}</span>
      </div>
      {cluster.partial && (
        <small role="status">
          Partial snapshot. Up to 200 items per resource type are shown.
        </small>
      )}
      <div className="ops-controls">
        <div className="row">
          {["Pods", "Deployments", "Nodes", "Events"].map((k) => (
            <button key={k} aria-pressed={kind === k} onClick={() => change(k)}>
              {k}
            </button>
          ))}
        </div>
        <input
          aria-label="Find workload"
          type="search"
          value={query}
          placeholder="Filter by name"
          onChange={(e) => search(e.target.value)}
        />
        <button aria-pressed={issues} onClick={() => only(!issues)}>
          Needs attention
        </button>
      </div>
      {!rows ? (
        <p role="alert">
          {kind} unavailable. Check connectivity and namespace permissions.
        </p>
      ) : !shown.length ? (
        <p>
          {rows.length
            ? "No workloads match this filter."
            : "No " + kind.toLowerCase() + " found."}
        </p>
      ) : (
        <div>
          {shown.map((r) => (
            <article className="ops-workload" key={(r.namespace || "") + "/" + (r.name || r.object + r.reason + r.lastSeen)}>
              <div>
                <strong>{r.name || r.object || r.reason}{r.namespace && kind !== "Events" ? " · " + r.namespace : ""}</strong>
                <div className={healthy(r) ? "ops-good" : "ops-warn"}>
                  {showPods
                    ? r.phase === "Running" && !r.ready
                      ? "Not ready"
                      : r.phase
                    : kind === "Nodes" ? (r.ready ? "Ready" : "Not ready")
                    : kind === "Events" ? r.reason
                    : r.paused
                      ? "Paused"
                      : healthy(r)
                        ? "Available"
                        : "Progressing or unavailable"}
                </div>
              </div>
              {showPods ? (
                <>
                  <div>
                    <small>Ready</small>
                    {r.readyCount} / {r.containers.length}
                  </div>
                  <div>
                    <small>Restarts</small>
                    {r.restarts}
                  </div>
                  <div>
                    <small>CPU</small>
                    {units(r.cpu, "m")}
                  </div>
                  <div>
                    <small>Memory</small>
                    {units(r.memory, "MiB")}
                  </div>
                  {logs && r.containers.length > 0 && (
                    <button
                      aria-label={"Logs for " + r.name}
                      onClick={() => open(r)}
                    >
                      <FileText /> Logs
                    </button>
                  )}
                </>
              ) : kind === "Nodes" ? (
                <>
                  <div><small>Version</small>{r.version || "—"}</div>
                  <div><small>Schedulable</small>{r.unschedulable ? "No" : "Yes"}</div>
                </>
              ) : kind === "Events" ? (
                <>
                  <div><small>Namespace</small>{r.namespace}</div>
                  <div><small>Count</small>{r.count}</div>
                  <div><small>Message</small>{r.message}</div>
                </>
              ) : (
                <>
                  {["desired", "ready", "updated", "available"].map((key) => (
                    <div key={key}>
                      <small>{key}</small>
                      {r[key]}
                    </div>
                  ))}
                </>
              )}
            </article>
          ))}
        </div>
      )}
      {showPods && !logs && (
        <small>
          Viewing container logs requires the Read pod logs permission.
        </small>
      )}
    </section>
  );
}

function ClusterOverview({ api, current, choose }) {
  const [data, set] = useState(null);
  useEffect(() => { api("operations/clusters").then(set).catch(() => set({ clusters: [] })); }, []);
  if (!data?.clusters?.length) return null;
  return (
    <section className="card stack" aria-label="All clusters">
      <div className="row wrap"><Boxes /><h2>All clusters</h2><small className="right">{data.clusters.filter((c) => c.ok).length} / {data.clusters.length} reachable</small></div>
      <div className="ops-clusters">
        {data.clusters.map((c) => (
          <button key={c.name || "default"} aria-pressed={current === c.name} onClick={() => choose(c.name)}>
            <strong>{c.name || "Server default"}</strong>
            <span className={c.ok ? (c.warnings ? "ops-warn" : "ops-good") : "ops-warn"}>{c.ok ? (c.warnings ? plural(c.warnings, "warning") : "Healthy") : "Unavailable"}</span>
            {c.ok && <small>{`${c.podsReady ?? "—"}/${c.podsTotal ?? "—"} pods · ${c.nodesReady ?? "—"}/${c.nodesTotal ?? "—"} nodes`}</small>}
          </button>
        ))}
      </div>
    </section>
  );
}
function Pipeline({ api, open, connection }) {
  const [data, set] = useState(null),
    [error, warn] = useState(""),
    [busy, lock] = useState(null),
    [issues, filter] = useState(false);
  async function load(number) {
    lock(number || "refresh");
    warn("");
    try {
      if (number) {
        const { text } = await api(
          "operations/jenkins/console" + selection(connection),
          { number },
        );
        open({ number, text, job: data.pipeline.job });
      } else set(await api("operations/jenkins" + selection(connection)));
    } catch (e) {
      warn(e.message);
    } finally {
      lock(null);
    }
  }
  useEffect(() => {
    load();
  }, []);
  const pipeline = data?.pipeline;
  const builds = pipeline?.builds || [];
  const failures = builds.filter((b) =>
    ["FAILURE", "UNSTABLE"].includes(b.status),
  );
  const success = builds.filter((b) => b.status === "SUCCESS").length;
  return (
    <section className="stack">
      <div className="row wrap">
        <h2>Jenkins</h2>
        <button className="right" disabled={!!busy} onClick={() => load()}>
          <RefreshCw />
          {busy === "refresh" ? "Refreshing…" : "Refresh builds"}
        </button>
      </div>
      {error && <span role="alert">{error}</span>}
      {data && !pipeline && (
        <div className="card stack">
          <strong>No Jenkins job connected</strong>
          <p>
            Ask your administrator to configure a read-only Jenkins job for this
            workspace. You can also paste console output in Log analysis.
          </p>
        </div>
      )}
      {pipeline && (
        <div className="card stack">
          <strong style={{ overflowWrap: "anywhere" }}>{pipeline.job}</strong>
          <div className="ops-summary">
            <small>
              {builds.length} recent builds · {success} successful ·{" "}
              {failures.length} failed or unstable
            </small>
            <button className="right" aria-pressed={issues} onClick={() => filter(!issues)}>
              Failed or unstable
            </button>
          </div>
          {!(issues ? failures : builds).length && (
            <p>
              {issues
                ? "No failed or unstable builds in this history."
                : "No builds yet."}
            </p>
          )}
          {(issues ? failures : builds).map((b) => (
            <div key={b.number} className="ops-build">
              <strong>#{b.number}</strong>
              <b className={failures.includes(b) ? "ops-warn" : b.status === "SUCCESS" ? "ops-good" : ""}>
                {b.status.toLowerCase().replace("_", " ")}
              </b>
              <small>
                {fmtDate(b.timestamp)}
              </small>
              <small>
                {b.status === "RUNNING"
                  ? "In progress"
                  : Math.round(b.duration / 1000) + " s"}
              </small>
              {data.logs && (
                <button disabled={!!busy} onClick={() => load(b.number)}>
                  <FileText />
                  {busy === b.number ? "Reading…" : "Review log"}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
function LogReview({ api, pod, model, build, connection }) {
  const [container, select] = useState(pod?.containers[0]),
    [previous, toggle] = useState(false);
  const [text, edit] = useState(build?.text || ""),
    [analysis, set] = useState(null),
    [busy, lock] = useState(""),
    [error, warn] = useState(""),
    [loaded, mark] = useState(false);
  function clear() {
    edit("");
    set(null);
    warn("");
    mark(false);
  }
  async function run(action) {
    lock(action);
    warn("");
    set(null);
    try {
      if (action === "logs") {
        clear();
        const result = await api("operations/logs" + selection(connection), {
          pod: pod.name,
          namespace: pod.namespace,
          container,
          previous,
        });
        edit(result.text);
        mark(true);
      } else set(await api("operations/analyze", { text }));
    } catch (e) {
      warn(e.message);
    } finally {
      lock("");
    }
  }
  const lines = text.split("\n").filter((l) => l.trim());
  const errors = lines.filter((l) =>
    /\b(error|failed|fatal|panic|exception|oomkilled|timeout)\b/i.test(l),
  ).length;
  return (
    <section className="card stack">
      <div className="row wrap">
        <FileText />
        <h2>Log analysis</h2>
      </div>
      {build?.excerpt && (
        <small>
          Centralized logs · Review and remove sensitive information before
          sending.
        </small>
      )}
      {build && !build.excerpt && (
        <small>
          {build.provider || "Jenkins"} · {build.job} #{build.number} ·{" "}
          {build.text ? "Last 16,000 characters at most" : "Empty console"}
        </small>
      )}
      {pod && (
        <>
          <strong>{pod.name}</strong>
          <div className="ops-controls">
            <label>
              Container
              <select
                disabled={!!busy}
                value={container}
                onChange={(e) => {
                  clear();
                  select(e.target.value);
                }}
              >
                {pod.containers.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            <label>
              Instance
              <select
                disabled={!!busy}
                value={previous ? "previous" : "current"}
                onChange={(e) => {
                  clear();
                  toggle(e.target.value === "previous");
                }}
              >
                <option value="current">Current</option>
                <option value="previous">Previous</option>
              </select>
            </label>
            <button disabled={!!busy} onClick={() => run("logs")}>
              {busy === "logs" ? "Reading…" : "Read last 100 lines"}
            </button>
          </div>
          <small>
            Limited to the last 16,000 characters. Review redaction before
            sharing.
          </small>
        </>
      )}
      {loaded && !text && (
        <p role="status">The selected container returned no log lines.</p>
      )}
      <label>
        Log excerpt
        <textarea
          rows={9}
          spellCheck={false}
          disabled={!!busy}
          value={text}
          maxLength={16000}
          placeholder="Paste a sanitized excerpt here"
          onChange={(e) => {
            set(null);
            edit(e.target.value);
            mark(false);
            warn("");
          }}
        />
      </label>
      <small>
        {lines.length} non-empty {lines.length === 1 ? "line" : "lines"} ·{" "}
        {errors} {errors === 1 ? "line" : "lines"} with error keywords ·{" "}
        {text.length.toLocaleString()} / 16,000 characters
      </small>
      <p>
        Remove sensitive information first. Analyze sends the excerpt to {model}{" "}
        after automatic credential filtering. The model can suggest checks and
        cannot execute actions.
      </p>
      <div className="row wrap">
        <button
          disabled={!!busy || !text.trim()}
          className="primary"
          onClick={() => run("analyze")}
        >
          <Sparkles />
          {busy === "analyze" ? "Analyzing…" : "Analyze with AI"}
        </button>
        <button disabled={!!busy} onClick={clear}>
          Clear
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {analysis && (
        <div role="status">
          <h3>Analysis · {analysis.model}</h3>
          <pre>{analysis.answer}</pre>
        </div>
      )}
    </section>
  );
}

const selection = (name) =>
  name ? "?connection=" + encodeURIComponent(name) : "";

function ConnectionPicker({ list, kind, value, onChange, disabled }) {
  const options = list.filter((x) => x.kind === kind);
  if (!options.length) return null;
  return (
    <label>
      {kind === "gitlab_ci"
        ? "GitLab project"
        : kind === "jenkins"
          ? "Jenkins job"
          : "Kubernetes cluster"}
      <select
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((x) => (
          <option key={x.name} value={x.name}>
            {x.name || "Server default"}
          </option>
        ))}
      </select>
    </label>
  );
}

const SECTIONS = {
  Connect: { connectors: "Connectors", "lan-relay": "LAN relay", computer: "Computer agents", "vendor-validation": "Vendor validation", plugins: "Plugin SDK" },
  Observe: {
    health: "Health",
    ai: "AI services",
    monitoring: "Monitoring",
    uptime: "Uptime",
    journeys: "Journeys",
    brief: "Weekly brief",
    search: "Log search",
    logs: "Log analysis",
    capacity: "Capacity",
    database: "Database",
    noise: "Alert noise",
    anomaly: "Log anomaly",
  },
  Respond: { mobile: "Mobile approvals" },
  Deliver: {
    ci: "Builds",
    gitlab: "GitLab",
    changes: "Changes",
    iac: "IaC",
    flags: "Flags",
    gitops: "GitOps",
    dr: "DR",
    chaos: "Chaos",
  },
  Govern: { cost: "Cost", vendors: "Vendors", compliance: "Compliance", secrets: "Secrets", shield: "Shield", sbom: "SBOM", assets: "Assets", intel: "Intel", certs: "Certs", retention: "Retention & legal hold", msp: "MSP console" },
  Security: { anomaly: "Attack correlation", "ai-defense": "AI defense", "prompt-firewall": "Prompt firewall", "agent-identity": "Agent identity", "ai-honeypot": "AI honeypot", "ai-response": "AI response", "mcp-gateway": "MCP gateway", "output-guard": "Output guard", provenance: "Provenance", "ai-red-team": "AI red team" },
  Admin: { airgap: "Air-gap bundle", ha: "HA workers", backup: "Backup & DR", sso: "Enterprise SSO", demo: "Demo data", release: "Release", "load-test": "Load test" },
};
function SectionNav({ tab, show, workflow }) {
  const group = SECTIONS[workflow]?.[tab] ? workflow : Object.keys(SECTIONS).find((g) => SECTIONS[g][tab]);
  return (
    <nav className="ops-nav" aria-label="Operations sections">
      <div className="tabs">
        {Object.keys(SECTIONS).map((g) => (
          <button
            key={g}
            aria-pressed={g === group}
            onClick={() => g !== group && show(Object.keys(SECTIONS[g])[0])}
          >
            {g}
          </button>
        ))}
      </div>
      <div className="ops-sections">
        {Object.entries(SECTIONS[group]).map(([key, label]) => (
          <button
            key={key}
            aria-pressed={tab === key}
            onClick={() => show(key)}
          >
            {label}
          </button>
        ))}
      </div>
    </nav>
  );
}
export function Operations({ api, org, openIncident, tab = "health", onTabChange, workflow = "Observe" }) {
  const [list, setList] = useState(null),
    [error, warn] = useState("");
  useEffect(() => {
    api("operations/connections")
      .then(setList)
      .catch((e) => warn(e.message));
  }, []);
  if (error) return <p role="alert">{error}</p>;
  if (!list) return <p>Loading connections…</p>;
  return (
    <Dashboard openIncident={openIncident} api={api} org={org} list={list}
      tab={tab} onTabChange={onTabChange} workflow={workflow} />
  );
}
function Dashboard({ api, org, list, openIncident, tab, onTabChange, workflow }) {
  const [cluster, chooseCluster] = useState(
    list.find((x) => x.kind === "kubernetes")?.name || "",
  );
  const [project, chooseProject] = useState(
    list.find((x) => x.kind === "gitlab_ci")?.name || "",
  );
  const [job, chooseJob] = useState(
    list.find((x) => x.kind === "jenkins")?.name || "",
  );
  const [data, set] = useState(null),
    [error, warn] = useState(""),
    [busy, lock] = useState(false),
    [pod, select] = useState(null),
    [build, setBuild] = useState(null);
  const show = (next) => onTabChange?.(next);
  async function refresh(name = cluster) {
    lock(true);
    warn("");
    try {
      set(await api("operations" + selection(name)));
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  function open(workload) {
    select(workload);
    setBuild(null);
    show("logs");
    document.querySelector("main")?.scrollTo(0, 0);
  }
  const stats = data?.stats;
  const [visitedSearch, visitSearch] = useState(false);
  useEffect(() => { if (tab === "search") visitSearch(true); }, [tab]);
  return (
    <section className="ops stack">
      <Lazy>
      <div className="row wrap">
        <h1>{workflow}</h1>
        {tab === "health" && (
          <button className="right" disabled={busy} onClick={() => refresh()}>
            <RefreshCw />
            {busy ? "Refreshing…" : "Refresh"}
          </button>
        )}
      </div>
      {error && <span role="alert">{error}</span>}
      {data && (
        <>
          <small>
            {data.team} · Health updated{" "}
            {fmtDate(data.updated)}
          </small>
          <SectionNav tab={tab} show={show} workflow={workflow} />
          {tab === "ai" && <AiOperations api={api} list={list} openIncident={openIncident} />}
          {visitedSearch && (
          <div hidden={tab !== "search"}>
            <LogSearch
              api={api}
              list={list}
              openIncident={openIncident}
              review={(text) => {
                open(null);
                setBuild({ excerpt: true, id: Date.now(), text });
              }}
            />
          </div>
          )}
          {tab === "changes" && <Changes api={api} />}
          {tab === "iac" && <Iac api={api} />}
          {tab === "cost" && <Cost api={api} />}
          {tab === "dr" && <Dr api={api} />}
          {tab === "compliance" && <Compliance api={api} />}
          {tab === "capacity" && <Capacity api={api} />}
          {tab === "chaos" && <Chaos api={api} />}
          {tab === "vendors" && <Vendors api={api} />}
          {tab === "certs" && <Certs api={api} />}
          {tab === "database" && <DbHealth api={api} />}
          {tab === "flags" && <Flags api={api} />}
          {tab === "secrets" && <Secrets api={api} />}
          {tab === "shield" && <ShieldPage api={api} />}
          {tab === "uptime" && <Uptime api={api} />}
          {tab === "journeys" && <Journeys api={api} />}
          {tab === "sbom" && <Sbom api={api} />}
          {tab === "gitops" && <Gitops api={api} />}
          {tab === "brief" && <WeeklyBrief api={api} />}
          {tab === "assets" && <CloudAssets api={api} />}
          {tab === "intel" && <ThreatIntel api={api} />}
          {tab === "connectors" && <Connectors api={api} />}
          {tab === "noise" && <AlertNoise api={api} />}
          {tab === "anomaly" && <LogAnomaly api={api} />}
          {tab === "ai-defense" && <AiDefense api={api} />}
          {tab === "prompt-firewall" && <PromptFirewall api={api} />}
          {tab === "agent-identity" && <AgentIdentity api={api} />}
          {tab === "ai-honeypot" && <AiHoneypot api={api} />}
          {tab === "ai-red-team" && <AiRedTeam api={api} />}
          {tab === "ai-response" && <AiResponse api={api} />}
          {tab === "mcp-gateway" && <McpGateway api={api} />}
          {tab === "output-guard" && <AiOutputGuard api={api} />}
          {tab === "provenance" && <ExecutorProvenance api={api} />}
          {tab === "retention" && <Retention api={api} />}
          {tab === "mobile" && <MobilePwa api={api} />}
          {tab === "msp" && <MspConsole api={api} />}
          {tab === "airgap" && <AirgapBundle api={api} />}
          {tab === "sso" && <EnterpriseSso api={api} />}
          {tab === "ha" && <HaWorkers api={api} />}
          {tab === "backup" && <BackupDr api={api} />}
          {tab === "plugins" && <PluginMarketplace api={api} />}
          {tab === "vendor-validation" && <VendorValidation api={api} />}
          {tab === "demo" && <DemoStudio api={api} />}
          {tab === "release" && <ReleaseAutomation api={api} />}
          {tab === "load-test" && <LoadTest api={api} />}
          {tab === "lan-relay" && <LanRelay api={api} />}
          {tab === "computer" && <ComputerAgent api={api} />}
          {tab === "monitoring" && (
            <Monitoring
              openIncident={openIncident}
              api={api}
              list={list}
              model={org.models.Chat}
            />
          )}
          {tab === "health" && (
            <ConnectionPicker
              kind="kubernetes"
              list={list}
              value={cluster}
              disabled={busy}
              onChange={(name) => {
                chooseCluster(name);
                set({ ...data, cluster: null });
                refresh(name);
              }}
            />
          )}
          {tab === "ci" && (
            <ConnectionPicker
              kind="jenkins"
              list={list}
              value={job}
              onChange={chooseJob}
            />
          )}
          {tab === "ci" && (
            <Pipeline
              key={job}
              connection={job}
              api={api}
              open={(item) => {
                open(null);
                setBuild({ ...item, id: Date.now() });
              }}
            />
          )}
          {tab === "gitlab" &&
            (project ? (
              <>
                <ConnectionPicker
                  list={list}
                  kind="gitlab_ci"
                  value={project}
                  onChange={chooseProject}
                />
                <GitlabCI
                  key={project}
                  api={api}
                  connection={project}
                  open={(item) => {
                    open(null);
                    setBuild({ ...item, id: Date.now() });
                  }}
                />
              </>
            ) : (
              <section className="card stack">
                <h2>Connect GitLab CI/CD</h2>
                <p>
                  In Admin → Infrastructure, add a GitLab origin, numeric
                  project ID and read-only token for this workspace.
                </p>
              </section>
            ))}
          <div hidden={tab !== "health"}>
            <div className="stack">
              <div className="ops-metrics">
                <Metric
                  icon={Activity}
                  label="AI runs · 24h"
                  value={stats.runs}
                />
                <Metric
                  icon={Timer}
                  label="Run p95 · 24h"
                  value={units(stats.p95, "ms")}
                />
                <Metric
                  icon={Boxes}
                  label="Active agent runs"
                  value={stats.agents}
                />
                <Metric
                  icon={Workflow}
                  label="Failed workflows · 24h"
                  value={stats.failures}
                  alert={stats.failures > 0}
                />
              </div>
              <div className="ops-split">
                <Workloads
                  cluster={data.cluster}
                  logs={data.logs}
                  open={(pod) => open({ ...pod, connection: cluster })}
                />
                <div className="stack">
                  <ClusterOverview api={api} current={cluster} choose={(name) => { chooseCluster(name); refresh(name); }} />
                  <section className="card stack">
                    <div className="row wrap"><Server /><h2>Virgo server</h2></div>
                    <dl className="ops-facts">
                      <div>
                        <dt>API uptime</dt>
                        <dd>{Math.floor(data.api.uptime / 3600)}h {Math.floor((data.api.uptime % 3600) / 60)}m</dd>
                      </div>
                      <div><dt>Process memory</dt><dd>{data.api.rss} MiB</dd></div>
                      <div><dt>Database query</dt><dd>{data.api.queryMs} ms</dd></div>
                    </dl>
                  </section>
                </div>
              </div>
            </div>
          </div>
          <div hidden={tab !== "logs"}>
            <LogReview
              key={
                build
                  ? "ci-" + build.id
                  : pod
                    ? JSON.stringify([pod.name, pod.connection])
                    : "paste"
              }
              connection={pod?.connection}
              build={build}
              pod={pod}
              api={api}
              model={org.models.Chat}
            />
          </div>
        </>
      )}
      </Lazy>
    </section>
  );
}
