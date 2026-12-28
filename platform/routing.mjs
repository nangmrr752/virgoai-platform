import { providerPool } from "./gateway.mjs";
import { privateEndpoint } from "./governance.mjs";
import { assertTeamScope } from "./access.mjs";

const workloads = [
  "Chat",
  "Coder",
  "Security",
  "Documents",
  "Reasoning",
  "Studio",
];
const moduleFor = (w) => (["Reasoning", "Documents"].includes(w) ? "Chat" : w);
function choices(models, workload) {
  return [
    ...new Set(
      [
        models[moduleFor(workload)],
        models.Chat,
        ...(models.choices || []),
      ].filter(Boolean),
    ),
  ];
}
export function decision(rules, workload, requested) {
  const selected = rules[workload];
  return {
    model:
      selected ||
      (["Reasoning", "Documents"].includes(workload) && rules.Chat) ||
      requested,
    privateOnly:
      workload === "Documents" || (!!selected && workload === "Security"),
  };
}
export function installRouting({
  app,
  one,
  rows,
  ai,
  check,
  field,
  permittedModel,
  modelUrl,
}) {
  const base = "/api/admin/routing";
  async function read(team) {
    return (
      (await one(
        "select revision,rules from workload_routing where team=$1",
        team,
      )) ?? { revision: 0, rules: {} }
    );
  }
  async function context(name, user) {
    const team = field(name, 60);
    assertTeamScope(check, user, team);
    check(
      await one("select 1 from teams where name=$1", team),
      "Unknown workspace",
      404,
    );
    const [{ models }, policy, saved] = await Promise.all([
      one("select models from org"),
      ai.policy(team),
      read(team),
    ]);
    const available = Object.fromEntries(
      workloads.map((w) => [
        w,
        choices(models, w).filter(
          (m) =>
            permittedModel(m) &&
            (!policy.models.length || policy.models.includes(m)),
        ),
      ]),
    );
    return { team, models, policy, saved, available };
  }
  async function inspect(ctx, rules, workload, requested) {
    const { team, models, policy, available } = ctx;
    const { model, privateOnly } = decision(
      rules,
      workload,
      requested || models[moduleFor(workload)] || models.Chat,
    );
    const { configured, local, pool } = await providerPool(rows, team, model);
    const internal = configured ? local : privateEndpoint(modelUrl);
    const required = privateOnly || policy.local_only;
    const blocked = !available[workload].includes(model)
      ? "Model is outside the current allowlist"
      : required && !internal
        ? "A private endpoint is required"
        : configured && !pool.length
          ? "No enabled provider for this model"
          : null;
    return {
      workload,
      model,
      required,
      internal,
      blocked,
      providers: blocked
        ? []
        : configured
          ? pool.map((p) => p.name)
          : ["Deployment default"],
    };
  }
  app.get(base, async (req, res) => {
    const { team, saved, available, models } = await context(req.query.team, req.user);
    res.json({
      team,
      ...saved,
      available,
      defaults: Object.fromEntries(
        workloads.map((w) => [w, models[moduleFor(w)] || models.Chat]),
      ),
    });
  });
  app.post(base, async (req, res) => {
    const { team, revision, rules, simulate, requested } = req.body;
    const ctx = await context(team, req.user);
    check(
      rules &&
        typeof rules === "object" &&
        !Array.isArray(rules) &&
        Object.keys(rules).every(
          (w) =>
            workloads.includes(w) &&
            typeof rules[w] === "string" &&
            rules[w].length <= 120,
        ),
      "Invalid routing rules",
      400,
    );
    if (simulate !== undefined) {
      check(workloads.includes(simulate), "Unknown workload", 400);
      if (requested)
        check(
          ctx.available[simulate].includes(requested),
          "Select an allowed model",
          400,
        );
      return res.json(await inspect(ctx, rules, simulate, requested));
    }
    check(Number.isInteger(revision) && revision >= 0, "Invalid revision", 400);
    for (const w of Object.keys(rules)) {
      check(
        ctx.available[w].includes(rules[w]),
        "Choose an approved model for " + w,
        400,
      );
      const preview = await inspect(ctx, rules, w);
      check(!preview.blocked, w + " · " + preview.blocked, 409);
    }
    const result = await one(
      `with saved as (
 insert into workload_routing as r(team,revision,rules)
 select $1,1,$3::jsonb where $2::int=0 or exists(select 1 from workload_routing where team=$1 and revision=$2)
 on conflict(team) do update set revision=r.revision+1,rules=excluded.rules where r.revision=$2 returning revision)
 insert into audit_log(person,team,module,action)
 select $4,$1,'Governance','Updated workload routing v'||revision from saved returning id`,
      ctx.team,
      revision,
      JSON.stringify(rules),
      req.user.id,
    );
    check(result, "Routing changed. Reload before saving.", 409);
    res.json({ revision: revision + 1 });
  });
  return {
    read,
    select: async (user, workload, requested, models) => {
      const { rules } = await read(user.team);
      if (workload === "Knowledge")
        workload = rules.Documents ? "Documents" : "Chat";
      const result = decision(rules, workload, requested);
      if (result.model !== requested)
        check(
          choices(models, workload).includes(result.model),
          "Routing model no longer approved",
          403,
        );

      return result;
    },
  };
}
