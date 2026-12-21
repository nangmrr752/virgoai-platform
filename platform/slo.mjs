import { monitoring } from "./monitoring.mjs";
import { sanitize } from "./operations.mjs";
import { effectiveOnCall, rotationSettings } from "./rotation.mjs";

// SLO / error-budget tracking per workspace, computed from the workspace's
// existing Prometheus connection. An SLO query is a single PromQL ratio
// returning the SLI as 0..1 (good / total) and must contain a {{window}}
// placeholder: Virgo substitutes the SLO window (7d/30d) for the budget
// figure and a short burn window (6h) for the burn rate, so one query
// serves both. Checks run on read (short in-memory cache) and, for SLOs
// with alerting enabled, from a background checker; a breaching SLO opens
// one Security incident (deduped by group key), notifies through the
// workspace incident channels, and auto-resolves while still unassigned —
// the same semantics as Alertmanager deliveries.

export const BURN_WINDOW = "6h";
const OPEN = ["open", "triaged", "awaiting_approval"];
const RANK = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };
const MAX_SLOS = 50;
const CACHE_MS = 60_000;
const SNAPSHOT_MS = 5 * 60_000;

function bad(message) {
  throw Object.assign(Error(message), { status: 400, public: true });
}

const text = (value, label, max) => {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    bad(label + " must be 1–" + max + " characters");
  return value.trim();
};
const num = (value, label, min, max) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max)
    bad(label + " must be between " + min + " and " + max);
  return n;
};

// Validate and normalize an SLO definition from the admin editor. The query
// is admin-authored PromQL against the workspace's own read-only Prometheus
// token; it is bounded by length, a query timeout and a single-series
// result check, and the only substitution is {{window}}.
export function validateSlo(input = {}) {
  const query = text(input.query, "PromQL query", 1000);
  if (!query.includes("{{window}}"))
    bad("PromQL query must contain {{window}}, e.g. avg_over_time(up[{{window}}])");
  if (/\{\{(?!window\}\})/.test(query))
    bad("Only the {{window}} placeholder is supported in the PromQL query");
  if (/[\u0000-\u001f;]/.test(query))
    bad("PromQL query contains unsupported characters");
  const burn_warning = num(input.burn_warning ?? 2, "Burn warning threshold", 0.1, 100);
  const burn_critical = num(input.burn_critical ?? 6, "Burn critical threshold", 0.2, 1000);
  if (burn_critical <= burn_warning)
    bad("Burn critical threshold must be above the warning threshold");
  const window_days = Number(input.window_days ?? 30);
  if (![7, 30].includes(window_days)) bad("Window must be 7 or 30 days");
  return {
    name: text(input.name, "Name", 80),
    service: text(input.service, "Service", 80),
    connection: text(input.connection, "Prometheus connection", 60),
    target: num(input.target, "Target %", 50, 99.999),
    window_days,
    query,
    burn_warning,
    burn_critical,
    budget_low: num(input.budget_low ?? 25, "Budget-low threshold %", 0.1, 100),
    alert_enabled: input.alert_enabled === true,
  };
}

export function sloQuery(query, window) {
  return query.replaceAll("{{window}}", window);
}

// Pure budget math. sli/burnSli are 0..1 ratios over the SLO window and the
// burn window; burnSli may be null when the short window has no data.
// budget_remaining is a percentage of the allowed error budget: 100 at a
// perfect SLI, 0 exactly at target, negative once the budget is spent.
// burn_rate is the recent error ratio divided by the allowed error ratio:
// 1 consumes budget exactly as fast as the window allows.
export function evaluateSlo(def, sli, burnSli) {
  const allowed = 1 - Number(def.target) / 100;
  const budget_remaining = (1 - (1 - sli) / allowed) * 100;
  const burn_rate =
    burnSli == null ? null : (1 - burnSli) / allowed;
  const status =
    budget_remaining <= 0 ||
    (burn_rate != null && burn_rate >= Number(def.burn_critical))
      ? "critical"
      : budget_remaining < Number(def.budget_low) ||
          (burn_rate != null && burn_rate >= Number(def.burn_warning))
        ? "warning"
        : "ok";
  // Alerting fires on the two hard conditions, not on warning burn alone.
  const breaching =
    budget_remaining < Number(def.budget_low) ||
    (burn_rate != null && burn_rate >= Number(def.burn_critical));
  const severity =
    budget_remaining <= 0 ||
    (burn_rate != null && burn_rate >= Number(def.burn_critical))
      ? "critical"
      : "high";
  return { sli, budget_remaining, burn_rate, status, breaching, severity };
}

