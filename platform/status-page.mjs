// Public status page per workspace. Admins opt in with a unique slug,
// curate the service list, optionally link services to SLOs, set manual
// status overrides and schedule maintenance windows. The public page at
// /status/<slug> is unauthenticated and deliberately minimal: service
// names/descriptions/status, active and recently resolved incident titles
// with severity and times, and maintenance windows. Internal evidence,
// assignees, summaries and workspace details never leave through it, and
// a disabled or unknown slug is an indistinguishable styled 404.
//
// Service status derivation (deterministic, documented in
// docs/status-page.md):
//   1. manual override, when set;
//   2. maintenance, while a window covering the service is active;
//   3. otherwise the worse of the linked SLO's latest snapshot status
//      (critical -> major, warning -> degraded, ok -> operational, no
//      snapshot -> unknown) and open incidents matching the service
//      (critical -> major, high -> partial, medium -> degraded);
//   4. operational when neither signals anything.
// The public page reads SLO snapshots only — it never triggers a live
// Prometheus query, so unauthenticated traffic cannot fan out upstream.

export const SERVICE_STATUSES = [
  "operational",
  "degraded",
  "partial",
  "major",
  "maintenance",
  "unknown",
];
const MANUAL = SERVICE_STATUSES.slice(0, 5);
const RANK = { operational: 0, unknown: 1, maintenance: 2, degraded: 3, partial: 4, major: 5 };
const OPEN = ["open", "triaged", "awaiting_approval"];
const MAX_SERVICES = 100;
const MAX_MAINTENANCE = 100;
const RESERVED_SLUGS = new Set([
  "api", "admin", "health", "status", "assets", "login", "signin",
  "setup", "metrics", "favicon.ico", "robots.txt",
]);

function bad(message, status = 400) {
  throw Object.assign(Error(message), { status, public: true });
}
const text = (value, label, max, { required = true } = {}) => {
  if (value == null || value === "") {
    if (required) bad(label + " is required");
    return "";
  }
  if (typeof value !== "string" || value.trim().length > max ||
      (required && !value.trim()))
    bad(label + " must be " + (required ? "1" : "0") + "–" + max + " characters");
  return value.trim();
};

export function validateSlug(value) {
  const slug = text(value, "Slug", 40).toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])?$/.test(slug))
    bad("Slug must be 3–40 lowercase letters, numbers or hyphens, starting and ending with a letter or number");
  if (RESERVED_SLUGS.has(slug)) bad("That slug is reserved");
  return slug;
}

export function validatePage(input = {}) {
  return {
    slug: validateSlug(input.slug),
    enabled: input.enabled === true,
    title: text(input.title ?? "Service status", "Title", 120),
    description: text(input.description, "Description", 500, { required: false }),
  };
}

export function validateService(input = {}) {
  const manual = input.manual_status ?? null;
  if (manual !== null && manual !== "" && !MANUAL.includes(manual))
    bad("Manual status must be one of " + MANUAL.join(", ") + " or empty");
  const slo = input.slo_id == null || input.slo_id === "" ? null : Number(input.slo_id);
  if (slo !== null && (!Number.isSafeInteger(slo) || slo <= 0))
    bad("Linked SLO is invalid");
  const sort = input.sort == null ? 0 : Number(input.sort);
  if (!Number.isSafeInteger(sort) || sort < -1000 || sort > 1000)
    bad("Sort order is invalid");
  return {
    name: text(input.name, "Service name", 80),
    description: text(input.description, "Description", 300, { required: false }),
    slo_id: slo,
    manual_status: manual || null,
    sort,
  };
}

