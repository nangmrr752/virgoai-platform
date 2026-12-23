// AI incident commander: deterministic auto-triage brief per incident.
// Severity suggestion, duplicate detection, on-call assignment proposal,
// RCA/remediation links, comms drafts, timeline + voice brief, and a
// commander checklist. Nothing is applied automatically: every proposed
// action needs a human approval, and applying severity/assignment needs
// an administrator. No shell, no external sends from this module.
import { effectiveOnCall, rotationSettings } from "./rotation.mjs";
import { redactExcerpt, tokensOf } from "./root-cause.mjs";

const SEVERITIES = ["info", "low", "medium", "high", "critical"];
const rank = (s) => Math.max(0, SEVERITIES.indexOf(String(s || "low").toLowerCase()));

export function suggestSeverity(incident, signals = {}) {
  let score = rank(incident.severity);
  const reasons = [`reported severity ${incident.severity || "low"}`];
  const text = `${incident.title || ""} ${incident.summary || ""}`.toLowerCase();
  if (/\b(outage|down|unavailable|data loss|corruption|breach|oomkilled|panic)\b/.test(text)) {
    score = Math.max(score, 4); reasons.push("impact keywords in title/summary");
  } else if (/\b(error|failed|timeout|crashloop|unhealthy|5xx)\b/.test(text)) {
    score = Math.max(score, 3); reasons.push("failure keywords in title/summary");
  }
  if ((incident.occurrence_count || 1) >= 10) { score = Math.min(4, score + 1); reasons.push(`${incident.occurrence_count} occurrences`); }
  if (signals.sloCritical) { score = Math.min(4, score + 1); reasons.push("linked SLO critical / budget burning"); }
  if (signals.openRelated >= 3) { score = Math.min(4, score + 1); reasons.push(`${signals.openRelated} related open incidents`); }
  if (signals.changeBefore) reasons.push("a change deployed shortly before this incident");
  const severity = SEVERITIES[score];
  return { severity, changed: severity !== incident.severity, reasons };
}