const round = (n, places = 4) =>
  n == null ? null : Math.round(n * 10 ** places) / 10 ** places;
const pct = (n) => (n == null ? "—" : n.toFixed(2) + "%");

function publicDef(row) {
  return {
    id: Number(row.id),
    name: row.name,
    service: row.service,
    connection: row.connection,
    target: Number(row.target),
    window_days: row.window_days,
    query: row.query,
    burn_warning: Number(row.burn_warning),
    burn_critical: Number(row.burn_critical),
    budget_low: Number(row.budget_low),
    alert_enabled: row.alert_enabled,
    updated_at: row.updated_at,
  };
}

export function createSloService({ pool, one, rows, settings, notify, request }) {
  const cache = new Map();

  async function audit(team, action) {
    await one(
      "insert into audit_log(person,team,module,action) values(null,$1,'Operations',$2) returning id",
      team,
      action.slice(0, 240),
    ).catch(() => {});
  }

  // One live check. Never invents numbers: any failure is an explicit
  // error state with null figures.
  async function check(def, { refresh = false } = {}) {
    const key = def.id + ":" + new Date(def.updated_at).getTime();
    const hit = cache.get(key);
    if (!refresh && hit && Date.now() - hit.at < CACHE_MS) return hit.result;
    const result = await runCheck(def).catch(() => ({
      status: "error",
      error: "Prometheus unreachable or the query failed. Check the connection and query.",
      sli: null,
      budget_remaining: null,
      burn_rate: null,
      checked_at: new Date().toISOString(),
      incident: null,
    }));
    cache.set(key, { at: Date.now(), result });
    return result;
  }

  async function runCheck(def) {
    const checked_at = new Date().toISOString();
    const fail = (error) => ({
      status: "error",
      error,
      sli: null,
      budget_remaining: null,
      burn_rate: null,
      checked_at,
      incident: null,
    });
    const saved = await settings.read("prometheus", def.connection).catch(() => null);
    if (!saved?.enabled || saved.team !== def.team)
      return fail("Prometheus connection unavailable in this workspace.");
    const reader = monitoring("prometheus", saved, request);
    const sli = await reader.query(sloQuery(def.query, def.window_days + "d"));
    if (sli == null)
      return fail("No data returned for the SLO window. Check the query and scrape targets.");
    if (sli < -1e-9 || sli > 1 + 1e-9)
      return fail("Query must return a single ratio between 0 and 1 (good / total).");
    // Burn is best-effort: a short window with no samples yet must not hide
    // the budget figure, it just leaves burn_rate unknown.
    let burnSli = null;
    try {
      const value = await reader.query(sloQuery(def.query, BURN_WINDOW));
      if (value != null && value >= -1e-9 && value <= 1 + 1e-9) burnSli = value;
    } catch {}
    const math = evaluateSlo(
      def,
      Math.min(1, Math.max(0, sli)),
      burnSli == null ? null : Math.min(1, Math.max(0, burnSli)),
    );
    await snapshot(def, math).catch(() => {});
    let incident = null;
    if (def.alert_enabled) {
      const events = await applyAlert(def, math).catch(() => []);
      incident = events.incident || null;
      if (events.length)
        Promise.resolve(notify?.(def.team, events)).catch(() => {});
    }
    if (!incident) {
      const open = await one(
        "select id,status from security_incidents where team=$1 and group_key=$2 and status=any($3) order by id desc limit 1",
        def.team,
        "slo:" + def.id,
        OPEN,
      ).catch(() => null);
      incident = open ? { id: Number(open.id), status: open.status } : null;
    }
    return {
      status: math.status,
      error: null,
      sli: round(math.sli, 6),
      budget_remaining: round(math.budget_remaining),
      burn_rate: round(math.burn_rate),
      burn_window: BURN_WINDOW,
      checked_at,
      incident,
    };
  }

  async function snapshot(def, math) {
    // Scheduled and interactive refreshes may overlap across replicas.
    // Lock first, then check the window with the database's own clock.
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("select id from slo_definitions where id=$1 for update", [def.id]);
      const result = await client.query(
        `insert into slo_snapshots(slo_id,team,sli,budget_remaining,burn_rate,status)
         select id,team,$3,$4,$5,$6 from slo_definitions
         where id=$1 and team=$2 and not exists (
           select 1 from slo_snapshots where slo_id=$1
           and checked_at > now() - $7::int * interval '1 millisecond'
         )`,
        [def.id, def.team, math.sli, math.budget_remaining, math.burn_rate, math.status, SNAPSHOT_MS],
      );
      if (result.rowCount)
        await client.query(
          "delete from slo_snapshots where slo_id=$1 and checked_at < now() - make_interval(days => $2)",
          [def.id, def.window_days + 7],
        );
      await client.query("commit");
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }

  // Mirror Alertmanager semantics: one open incident per SLO (group key),
  // notify on creation and on auto-resolve only, auto-resolve while the
  // incident is still open and unassigned, rotation auto-assign included.
  async function applyAlert(def, math) {
    const events = [];
    const group = "slo:" + def.id;
    const title = sanitize("SLO · " + def.name + " error budget at risk").slice(0, 220);
    const summary = sanitize(
      `${def.service} · target ${Number(def.target)}% over ${def.window_days}d · ` +
        `SLI ${pct(math.sli * 100)} · budget remaining ${pct(math.budget_remaining)} · ` +
        `burn rate ${math.burn_rate == null ? "unknown" : math.burn_rate.toFixed(2) + "×"} (${BURN_WINDOW})`,
    ).slice(0, 2000);
    const resource = {
      slo_id: Number(def.id),
      service: def.service,
      connection: def.connection,
      target: Number(def.target),
      window_days: def.window_days,
      sli: round(math.sli, 6),
      budget_remaining: round(math.budget_remaining),
      burn_rate: round(math.burn_rate),
    };
    const client = await pool.connect();
    try {
      await client.query("begin");
      const run = async (sql, ...params) => (await client.query(sql, params)).rows[0];
      if (!math.breaching) {
        const incident = await run(
          "select * from security_incidents where team=$1 and group_key=$2 and status=any($3) order by id desc limit 1 for update",
          def.team,
          group,
          OPEN,
        );
        if (incident) {
          await run(
            `insert into security_events(team,incident_id,source,fingerprint,occurred_at,severity,category,summary,message,resource)
             values($1,$2,'SLO',$3,now(),$4,'Monitoring',$5,$6,$7)
             on conflict(team,source,fingerprint) do update set last_seen=now() returning id`,
            def.team,
            incident.id,
            group + ":resolved:" + incident.id,
            math.severity,
            title,
            "SLO check recovered: " + summary,
            resource,
          );
          if (incident.status === "open" && !incident.assigned_to) {
            await run(
              `update security_incidents set status='resolved',resolved_at=now(),
               resolution='Auto-resolved by SLO check (budget recovered)',next_escalation_at=null,updated_at=now() where id=$1`,
              incident.id,
            );
            events.push({
              kind: "resolved",
              incident: { ...incident, id: Number(incident.id), source: "SLO" },
              alert: { name: def.name, fingerprint: group },
            });
          } else events.incident = { id: Number(incident.id), status: incident.status };
        }
        await client.query("commit");
        return events;
      }
      const rotation = rotationSettings(
        (await run("select config from workspace_notifications where team=$1", def.team))
          ?.config || {},
      );
      const holderId = rotation ? effectiveOnCall(rotation) : null;
      const holder = holderId
        ? await run(
            `select id,email from people where team=$1 and role!='disabled' and
             (role in ('admin','analyst') or access_grants(team,id) ? 'Security') and id=$2`,
            def.team,
            holderId,
          )
        : null;
      const assignee = rotation?.auto_assign && holder ? holder.id : null;
      let incident = await run(
        `insert into security_incidents(team,group_key,source,title,severity,summary,first_seen,last_seen,occurrence_count,assigned_to)
         values($1,$2,'SLO',$3,$4,$5,now(),now(),1,$6)
         on conflict (team,group_key) where status in ('open','triaged','awaiting_approval')
         do nothing returning id`,
        def.team,
        group,
        title,
        math.severity,
        summary,
        assignee,
      );
      if (incident) {
        events.push({
          kind: "created",
          incident: {
            id: Number(incident.id),
            title,
            severity: math.severity,
            summary,
            assigned_to: assignee,
            on_call: holder?.email || null,
            source: "SLO",
          },
          alert: { name: def.name, fingerprint: group },
        });
      } else {
        incident = await run(
          "select id,severity,status from security_incidents where team=$1 and group_key=$2 and status=any($3) order by id desc limit 1 for update",
          def.team,
          group,
          OPEN,
        );
        await run(
          `update security_incidents set last_seen=now(),updated_at=now(),
           severity=case when $1 then $2 else severity end,summary=$3 where id=$4`,
          RANK[math.severity] > RANK[incident.severity],
          math.severity,
          summary,
          incident.id,
        );
      }
      const evidence = await run(
        `insert into security_events(team,incident_id,source,fingerprint,occurred_at,severity,category,summary,message,resource)
         values($1,$2,'SLO',$3,now(),$4,'Monitoring',$5,$6,$7)
         on conflict(team,source,fingerprint) do update set last_seen=now() returning id`,
        def.team,
        incident.id,
        group + ":incident:" + incident.id,
        math.severity,
        title,
        summary,
        resource,
      );
      await run(
        "insert into security_incident_events(incident_id,event_id) values($1,$2) on conflict do nothing",
        incident.id,
        evidence.id,
      );
      events.incident = {
        id: Number(incident.id),
        status: incident.status || "open",
      };
      await client.query("commit");
      if (events.length)
        await audit(def.team, `SLO alert · ${events[0].kind} incident #${incident.id} · ${def.name}`);
      return events;
    } catch (error) {
      await client.query("rollback").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function list(team, { refresh = false } = {}) {
    const defs = await rows(
      "select * from slo_definitions where team=$1 order by name limit $2",
      team,
      MAX_SLOS,
    );
    return Promise.all(
      defs.map(async (row) => {
        const [result, trend] = await Promise.all([
          check(row, { refresh }),
          rows(
            `select checked_at,budget_remaining,sli from slo_snapshots
             where slo_id=$1 order by checked_at desc limit 48`,
            row.id,
          ).catch(() => []),
        ]);
        return {
          ...publicDef(row),
          check: result,
          trend: trend
            .reverse()
            .map((s) => ({
              t: s.checked_at,
              budget_remaining: round(Number(s.budget_remaining)),
              sli: round(Number(s.sli), 6),
            })),
        };
      }),
    );
  }

  // Background checker for alert-enabled SLOs, so incidents open and
  // auto-resolve without anyone viewing Operations. Replica-safe through
  // the open-incident unique index; repeats only refresh last-seen.
  let running = false;
  async function tick() {
    if (running) return { checked: 0 };
    running = true;
    try {
      const defs = await rows(
        "select * from slo_definitions where alert_enabled order by id limit 100",
      );
      for (const def of defs) await check(def, { refresh: true }).catch(() => {});
      return { checked: defs.length };
    } finally {
      running = false;
    }
  }
  function start(intervalMs = 300_000) {
    const timer = setInterval(() => tick().catch(() => {}), intervalMs);
    timer.unref();
    const initial = setTimeout(() => tick().catch(() => {}), intervalMs);
    initial.unref();
    return timer;
  }

  return { check, list, tick, start };
}

export function installSlos(app, { pool, one, rows, settings, allow, check, event, notify }) {
  const service = createSloService({ pool, one, rows, settings, notify });
  const base = "/api/operations/slos";
  app.get(base, allow("Operations"), async (req, res) => {
    const connections = await rows(
      "select name from settings where enabled and kind='prometheus' and config->>'team'=$1 order by name",
      req.user.team,
    );
    res.json({
      admin: req.user.role === "admin",
      connections: connections.map((c) => c.name),
      slos: await service.list(req.user.team, {
        refresh: req.query.refresh === "1",
      }),
    });
  });
  app.post(base, allow("Operations"), async (req, res) => {
    check(req.user.role === "admin", "Administrator access required", 403);
    const action = req.body?.action;
    check(["create", "update", "delete"].includes(action), "Invalid action", 400);
    const team = req.user.team;
    if (action === "delete") {
      const id = Number(req.body.id);
      check(Number.isSafeInteger(id) && id > 0, "Invalid SLO", 400);
      const removed = await one(
        "delete from slo_definitions where id=$1 and team=$2 returning name",
        id,
        team,
      );
      check(removed, "SLO not found in this workspace", 404);
      await event(req, "Operations", "Deleted SLO " + removed.name);
      return res.json({ ok: true });
    }
    let def;
    try {
      def = validateSlo(req.body);
    } catch (error) {
      check(false, error.message, 400);
    }
    const connection = await settings
      .read("prometheus", def.connection)
      .catch(() => null);
    check(
      connection?.enabled && connection.team === team,
      "Choose a Prometheus connection configured for this workspace",
      400,
    );
    const values = [
      team,
      def.name,
      def.service,
      def.connection,
      def.target,
      def.window_days,
      def.query,
      def.burn_warning,
      def.burn_critical,
      def.budget_low,
      def.alert_enabled,
    ];
    try {
      if (action === "create") {
        const { count } = await one(
          "select count(*)::int count from slo_definitions where team=$1",
          team,
        );
        check(count < MAX_SLOS, "This workspace already has " + MAX_SLOS + " SLOs", 409);
        const created = await one(
          `insert into slo_definitions(team,name,service,connection,target,window_days,query,
             burn_warning,burn_critical,budget_low,alert_enabled,created_by)
           values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
          ...values,
          req.user.id,
        );
        await event(req, "Operations", "Created SLO " + def.name);
        return res.json({ ok: true, id: Number(created.id) });
      }
      const id = Number(req.body.id);
      check(Number.isSafeInteger(id) && id > 0, "Invalid SLO", 400);
      const updated = await one(
        `update slo_definitions set name=$2,service=$3,connection=$4,target=$5,window_days=$6,
           query=$7,burn_warning=$8,burn_critical=$9,budget_low=$10,alert_enabled=$11,updated_at=now()
         where id=$1 and team=$12 returning id`,
        id,
        ...values.slice(1),
        team,
      );
      check(updated, "SLO not found in this workspace", 404);
      await event(req, "Operations", "Updated SLO " + def.name);
      return res.json({ ok: true, id });
    } catch (error) {
      if (error.code === "23505")
        check(false, "An SLO with this name already exists in this workspace", 409);
      throw error;
    }
  });
  return service;
}