export function validateMaintenance(input = {}, now = new Date()) {
  const starts = new Date(input.starts_at);
  const ends = new Date(input.ends_at);
  if (Number.isNaN(starts.getTime()) || Number.isNaN(ends.getTime()))
    bad("Maintenance start and end must be valid dates");
  if (ends <= starts) bad("Maintenance must end after it starts");
  if (ends.getTime() - starts.getTime() > 31 * 86400_000)
    bad("Maintenance windows are limited to 31 days");
  if (ends < new Date(now.getTime() - 86400_000))
    bad("Maintenance window is in the past");
  const service = input.service_id == null || input.service_id === ""
    ? null : Number(input.service_id);
  if (service !== null && (!Number.isSafeInteger(service) || service <= 0))
    bad("Maintenance service is invalid");
  return {
    title: text(input.title, "Maintenance title", 160),
    service_id: service,
    starts_at: starts.toISOString(),
    ends_at: ends.toISOString(),
  };
}

export function maintenanceState(window, now = new Date()) {
  const t = now.getTime();
  if (t < new Date(window.starts_at).getTime()) return "upcoming";
  if (t < new Date(window.ends_at).getTime()) return "active";
  return "completed";
}

const SLO_MAP = { ok: "operational", warning: "degraded", critical: "major" };
const SEVERITY_MAP = { critical: "major", high: "partial", medium: "degraded" };

export function deriveServiceStatus({ manual, maintenanceActive, sloStatus, incidentSeverity }) {
  if (manual) return manual;
  if (maintenanceActive) return "maintenance";
  const signals = [];
  if (sloStatus !== undefined)
    signals.push(sloStatus ? SLO_MAP[sloStatus] || "unknown" : "unknown");
  if (incidentSeverity && SEVERITY_MAP[incidentSeverity])
    signals.push(SEVERITY_MAP[incidentSeverity]);
  if (!signals.length) return "operational";
  return signals.sort((a, b) => RANK[b] - RANK[a])[0];
}

export function overallStatus(services) {
  if (!services.length) return "operational";
  const worst = services
    .map((s) => s.status)
    .sort((a, b) => RANK[b] - RANK[a])[0];
  return worst;
}

const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const LABELS = {
  operational: "Operational",
  degraded: "Degraded performance",
  partial: "Partial outage",
  major: "Major outage",
  maintenance: "Under maintenance",
  unknown: "Status unknown",
};
const OVERALL = {
  operational: "All systems operational",
  degraded: "Degraded performance",
  partial: "Partial outage",
  major: "Major outage",
  maintenance: "Maintenance in progress",
  unknown: "Status unknown",
};

export function renderStatusHtml(payload) {
  const when = (t) => esc(new Date(t).toUTCString());
  const serviceRows = payload.services.map((s) => `
      <li class="service">
        <div><strong>${esc(s.name)}</strong>${s.description ? `<p>${esc(s.description)}</p>` : ""}</div>
        <span class="badge ${esc(s.status)}">${esc(LABELS[s.status] || s.status)}</span>
      </li>`).join("");
  const incidentRows = (items, timeKey, empty) => items.length
    ? items.map((i) => `
      <li><strong>${esc(i.title)}</strong>
        <span class="meta">${esc(i.severity)} · ${when(i[timeKey])}</span></li>`).join("")
    : `<li class="meta">${empty}</li>`;
  const maintenanceRows = payload.maintenance.length
    ? payload.maintenance.map((m) => `
      <li><strong>${esc(m.title)}</strong>${m.service ? ` · ${esc(m.service)}` : ""}
        <span class="meta">${esc(m.state)} · ${when(m.starts_at)} – ${when(m.ends_at)}</span></li>`).join("")
    : `<li class="meta">No scheduled maintenance.</li>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(payload.title)}</title>
<style>
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;margin:0;background:#f5f7fc;color:#152848}
main{max-width:760px;margin:0 auto;padding:32px 20px 56px}
h1{margin:0 0 6px;font-size:30px}h2{margin:32px 0 12px;font-size:18px}
.sub{color:#5a6b87;margin:0 0 24px}
.banner{border-radius:14px;padding:18px 20px;font-size:20px;font-weight:650;color:#fff;background:#1d7a4f}
.banner.degraded,.banner.unknown{background:#b7791f}.banner.partial{background:#c65d21}
.banner.major{background:#b3261e}.banner.maintenance{background:#3d5a99}
ul{list-style:none;margin:0;padding:0;background:#fff;border:1px solid #dce4ef;border-radius:14px}
li{padding:14px 18px;border-top:1px solid #e7edf5}li:first-child{border-top:0}
li p{margin:4px 0 0;color:#5a6b87}
.service{display:flex;justify-content:space-between;gap:16px;align-items:center}
.badge{white-space:nowrap;font-weight:650;font-size:14px}
.badge.operational{color:#1d7a4f}.badge.degraded,.badge.unknown{color:#b7791f}
.badge.partial{color:#c65d21}.badge.major{color:#b3261e}.badge.maintenance{color:#3d5a99}
.meta{display:block;color:#5a6b87;font-size:14px;margin-top:3px}
footer{color:#5a6b87;font-size:13px;margin-top:36px}
</style></head><body><main>
<h1>${esc(payload.title)}</h1>
${payload.description ? `<p class="sub">${esc(payload.description)}</p>` : ""}
<div class="banner ${esc(payload.overall)}">${esc(OVERALL[payload.overall] || payload.overall)}</div>
<h2>Services</h2>
<ul>${serviceRows || `<li class="meta">No services listed.</li>`}</ul>
<h2>Active incidents</h2>
<ul>${incidentRows(payload.active_incidents, "started_at", "No active incidents.")}</ul>
<h2>Maintenance</h2>
<ul>${maintenanceRows}</ul>
<h2>Recently resolved</h2>
<ul>${incidentRows(payload.recent_incidents, "resolved_at", "Nothing resolved in the last 7 days.")}</ul>
<footer>Updated ${when(payload.updated_at)} · Powered by Virgo AI Platform</footer>
</main></body></html>`;
}

