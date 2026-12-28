// Terraform / Ansible change plans and drift snapshots.
// Operators paste or upload `terraform show -json <plan>` output or
// `ansible-playbook --check --diff` output (text or JSON callback).
// Virgo parses, risk-scores and snapshots the plan, compares it with
// the previous snapshot for drift, links it to the change calendar and
// records an approval decision. Virgo NEVER applies a plan: there is
// no terraform/ansible execution, no credentials and no shell here.
// Raw attribute values are not stored — only resource addresses,
// actions, changed attribute names and risk flags, so secrets in a
// plan file do not land in the database.

import { many } from "./text.mjs";
const MAX_RESOURCES = 1000;
const MAX_CONTENT = 200000;
const SENSITIVE = /(password|secret|token|private_key|credential|api_key)/i;
const EXPOSURE_VALUE = /^(0\.0\.0\.0\/0|::\/0|\*|public-read|public-read-write|allusers|allauthenticatedusers)$/i;
const RISKY_TYPE = /(security_group|firewall|iam_|policy|bucket|database|db_|rds|eks|gke|aks|vpc|subnet|route|load_balancer|alb|elb|kms|certificate|dns|record)/i;

function bad(message) {
  throw Object.assign(Error(message), { status: 400, public: true });
}
const text = (v, label, max, required = true) => {
  if (v == null || v === "") { if (required) bad(label + " is required"); return ""; }
  if (typeof v !== "string" || v.trim().length > max) bad(label + " must be at most " + max + " characters");
  const out = v.trim();
  if (required && !out) bad(label + " is required");
  return out;
};

function scanExposure(value, depth = 0) {
  if (depth > 6 || value == null) return false;
  if (typeof value === "string") return EXPOSURE_VALUE.test(value.trim());
  if (value === true) return false;
  if (Array.isArray(value)) return value.some((v) => scanExposure(v, depth + 1));
  if (typeof value === "object")
    return Object.entries(value).some(([k, v]) =>
      (/(public|acl|ingress|cidr|expose)/i.test(k) && (v === true || scanExposure(v, depth + 1))) ||
      scanExposure(v, depth + 1));
  return false;
}

function changedAttrs(before, after) {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  return [...keys].filter((k) =>
    JSON.stringify((before || {})[k]) !== JSON.stringify((after || {})[k])).slice(0, 40);
}

const amount = (total, word) => `${total} ${word}${total === 1 ? "" : "s"}`;

export function parseTerraformPlan(input) {
  let plan = input;
  if (typeof input === "string") {
    try { plan = JSON.parse(input); } catch { bad("Terraform plan must be JSON from `terraform show -json <planfile>`"); }
  }
  const changes = plan?.resource_changes;
  if (!Array.isArray(changes)) bad("Terraform plan JSON needs a resource_changes array (`terraform show -json`)");
  const resources = changes.slice(0, MAX_RESOURCES).map((rc) => {
    const actions = rc?.change?.actions || [];
    const action = actions.includes("delete") && actions.includes("create") ? "replace"
      : actions[0] || "no-op";
    const attrs = changedAttrs(rc?.change?.before, rc?.change?.after);
    return {
      address: String(rc.address || rc.type || "resource").slice(0, 240),
      type: String(rc.type || "").slice(0, 120),
      action,
      changed_attrs: attrs,
      destructive: action === "delete" || action === "replace",
      public_exposure: action !== "delete" && scanExposure(rc?.change?.after),
      sensitive: attrs.some((a) => SENSITIVE.test(a)),
      risky_type: RISKY_TYPE.test(String(rc.type || "")),
    };
  }).filter((r) => r.action !== "no-op");
  return { resources, truncated: changes.length > MAX_RESOURCES,
    terraform_version: plan.terraform_version || null };
}

export function parseAnsibleCheck(input) {
  if (typeof input !== "string") input = JSON.stringify(input);
  const trimmed = input.trim();
  if (trimmed.startsWith("{")) {
    let doc; try { doc = JSON.parse(trimmed); } catch { bad("Ansible JSON output is not valid JSON"); }
    const resources = [];
    for (const play of doc.plays || [])
      for (const task of play.tasks || [])
        for (const [host, result] of Object.entries(task.hosts || {})) {
          if (!result.changed && !result.failed) continue;
          resources.push(ansibleResource(task.task?.name || "task", host, result.failed ? "failed" : "update", result));
        }
    if (!doc.plays) bad("Ansible JSON needs a plays array (JSON callback output)");
    return { resources: resources.slice(0, MAX_RESOURCES), truncated: resources.length > MAX_RESOURCES };
  }
  const resources = [];
  let task = "task";
  for (const line of trimmed.split(/\r?\n/)) {
    const t = line.match(/^TASK \[(.+?)\]/); if (t) { task = t[1]; continue; }
    const m = line.match(/^(changed|failed|fatal): \[([^\]]+)\]/);
    if (m) resources.push(ansibleResource(task, m[2], m[1] === "changed" ? "update" : "failed", {}));
  }
  if (!resources.length && !/PLAY RECAP|PLAY \[/.test(trimmed))
    bad("Ansible output not recognised — paste `ansible-playbook --check --diff` output or JSON callback output");
  return { resources: resources.slice(0, MAX_RESOURCES), truncated: resources.length > MAX_RESOURCES };
}
function ansibleResource(task, host, action, result) {
  const label = `${task} @ ${host}`.slice(0, 240);
  return { address: label, type: "ansible_task", action,
    changed_attrs: result.diff ? ["diff"] : [],
    destructive: /(remove|delete|destroy|purge|absent)/i.test(task),
    public_exposure: /(0\.0\.0\.0\/0|public|allow all|ufw allow|firewall)/i.test(task),
    sensitive: SENSITIVE.test(task), risky_type: RISKY_TYPE.test(task) };
}