export function findDuplicates(incident, others = []) {
  const mine = tokensOf(incident.title, incident.summary);
  return others
    .filter((o) => String(o.id) !== String(incident.id))
    .map((o) => {
      const theirs = tokensOf(o.title, o.summary);
      const shared = [...mine].filter((t) => theirs.has(t)).length;
      const union = new Set([...mine, ...theirs]).size || 1;
      const score = Math.round((shared / union) * 100) / 100;
      const sameSource = o.source && o.source === incident.source;
      return { id: o.id, title: o.title, status: o.status, severity: o.severity, score, sameSource,
        likely: score >= 0.45 || (sameSource && score >= 0.3) };
    })
    .filter((d) => d.score >= 0.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

export const CHECKLIST = [
  { key: "ack", role: "Commander", label: "Acknowledge and name the incident commander" },
  { key: "roles", role: "Commander", label: "Assign comms lead and operations lead" },
  { key: "impact", role: "Operations", label: "Confirm customer impact and affected services" },
  { key: "rca", role: "Operations", label: "Run root-cause copilot and review hypotheses" },
  { key: "remediation", role: "Operations", label: "Propose remediation plan for approval" },
  { key: "comms", role: "Comms", label: "Post status-page / Slack update from the draft" },
  { key: "cadence", role: "Comms", label: "Set update cadence until resolved" },
  { key: "verify", role: "Commander", label: "Verify recovery (health/SLO) before resolving" },
  { key: "postmortem", role: "Commander", label: "Draft postmortem and action items" },
];

export function buildBrief(incident, ctx = {}) {
  const severity = suggestSeverity(incident, ctx.signals || {});
  const duplicates = findDuplicates(incident, ctx.others || []);
  const oncall = ctx.oncall || null;
  const actions = [];
  if (severity.changed)
    actions.push({ key: "severity", label: `Set severity to ${severity.severity}`, detail: severity.reasons.join("; "), status: "proposed" });
  if (oncall && !incident.assigned_to)
    actions.push({ key: "assign", label: `Assign on-call ${oncall.email}`, detail: "Current rotation holder", status: "proposed", owner: oncall.id });
  if (duplicates.some((d) => d.likely))
    actions.push({ key: "link_duplicate", label: `Link likely duplicate #${duplicates.find((d) => d.likely).id}`, detail: "Review before linking; commander never merges incidents", status: "proposed" });
  actions.push({ key: "rca", label: "Generate root-cause analysis", detail: "Evidence-cited hypotheses in the panel below", status: "proposed", link: "#root-cause" });
  actions.push({ key: "remediation", label: "Propose remediation plan", detail: "Safe catalog actions, approval-gated", status: "proposed", link: "#remediation" });
  const title = redactExcerpt(incident.title || "Incident", 160);
  const brief = [
    `Incident #${incident.id}: ${title}.`,
    `Severity ${incident.severity || "low"}${severity.changed ? `, commander suggests ${severity.severity} (${severity.reasons.join("; ")})` : ""}.`,
    `Status ${incident.status || "open"}, source ${incident.source || "unknown"}, ${incident.occurrence_count || 1} occurrence${(incident.occurrence_count || 1) === 1 ? "" : "s"}.`,
    oncall ? `On-call: ${oncall.email}.` : "No on-call rotation holder found.",
    duplicates.length ? `Possible duplicates: ${duplicates.map((d) => "#" + d.id).join(", ")}.` : "No likely duplicates.",
    ctx.latestRca ? `Latest root-cause analysis v${ctx.latestRca.version} exists.` : "No root-cause analysis yet.",
    ctx.latestPlan ? `Latest remediation plan v${ctx.latestPlan.version} (${ctx.latestPlan.status}).` : "No remediation plan yet.",
    "Next: acknowledge, confirm impact, run root-cause, propose remediation, post a comms update.",
  ].join(" ");
  const comms = {
    status: `Investigating: ${title}. Our team is working on it and will update shortly. (Incident #${incident.id}, severity ${severity.severity})`,
    slack: `:rotating_light: Incident #${incident.id} — ${title}\nSeverity: ${severity.severity} · Status: ${incident.status || "open"}${oncall ? `\nOn-call: ${oncall.email}` : ""}\nCommander brief is ready in Virgo Security → incident #${incident.id}.`,
  };
  return {
    severity, duplicates, oncall, actions, brief, voiceBrief: brief, comms,
    checklist: CHECKLIST.map((c) => ({ ...c, done: false })),
    roles: { commander: oncall?.email || null, comms: null, operations: incident.assigned_to ? "assigned owner" : oncall?.email || null },
    timeline: (ctx.timeline || []).slice(0, 12),
  };
}

const eligible = `team=$1 and role!='disabled' and (role in ('admin','analyst') or access_grants(team,id) ? 'Security')`;

export function installCommander({ app, one, rows, check, event, incidentForUser }) {
  const path = "/api/security/incidents/:id/commander";
  async function gather(incident) {
    const [others, journal, rca, plan, notif, sloBad, changes] = await Promise.all([
      rows(`select id,title,source,severity,status,summary,occurrence_count from security_incidents
            where team=$1 and id<>$2 and status not in ('resolved','closed') order by last_seen desc limit 30`,
        incident.team, incident.id).catch(() => []),
      rows(`select j.action,j.body,j.created_at,p.email from incident_journal j left join people p on p.id=j.author
            where j.incident_id=$1 order by j.id desc limit 12`, incident.id).catch(() => []),
      one("select version,source,summary,created_at from incident_root_cause where incident_id=$1 order by version desc limit 1", incident.id).catch(() => null),
      one("select version,status,title,created_at from remediation_plans where incident_id=$1 order by version desc limit 1", incident.id).catch(() => null),
      one("select config from workspace_notifications where team=$1", incident.team).catch(() => null),
      one(`select count(*)::int n from slo_definitions d join lateral (select status from slo_snapshots where slo_id=d.id order by checked_at desc limit 1) s on true
           where d.team=$1 and s.status='critical'`, incident.team).catch(() => null),
      rows(`select count(*)::int n from change_incident_links where incident_id=$1`, incident.id).catch(() => []),
    ]);
    const rotation = rotationSettings(notif?.config || {});
    const holderId = rotation ? effectiveOnCall(rotation) : null;
    const oncall = holderId
      ? await one("select id,email from people where " + eligible + " and id=$2", incident.team, holderId).catch(() => null)
      : null;
    return buildBrief(incident, {
      others, oncall, latestRca: rca, latestPlan: plan,
      timeline: journal.map((j) => ({ action: j.action, body: redactExcerpt(j.body, 240), at: j.created_at, by: j.email })),
      signals: { sloCritical: (sloBad?.n || 0) > 0, openRelated: others.length, changeBefore: (changes[0]?.n || 0) > 0 },
    });
  }
  async function latest(id) {
    return one("select * from incident_commander where incident_id=$1 order by version desc limit 1", id).catch(() => null);
  }
  async function generate(req, incident) {
    const brief = await gather(incident);
    const row = await one(
      `insert into incident_commander(incident_id,team,version,brief,created_by)
       values($1,$2,coalesce((select max(version) from incident_commander where incident_id=$1),0)+1,$3::jsonb,$4)
       returning id,version,brief,created_at`,
      incident.id, incident.team, JSON.stringify(brief), req.user.id);
    await event(req, "Security", "Commander brief generated · incident #" + incident.id);
    return row;
  }
  app.get(path, async (req, res) => {
    check(/^[1-9][0-9]{0,17}$/.test(req.params.id), "Invalid incident ID", 400);
    const incident = await incidentForUser(req.params.id, req.user);
    // Auto-triage: first view generates the brief if none exists yet.
    const row = (await latest(incident.id)) || (await generate(req, incident));
    res.json({ commander: row });
  });
  app.post(path + "/generate", async (req, res) => {
    const incident = await incidentForUser(req.params.id, req.user);
    res.status(201).json({ commander: await generate(req, incident) });
  });
  app.post(path + "/action", async (req, res) => {
    const incident = await incidentForUser(req.params.id, req.user);
    const { key, decision } = req.body || {};
    check(["approved", "rejected"].includes(decision), "Choose approved or rejected", 400);
    const row = await latest(incident.id);
    check(row, "Generate a commander brief first", 409);
    const brief = row.brief;
    const action = (brief.actions || []).find((a) => a.key === key);
    check(action, "Unknown commander action", 404);
    check(action.status === "proposed", "Action already decided", 409);
    if (decision === "approved" && ["severity", "assign"].includes(key)) {
      check(req.user.role === "admin", "Administrator approval required to apply this action", 403);
      if (key === "severity")
        await rows("update security_incidents set severity=$1,updated_at=now() where id=$2 and team=$3",
          brief.severity.severity, incident.id, incident.team);
      if (key === "assign" && action.owner)
        await rows("update security_incidents set assigned_to=$1,next_escalation_at=null,updated_at=now() where id=$2 and team=$3",
          action.owner, incident.id, incident.team);
      action.status = "applied";
    } else {
      action.status = decision;
    }
    action.decided_by = req.user.email;
    action.decided_at = new Date().toISOString();
    await rows("update incident_commander set brief=$1::jsonb where id=$2", JSON.stringify(brief), row.id);
    await rows("insert into incident_journal(incident_id,author,action,body) values($1,$2,$3,$4)",
      incident.id, req.user.id, "Commander action " + action.status, action.label);
    await event(req, "Security", `Commander action ${action.status} · incident #${incident.id}`);
    res.json({ commander: { ...row, brief } });
  });
  app.post(path + "/checklist", async (req, res) => {
    const incident = await incidentForUser(req.params.id, req.user);
    const { key, done } = req.body || {};
    const row = await latest(incident.id);
    check(row, "Generate a commander brief first", 409);
    const item = (row.brief.checklist || []).find((c) => c.key === key);
    check(item, "Unknown checklist item", 404);
    item.done = done === true;
    item.by = req.user.email;
    await rows("update incident_commander set brief=$1::jsonb where id=$2", JSON.stringify(row.brief), row.id);
    res.json({ commander: row });
  });
}