async function publicPayload({ one, rows }, slug, now = new Date()) {
  const page = await one(
    "select team,slug,title,description from status_pages where slug=$1 and enabled",
    slug,
  );
  if (!page) return null;
  const team = page.team;
  const [services, active, recent, maintenance] = await Promise.all([
    rows(
      `select s.id,s.name,s.description,s.manual_status,s.slo_id,
              (select snap.status from slo_snapshots snap
                where snap.slo_id=s.slo_id order by snap.checked_at desc limit 1) slo_status
         from status_services s where s.team=$1 order by s.sort,s.name`,
      team,
    ),
    rows(
      `select title,severity,first_seen,summary,group_key from security_incidents
        where team=$1 and status=any($2) order by first_seen desc limit 20`,
      team, OPEN,
    ),
    rows(
      `select title,severity,resolved_at from security_incidents
        where team=$1 and status in ('resolved','closed')
          and resolved_at > now() - interval '7 days'
        order by resolved_at desc limit 20`,
      team,
    ),
    rows(
      `select m.title,m.starts_at,m.ends_at,m.service_id,s.name service
         from status_maintenance m
         left join status_services s on s.id=m.service_id
        where m.team=$1 and m.ends_at > $2
          and m.starts_at < $2::timestamptz + interval '30 days'
        order by m.starts_at limit 20`,
      team, now.toISOString(),
    ),
  ]);
  const windows = maintenance.map((m) => ({
    title: m.title,
    service: m.service || null,
    service_id: m.service_id == null ? null : Number(m.service_id),
    starts_at: m.starts_at,
    ends_at: m.ends_at,
    state: maintenanceState(m, now),
  }));
  const publicServices = services.map((s) => {
    const needle = s.name.toLowerCase();
    const matching = active.filter((i) =>
      (s.slo_id && i.group_key === "slo:" + s.slo_id) ||
      i.title.toLowerCase().includes(needle) ||
      (i.summary || "").toLowerCase().includes(needle));
    const worstIncident = matching
      .map((i) => i.severity)
      .filter((sev) => SEVERITY_MAP[sev])
      .sort((a, b) => RANK[SEVERITY_MAP[b]] - RANK[SEVERITY_MAP[a]])[0];
    return {
      name: s.name,
      description: s.description,
      status: deriveServiceStatus({
        manual: s.manual_status,
        maintenanceActive: windows.some((w) =>
          w.state === "active" &&
          (w.service_id === null || w.service_id === Number(s.id))),
        sloStatus: s.slo_id ? s.slo_status : undefined,
        incidentSeverity: worstIncident,
      }),
    };
  });
  return {
    title: page.title,
    description: page.description,
    slug: page.slug,
    overall: overallStatus(publicServices),
    services: publicServices,
    active_incidents: active.map((i) => ({
      title: i.title, severity: i.severity, started_at: i.first_seen,
    })),
    recent_incidents: recent.map((i) => ({
      title: i.title, severity: i.severity, resolved_at: i.resolved_at,
    })),
    maintenance: windows.map(({ service_id, ...rest }) => rest),
    updated_at: now.toISOString(),
  };
}

