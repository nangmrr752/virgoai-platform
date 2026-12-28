import React, { useState, useEffect } from "react";
import {
  ArrowLeft,
  Bell,
  BookOpen,
  Boxes,
  ChevronRight,
  Cpu,
  GitBranch,
  KeyRound,
  MessagesSquare,
  Plug,
  Search,
  Shield,
  Wrench,
} from "lucide-react";
import { Settings } from "./admin.jsx";
import { McpServers } from "./mcp.jsx";
import { SlackJiraCards } from "./slack-jira.jsx";
import { AuditHistory } from "./audit.jsx";
import "./marketplace.css";

const icons = {
  Infrastructure: Boxes,
  Notifications: Bell,
  "Source control": GitBranch,
  Providers: Cpu,
  "Sign-in": KeyRound,
  "Two-step": Shield,
  Knowledge: BookOpen,
  Collaboration: MessagesSquare,
  Tools: Wrench,
};
const descriptions = {
  Splunk:
    "Search the newest 100 events in one exact Splunk index. Use the HTTPS management origin and a read-only bearer token.",
  Loki: "Read recent logs for a fixed Loki stream label, such as namespace=payments.",
  Elasticsearch: "Search one index pattern with a read-only service account.",
  OpenSearch: "Search one index pattern with a read-only service account.",
  ServiceNow:
    "Import one knowledge article using its Table API URL ending in /api/now/table/kb_knowledge/<sys_id> and a read-only bearer token.",
  SharePoint:
    "Import a text file from a direct SharePoint REST endpoint using a Microsoft 365 bearer token.",
  Confluence:
    "Import a page using a Confluence API URL with the storage body included.",
  GitLab:
    "Import a text file using a GitLab raw file API URL and a read-only token.",
};

function inventory(data, mcp, collaboration, team) {
  const cards = [];
  for (const [kind, spec] of Object.entries(data.catalog)) {
    const providers = spec.fields.find((f) => f.name === "provider")
      ?.options || [null];
    for (const provider of providers) {
      const entries = data.items.filter(
        (x) => x.kind === kind && (!provider || x.config.provider === provider),
      );
      const category = kind === "knowledge_source" ? "Knowledge" : spec.section;
      const description = descriptions[provider] || spec.description;
      const attention = entries.some(
        (x) =>
          x.locked ||
          ["Failed", "Model missing", "Partial access"].includes(
            x.config.health?.result,
          ),
      );
      cards.push({
        kind,
        provider,
        category,
        section: spec.section,
        description,
        label: provider === "GitLab" ? "GitLab files" : provider || spec.label,
        audit: spec.label,
        entries,
        attention,
        stored: spec.status === "stored",
        tags: provider
          ? spec.label
          : spec.fields.flatMap((f) => f.options || []).join(" "),
      });
    }
  }
  cards.push({
    kind: "mcp",
    label: "MCP servers",
    category: "Tools",
    audit: "MCP",
    entries: mcp?.servers,
    description:
      "Connect custom tools, review schemas and approve access by workspace. Set tool limits and write permissions.",
  });
  const entries =
    collaboration &&
    ["slack", "jira"]
      .filter(
        (k) =>
          collaboration[k].enabled ||
          collaboration[k].configured ||
          collaboration[k].bot_token ||
          collaboration[k].base_url,
      )
      .map((k) => ({ enabled: collaboration[k].enabled, name: k }));
  cards.push({
    kind: "collaboration",
    label: "Slack & Jira",
    category: "Collaboration",
    entries,
    audit: "integration",
    description:
      "Send incident updates to Slack and link Jira issues for " + team + ".",
  });
  return cards.sort(
    (a, b) =>
      Number(!!a.stored) - Number(!!b.stored) || a.label.localeCompare(b.label),
  );
}