export function scoreIac(resources = []) {
  const n = (f) => resources.filter(f).length;
  const counts = {
    total: resources.length,
    create: n((r) => r.action === "create"), update: n((r) => r.action === "update"),
    delete: n((r) => r.action === "delete"), replace: n((r) => r.action === "replace"),
    failed: n((r) => r.action === "failed"),
    destructive: n((r) => r.destructive), public_exposure: n((r) => r.public_exposure),
    sensitive: n((r) => r.sensitive), risky_type: n((r) => r.risky_type),
  };
  const factors = [];
  const add = (key, label, points, detail) => { if (points) factors.push({ key, label, points, detail }); };
  const otherDestructive = Math.max(0, counts.destructive - counts.delete - counts.replace);
  add("destructive", "Destructive actions",
    Math.min(45, counts.delete * 18 + counts.replace * 14 + otherDestructive * 10),
    `${amount(counts.delete, "delete")}, ${amount(counts.replace, "replacement")}` +
    (otherDestructive ? `, ${amount(otherDestructive, "destructive task")}` : ""));
  add("exposure", "Public exposure", Math.min(35, counts.public_exposure * 20),
    `${amount(counts.public_exposure, "resource")} open to the public / 0.0.0.0/0`);
  add("failed", "Failed tasks", Math.min(25, counts.failed * 12), `${amount(counts.failed, "failed task")} in check mode`);
  add("sensitive", "Sensitive attributes", Math.min(15, counts.sensitive * 6),
    `${amount(counts.sensitive, "resource")} with changed secret-like attributes (values never stored)`);
  add("risky", "Network / IAM / data resources", Math.min(15, counts.risky_type * 4),
    `${amount(counts.risky_type, "network, IAM, database or DNS resource")}`);
  add("size", "Plan size", counts.total > 100 ? 15 : counts.total > 30 ? 10 : counts.total > 10 ? 5 : 0,
    `${amount(counts.total, "resource change")}`);
  const score = Math.max(0, Math.min(100, factors.reduce((s, f) => s + f.points, 0)));
  const level = score >= 70 ? "critical" : score >= 50 ? "high" : score >= 30 ? "medium" : "low";
  const gate = score >= 70 || counts.public_exposure > 0 && counts.destructive > 0 ? "block"
    : score >= 40 ? "caution" : "proceed";
  return { score, level, gate, counts, factors };
}

const fingerprint = (r) => [r.action, ...(r.changed_attrs || [])].join("|");
export function compareSnapshots(previous = [], current = []) {
  const before = new Map(previous.map((r) => [r.address, r]));
  const after = new Map(current.map((r) => [r.address, r]));
  const added = current.filter((r) => !before.has(r.address)).map((r) => r.address);
  const removed = previous.filter((r) => !after.has(r.address)).map((r) => r.address);
  const changed = current.filter((r) => before.has(r.address) &&
    fingerprint(before.get(r.address)) !== fingerprint(r)).map((r) => r.address);
  return { added: added.slice(0, 100), removed: removed.slice(0, 100),
    changed: changed.slice(0, 100),
    drifted: added.length + removed.length + changed.length };
}

const publicPlan = (row) => ({
  id: Number(row.id), kind: row.kind, name: row.name, service: row.service,
  environment: row.environment, risk_score: row.risk_score, risk_level: row.risk_level,
  gate: row.gate, summary: row.summary, resources: row.resources, drift: row.drift,
  approval_status: row.approval_status,
  approval: row.approved_at ? { by: row.approved_by_email || null, at: row.approved_at, reason: row.approval_reason } : null,
  change_id: row.change_id ? Number(row.change_id) : null,
  created_by: row.created_by_email || null, created_at: row.created_at,
});