const NOT_FOUND_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Status page not found</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f6fb;color:#14264a;font:16px/1.55 system-ui,sans-serif}main{max-width:420px;margin:24px;padding:32px;background:#fff;border:1px solid #dfe7f2;border-top:4px solid #c6a15b;border-radius:20px;box-shadow:0 16px 40px rgb(16 36 71/.10);text-align:center}h1{margin:0 0 8px;font-size:1.5rem}p{margin:0;color:#5a6b84}</style></head><body><main><h1>Status page not found</h1><p>This status page does not exist or is not published.</p></main></body></html>`;
function notFound(res) {
  res.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  return res.status(404).type("html").send(NOT_FOUND_HTML);
}

export function installStatusPagePublic(app, deps) {
  const hits = new Map();
  app.get("/status/:slug", async (req, res) => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const minute = Math.floor(Date.now() / 60_000);
    const key = ip + ":" + minute;
    const count = (hits.get(key) || 0) + 1;
    hits.set(key, count);
    if (hits.size > 10_000) hits.clear();
    if (count > 120) return res.status(429).type("text").send("Too many requests");
    let slug;
    try {
      slug = validateSlug(req.params.slug);
    } catch {
      return notFound(res);
    }
    const payload = await publicPayload(deps, slug).catch(() => null);
    if (!payload) return notFound(res);
    res.set("Cache-Control", "public, max-age=30");
    if (req.query.format === "json") return res.json(payload);
    res.set(
      "Content-Security-Policy",
      "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; frame-ancestors 'none'",
    );
    return res.type("html").send(renderStatusHtml(payload));
  });
}