export function Marketplace({ api, teams, team, fail }) {
  const [catalog, set] = useState(null),
    [selected, open] = useState(null),
    [query, search] = useState(""),
    [group, filter] = useState(""),
    [state, choose] = useState(""),
    [history, audit] = useState(false),
    [error, warn] = useState("");
  useEffect(() => {
    if (selected) return;
    let live = true;
    warn("");
    Promise.all([
      api("admin/settings"),
      api("admin/mcp").catch(() => null),
      api("operations/integrations").catch(() => null),
    ])
      .then((args) => {
        if (live) set(inventory(...args, team));
      })
      .catch((e) => {
        if (live) warn(e.message);
      });
    return () => {
      live = false;
    };
  }, [selected, team, api]);
  function show(card) {
    open(card);
    audit(false);
    if (!card) set(null);
    document.querySelector("main")?.scrollTo(0, 0);
  }
  if (error) return <p role="alert">{error}</p>;
  if (!catalog) return <p role="status">Loading integrations…</p>;
  if (selected)
    return (
      <div className="stack market">
        <div className="row wrap">
          <button onClick={() => show(null)}>
            <ArrowLeft size={16} />
            Marketplace
          </button>
          <button
            className="right"
            aria-pressed={history}
            onClick={() => audit(!history)}
          >
            {history ? "Hide audit history" : "Audit history"}
          </button>
        </div>
        {history && (
          <>
            <small>
              Showing audit events matching “{selected.audit}”. Search by
              connection name to narrow the results.
            </small>
            <AuditHistory api={api} initialSearch={selected.audit} />
          </>
        )}
        {selected.stored && (
          <p className="admin-warn">
            Storage only. Saving these settings does not activate an
            integration.
          </p>
        )}
        {selected.kind === "ldap" && (
          <small>
            For Active Directory sign-in use deployment OIDC with Microsoft
            Entra ID or an identity broker. Configure group mapping under Roles
            &amp; groups.
          </small>
        )}
        {selected.kind === "knowledge_source" && (
          <small>
            Test retrieves the article or file without publishing. Start imports
            from Knowledge → Sync sources.
          </small>
        )}
        {selected.kind === "log_search" && (
          <small>
            Users need Operations and Log Search permissions for their
            workspace.
          </small>
        )}
        {selected.kind === "mcp" ? (
          <McpServers api={api} teams={teams} fail={fail} />
        ) : selected.kind === "collaboration" ? (
          <SlackJiraCards api={api} />
        ) : (
          <Settings
            api={api}
            fail={fail}
            teams={teams}
            section={selected.section}
            focus={selected}
          />
        )}
      </div>
    );
  const visible = catalog.filter(
    (c) =>
      (!group || group === c.category) &&
      (!state ||
        (state === "saved" && c.entries?.length) ||
        (state === "attention" && c.attention) ||
        (state === "stored" && c.stored) ||
        (state === "live" && !c.stored)) &&
      [
        c.label,
        c.category,
        c.description,
        c.tags,
        ...(c.entries || []).map((e) => e.name),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <div className="market stack">
      <p className="admin-intro">
        Browse integrations, manage connections and review permissions.
      </p>
      <div className="market-filter">
        <label>
          <Search size={17} />
          <input
            type="search"
            aria-label="Search integrations"
            placeholder="Search integrations"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <select
          aria-label="Category"
          value={group}
          onChange={(e) => filter(e.target.value)}
        >
          <option value="">All categories</option>
          {[...new Set(catalog.map((c) => c.category))].sort().map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
        <select
          aria-label="Status"
          value={state}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">All statuses</option>
          <option value="live">Supported</option>
          <option value="saved">Configured</option>
          <option value="attention">Needs attention</option>
          <option value="stored">Storage only</option>
        </select>
      </div>
      <div className="row wrap">
        <small role="status">
          {visible.length} of {catalog.length} integrations
        </small>
        {(query || group || state) && (
          <button
            className="right"
            onClick={() => {
              search("");
              filter("");
              choose("");
            }}
          >
            Clear filters
          </button>
        )}
      </div>
      <div className="market-grid">
        {visible.map((c) => {
          const Icon = icons[c.category] || Plug;
          const enabled = c.entries?.filter((x) => x.enabled).length;
          return (
            <button
              className="market-item"
              key={c.kind + c.provider}
              onClick={() => show(c)}
              aria-label={c.label}
            >
              <span className="row">
                <Icon size={20} />
                <strong>{c.label}</strong>
                <ChevronRight className="right" size={16} />
              </span>
              <span className="market-info">{c.description}</span>
              <small className="row wrap">
                {c.category}
                <span className={"right " + (c.attention ? "admin-warn" : "")}>
                  {c.attention
                    ? "Needs attention"
                    : c.stored
                      ? "Storage only"
                      : !c.entries
                        ? "Status unavailable"
                        : enabled
                          ? enabled + " enabled"
                          : c.entries.length
                            ? "Disabled"
                            : "Set up"}
                </span>
              </small>
            </button>
          );
        })}
      </div>
      {!visible.length && <p>No integrations match these filters.</p>}
    </div>
  );
}