export function installIac(app, { one, rows, allow, check, event }) {
  const base = "/api/operations/iac";
  async function list(team) {
    const plans = await rows(
      `select p.*, (select email from people where id=p.created_by) created_by_email,
              (select email from people where id=p.approved_by) approved_by_email
         from iac_plans p where p.team=$1 order by p.id desc limit 100`, team);
    return plans.map(publicPlan);
  }
  app.get(base, allow("Operations"), async (req, res) => {
    res.json({ admin: req.user.role === "admin", plans: await list(req.user.team) });
  });
  app.post(base, allow("Operations"), async (req, res) => {
    const team = req.user.team, admin = req.user.role === "admin";
    const action = req.body?.action;
    check(["ingest", "approve", "reject", "compare", "delete"].includes(action), "Invalid action", 400);
    const idOf = (key = "id") => {
      const id = Number(req.body[key]);
      check(Number.isSafeInteger(id) && id > 0, "Invalid plan", 400);
      return id;
    };
    if (action === "compare") {
      const [a, b] = await Promise.all([idOf("from"), idOf("to")].map((id) =>
        one("select * from iac_plans where id=$1 and team=$2", id, team)));
      check(a && b, "Plan not found in this workspace", 404);
      return res.json({ ok: true, drift: compareSnapshots(a.resources, b.resources),
        from: publicPlan(a), to: publicPlan(b) });
    }
    if (action === "delete") {
      check(admin, "Administrator access required", 403);
      const removed = await one("delete from iac_plans where id=$1 and team=$2 returning name", idOf(), team);
      check(removed, "Plan not found in this workspace", 404);
      await event(req, "Operations", "Deleted IaC plan " + removed.name);
      return res.json({ ok: true, plans: await list(team) });
    }
    if (action === "approve" || action === "reject") {
      check(admin, "Administrator approval required", 403);
      const plan = await one("select * from iac_plans where id=$1 and team=$2", idOf(), team);
      check(plan, "Plan not found in this workspace", 404);
      check(plan.approval_status === "pending", "Plan already decided", 409);
      const reason = text(req.body.reason, "Reason", 1000,
        action === "reject" || plan.gate === "block");
      await rows(`update iac_plans set approval_status=$2, approved_by=$3,
          approved_at=now(), approval_reason=$4 where id=$1`,
        plan.id, action === "approve" ? "approved" : "rejected", req.user.id, reason || null);
      await event(req, "Operations",
        `IaC plan ${action === "approve" ? "approved" : "rejected"} (${plan.gate}, risk ${plan.risk_score}) ${plan.name}` +
        (reason ? ": " + reason : "") + " — approval only, Virgo never applies");
      return res.json({ ok: true, plans: await list(team) });
    }
    // ingest
    const kind = req.body.kind;
    check(["terraform", "ansible"].includes(kind), "Choose terraform or ansible", 400);
    const name = text(req.body.name, "Name", 160);
    const service = text(req.body.service || name, "Service", 120);
    const environment = text(req.body.environment || "production", "Environment", 60);
    const content = req.body.content;
    check(typeof content === "string" && content.trim(), "Paste or upload plan output", 400);
    check(content.length <= MAX_CONTENT,
      "Plan output is too large (200 KB max) — trim it, e.g. `terraform show -json plan | jq '{resource_changes}'`", 400);
    const parsed = kind === "terraform" ? parseTerraformPlan(content) : parseAnsibleCheck(content);
    const scored = scoreIac(parsed.resources);
    const previous = await one(
      `select resources from iac_plans where team=$1 and kind=$2 and name=$3 and environment=$4
        order by id desc limit 1`, team, kind, name, environment);
    const drift = previous ? compareSnapshots(previous.resources, parsed.resources) : null;
    const summary = { ...scored.counts, factors: scored.factors, truncated: !!parsed.truncated,
      terraform_version: parsed.terraform_version || null };
    const plan = await one(
      `insert into iac_plans(team,kind,name,service,environment,risk_score,risk_level,gate,
         summary,resources,drift,created_by)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11::jsonb,$12) returning id`,
      team, kind, name, service, environment, scored.score, scored.level, scored.gate,
      JSON.stringify(summary), JSON.stringify(parsed.resources),
      drift ? JSON.stringify(drift) : null, req.user.id);
    // Link into the change calendar (planned, never deployed by Virgo).
    let changeId = null;
    if (req.body.link_change !== false) {
      const change = await one(
        `insert into change_records(team,source,external_key,title,service,environment,
           criticality,status,scheduled_at,diff_files,tests_status,rollback_plan,created_by)
         values($1,'iac',$2,$3,$4,$5,$6,'planned',now(),$7,'unknown',$8,$9)
         on conflict (team,source,external_key) where external_key is not null
         do update set title=excluded.title, updated_at=now() returning id`,
        team, "iac:" + plan.id,
        `${kind === "terraform" ? "Terraform" : "Ansible"} plan: ${name} (risk ${scored.score}, ${scored.gate})`,
        service, environment,
        scored.level === "critical" ? "critical" : scored.level === "high" ? "high" : "normal",
        scored.counts.total,
        "Approval recorded in Operations → IaC; apply outside Virgo with your normal pipeline.",
        req.user.id).catch(() => null);
      changeId = change?.id || null;
      if (changeId) await rows("update iac_plans set change_id=$2 where id=$1", plan.id, changeId);
    }
    await event(req, "Operations",
      `Ingested ${kind} plan ${name}: ${many(scored.counts.total, "change(s)")}, risk ${scored.score} (${scored.gate})` +
      (drift ? `, drift vs previous snapshot: ${drift.drifted}` : ""));
    return res.status(201).json({ ok: true, id: Number(plan.id), change_id: changeId ? Number(changeId) : null,
      plans: await list(team) });
  });
}