export function installStatusPageAdmin(app, { one, rows, allow, check, event, origin }) {
  const base = "/api/operations/status-page";
  app.get(base, allow("Operations"), async (req, res) => {
    const team = req.user.team;
    const [page, services, maintenance, slos] = await Promise.all([
      one("select slug,enabled,title,description,updated_at from status_pages where team=$1", team),
      rows(
        `select s.id,s.name,s.description,s.slo_id,s.manual_status,s.sort,d.name slo_name
           from status_services s left join slo_definitions d on d.id=s.slo_id
          where s.team=$1 order by s.sort,s.name`, team),
      rows(
        `select m.id,m.title,m.service_id,m.starts_at,m.ends_at,s.name service
           from status_maintenance m left join status_services s on s.id=m.service_id
          where m.team=$1 and m.ends_at > now() - interval '7 days'
          order by m.starts_at`, team),
      rows("select id,name,service from slo_definitions where team=$1 order by name", team),
    ]);
    res.json({
      admin: req.user.role === "admin",
      page: page || null,
      public_url: page ? origin + "/status/" + page.slug : null,
      services: services.map((s) => ({
        ...s, id: Number(s.id), slo_id: s.slo_id == null ? null : Number(s.slo_id),
      })),
      maintenance: maintenance.map((m) => ({
        ...m, id: Number(m.id),
        service_id: m.service_id == null ? null : Number(m.service_id),
        state: maintenanceState(m),
      })),
      slos: slos.map((s) => ({ ...s, id: Number(s.id) })),
    });
  });

  app.post(base, allow("Operations"), async (req, res) => {
    check(req.user.role === "admin", "Administrator access required", 403);
    const team = req.user.team;
    const action = req.body?.action;
    const valid = ["save-page", "create-service", "update-service", "delete-service",
      "create-maintenance", "delete-maintenance"];
    check(valid.includes(action), "Invalid action", 400);
    const id = () => {
      const n = Number(req.body.id);
      check(Number.isSafeInteger(n) && n > 0, "Invalid id", 400);
      return n;
    };
    try {
      if (action === "save-page") {
        const page = validatePage(req.body);
        await one(
          `insert into status_pages(team,slug,enabled,title,description,updated_by)
           values($1,$2,$3,$4,$5,$6)
           on conflict(team) do update set slug=$2,enabled=$3,title=$4,
             description=$5,updated_by=$6,updated_at=now()
           returning slug`,
          team, page.slug, page.enabled, page.title, page.description, req.user.id,
        );
        await event(req, "Operations",
          (page.enabled ? "Enabled" : "Saved") + " public status page /status/" + page.slug);
        return res.json({ ok: true, public_url: origin + "/status/" + page.slug });
      }
      if (action === "create-service" || action === "update-service") {
        const service = validateService(req.body);
        if (service.slo_id) {
          const slo = await one(
            "select id from slo_definitions where id=$1 and team=$2",
            service.slo_id, team);
          check(slo, "Linked SLO not found in this workspace", 400);
        }
        if (action === "create-service") {
          const { count } = await one(
            "select count(*)::int count from status_services where team=$1", team);
          check(count < MAX_SERVICES, "This workspace already has " + MAX_SERVICES + " services", 409);
          const created = await one(
            `insert into status_services(team,name,description,slo_id,manual_status,sort)
             values($1,$2,$3,$4,$5,$6) returning id`,
            team, service.name, service.description, service.slo_id,
            service.manual_status, service.sort);
          await event(req, "Operations", "Added status service " + service.name);
          return res.json({ ok: true, id: Number(created.id) });
        }
        const updated = await one(
          `update status_services set name=$2,description=$3,slo_id=$4,
             manual_status=$5,sort=$6,updated_at=now()
           where id=$1 and team=$7 returning id`,
          id(), service.name, service.description, service.slo_id,
          service.manual_status, service.sort, team);
        check(updated, "Service not found in this workspace", 404);
        await event(req, "Operations", "Updated status service " + service.name);
        return res.json({ ok: true });
      }
      if (action === "delete-service") {
        const removed = await one(
          "delete from status_services where id=$1 and team=$2 returning name",
          id(), team);
        check(removed, "Service not found in this workspace", 404);
        await event(req, "Operations", "Deleted status service " + removed.name);
        return res.json({ ok: true });
      }
      if (action === "create-maintenance") {
        const window = validateMaintenance(req.body);
        if (window.service_id) {
          const service = await one(
            "select id from status_services where id=$1 and team=$2",
            window.service_id, team);
          check(service, "Maintenance service not found in this workspace", 400);
        }
        const { count } = await one(
          "select count(*)::int count from status_maintenance where team=$1 and ends_at > now()",
          team);
        check(count < MAX_MAINTENANCE, "Too many upcoming maintenance windows", 409);
        const created = await one(
          `insert into status_maintenance(team,service_id,title,starts_at,ends_at,created_by)
           values($1,$2,$3,$4,$5,$6) returning id`,
          team, window.service_id, window.title, window.starts_at,
          window.ends_at, req.user.id);
        await event(req, "Operations", "Scheduled maintenance " + window.title);
        return res.json({ ok: true, id: Number(created.id) });
      }
      const removed = await one(
        "delete from status_maintenance where id=$1 and team=$2 returning title",
        id(), team);
      check(removed, "Maintenance window not found in this workspace", 404);
      await event(req, "Operations", "Deleted maintenance " + removed.title);
      return res.json({ ok: true });
    } catch (error) {
      if (error.code === "23505")
        check(false, "That slug or service name is already in use", 409);
      if (error.public) throw error;
      check(false, error.message, 400);
    }
  });
}
