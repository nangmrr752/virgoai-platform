import { protect } from "./dlp.mjs";
import { assertTeamScope } from "./access.mjs";
import { isIPv4 } from "node:net";

// Deployment addresses only. Do not infer trust from DNS suffixes or from
// the first answer of a hostname lookup.
export function privateEndpoint(base) {
  try {
    const url = new URL(base);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return false;
    const host = url.hostname;
    if (["localhost", "[::1]", "host.docker.internal", "ollama"].includes(host))
      return true;
    if (!isIPv4(host)) return false;
    const [a, b] = host.split(".").map(Number);
    return (
      a === 127 ||
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  } catch {
    return false;
  }
}

const credential =
  /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----|\bBearer\s+[a-z0-9._~+\/-]{8,}|\b(?:sk-[a-z0-9_-]{16,}|gh[pousr]_[a-z0-9]{20,}|AKIA[A-Z0-9]{16})|\b(?:password|api[_-]?key|access[_-]?token|client[_-]?secret)["']?\s*[:=]\s*["']?[^\s"',}]{6,}/i;
export function containsCredential(data) {
  if (typeof data === "string") return credential.test(data);
  if (!data || typeof data !== "object") return false;
  return Object.entries(data).some(([key, value]) =>
    typeof value === "string"
      ? credential.test(key + "=" + value)
      : containsCredential(value),
  );
}

const defaults = {
  revision: 0,
  models: [],
  local_only: false,
  screen_credentials: false,
  dlp_mode: "off",
  prices: [],
  spend_alert: 0,
};

export function governance({
  app,
  one,
  rows,
  check,
  field,
  event,
  modelUrl,
  voiceUrl,
  permittedModel,
}) {
  const base = "/api/admin/governance";
  async function policy(team) {
    return (
      (await one(
        "select revision,models,local_only,screen_credentials,prices,dlp_mode,spend_alert::float8 from ai_policies where team=$1",
        team,
      )) ?? defaults
    );
  }
  async function roleModels(user) {
    const rule = await one(
      `select models from model_access_reviews where team=$1 and role=$2
       and status='approved' order by id desc limit 1`,
      user.team,
      user.role,
    );
    return rule?.models ?? [];
  }
  async function enforce(user, path, data, url) {
    check(user?.team, "Workspace required for model requests", 403);
    const rules = await policy(user.team);
    const roleList = path === "/chat/completions" ? await roleModels(user) : [];
    let reason;
    if (rules.local_only && !privateEndpoint(url))
      reason = "Workspace requires a local inference endpoint";
    else if (
      path === "/chat/completions" &&
      rules.models.length &&
      !rules.models.includes(data.model)
    )
      reason = "Model is outside the workspace allowlist";
    else if (path === "/chat/completions" && !user.role)
      reason = "Workspace role required";
    else if (roleList.length && !roleList.includes(data.model))
      reason = "Model is outside the role allowlist";
    else if (rules.screen_credentials && data instanceof FormData)
      reason = "Audio uploads are unavailable with credential screening";
    else if (rules.screen_credentials && containsCredential(data))
      reason = "Possible credential in model input";
    if (!reason && rules.dlp_mode && rules.dlp_mode !== "off") {
      const result = protect(data, rules.dlp_mode, privateEndpoint(url));
      reason = result.reason;
      if (!reason && result.changed) {
        await event({ user }, "Governance", "Masked sensitive model input");
        return result.payload;
      }
    }
    if (reason) {
      await event({ user }, "Governance", "Blocked inference: " + reason);
      check(false, reason, 403);
    }
    return data;
  }
  async function workspace(name, user) {
    const team = field(name, 60);
    assertTeamScope(check, user, team);
    check(
      await one("select 1 from teams where name=$1", team),
      "Unknown workspace",
      404,
    );
    return team;
  }
  app.post(base + "/access", async (req, res) => {
    const team = await workspace(req.body.team, req.user);
    const { role, models } = req.body;
    check(
      [
        "member",
        "builder",
        "developer",
        "analyst",
        "reviewer",
        "admin",
      ].includes(role),
      "Invalid role",
      400,
    );
    check(
      Array.isArray(models) && models.length <= 100,
      "Select up to 100 models",
      400,
    );
    const ids = [...new Set(models.map((m) => field(m)))];
    const org = await one("select models from org");
    const configured = Object.values(org.models).flat();
    check(
      ids.every((m) => configured.includes(m) && permittedModel(m)),
      "Select configured models permitted by deployment",
      400,
    );
    const request = await one(
      `with proposal as (
         insert into model_access_reviews(team,role,models,requested_by)
         values($1,$2,$3,$4) on conflict do nothing returning id
       ) insert into audit_log(team,person,module,action)
       select $1,$4,'Governance','Requested '||$2||' model rule #'||id from proposal
       returning (select id from proposal) id`,
      team,
      role,
      ids,
      req.user.id,
    );
    check(request, "A change for this role is already pending", 409);
    res.status(201).json(request);
  });
  app.post(base + "/access/:id", async (req, res) => {
    const team = await workspace(req.body.team, req.user);
    const { decision } = req.body;
    check(
      ["approved", "rejected", "withdrawn"].includes(decision),
      "Invalid decision",
      400,
    );
    const result = await one(
      `with change as (
        update model_access_reviews set status=$1,decided_by=$2,decided_at=now()
        where team=$3 and id=$4 and status='pending'
          and (requested_by=$2)=($1='withdrawn')
          and ($1<>'approved' or exists(select 1 from people p where p.id=requested_by and p.role='admin'))
        returning id,role
      ) insert into audit_log(team,person,module,action)
      select $3,$2,'Governance','Model rule #'||id||' for '||role||' '||$1 from change returning id`,
      decision,
      req.user.id,
      team,
      req.params.id,
    );
    check(
      result,
      "A different administrator must decide a pending request",
      409,
    );
    res.json({ ok: true });
  });
  app.post(base + "/agents/:id/review", async (req, res) => {
    const team = await workspace(req.body.team, req.user);
    const revision = field(req.body.revision, 80);
    const result = await one(
      `with reviewed as (
        insert into agent_access_reviews(agent,revision,reviewer)
        select id,updated_at,$3 from agents where team=$1 and id=$2 and active and updated_at::text=$4
        on conflict(agent) do update set revision=excluded.revision,reviewer=$3,reviewed_at=now()
        returning agent
      ) insert into audit_log(team,person,module,action)
      select $1,$3,'Governance','Reviewed permissions for agent #'||agent from reviewed returning id`,
      team,
      req.params.id,
      req.user.id,
      revision,
    );
    check(
      result,
      "Agent changed or unavailable. Reload before reviewing.",
      409,
    );
    res.json({ ok: true });
  });
  app.get(base + "/report", async (req, res) => {
    const team = await workspace(req.query.team, req.user);
    const days = Number(req.query.days);
    check([7, 30, 90].includes(days), "Choose 7, 30 or 90 days", 400);
    const end = new Date();
    const start = new Date(end);
    start.setUTCHours(0, 0, 0, 0);
    start.setUTCDate(start.getUTCDate() - days + 1);
    const range = [team, start, end];
    // Small pools (embedded/PgBouncer) cannot serve 12 parallel queries;
    // run the report reads four at a time so the page never 502s on pool size.
    const batched = async (tasks) => {
      const out = [];
      for (let n = 0; n < tasks.length; n += 4)
        out.push(...(await Promise.all(tasks.slice(n, n + 4).map((task) => task()))));
      return out;
    };
    const [
      rules,
      usage,
      daily,
      blocks,
      agents,
      approvals,
      automation,
      incidents,
      recovery,
      access,
      monthUsage,
      budget,
    ] = await batched([
      () => policy(team),
      () => rows(
        `select u.model, u.person, p.email, coalesce(u.endpoint_class,'unknown') endpoint,
        count(*)::int requests, sum(input_tokens) as input,sum(output_tokens) as output,
        count(*) filter(where estimated)::int estimated
        from model_usage u left join people p on p.id=u.person and p.team=u.team
        where u.team=$1 and u.created between $2 and $3
        group by u.model,u.person,p.email,u.endpoint_class order by u.model,u.person`,
        ...range,
      ),
      () => rows(
        `select (created at time zone 'UTC')::date::text as "day",
        sum(input_tokens+output_tokens) tokens,count(*)::int requests
        from model_usage where team=$1 and created between $2 and $3 group by 1 order by 1`,
        ...range,
      ),
      () => one(
        `select count(*) filter(where action like 'Blocked inference: %')::int total,
        count(*) filter(where action='Blocked inference: Model is outside the role allowlist')::int role_blocks,
        count(*) filter(where action='Blocked inference: Model is outside the workspace allowlist')::int workspace_blocks,
        count(*) filter(where action='Masked sensitive model input')::int masked,
        count(*) filter(where action like 'Blocked inference: Sensitive data%' or action='Blocked inference: Data protection requires text input')::int sensitive,
        count(*) filter(where action='Blocked inference: Confidential text requires a private endpoint')::int confidential,
        count(*) filter(where action='Blocked inference: Possible credential in model input')::int credentials
        from audit_log where team=$1 and created between $2 and $3 and module='Governance'
        and (action like 'Blocked inference: %' or action='Masked sensitive model input')`,
        ...range,
      ),
      () => rows(
        `select a.id,a.name,a.audience,a.model,a.require_approval,a.allow_delegation,a.tools,
          a.delegate_ids,a.memory_enabled,a.updated_at::text revision,r.reviewed_at,r.reviewer
        from agents a left join agent_access_reviews r on r.agent=a.id and r.revision=a.updated_at
        where a.team=$1 and a.active order by a.name`,
        team,
      ),
      () => rows(
        `select a.status,count(*)::int total from agent_approvals a join agent_runs r on a.run_id=r.id
        where r.team=$1 and a.created_at between $2 and $3 group by a.status`,
        ...range,
      ),
      () => rows(
        `select r.status,count(*)::int total from studio_runs r join studio_automations a on a.id=r.automation
        join people p on p.id=a.person where p.team=$1 and r.created between $2 and $3 group by r.status`,
        ...range,
      ),
      () => one(
        `select count(*)::int resolved,round(percentile_cont(0.5) within group
        (order by extract(epoch from (resolved_at-created_at))/60))::int minutes
        from security_incidents where team=$1 and resolved_at between $2 and $3
        and status in ('resolved','closed') and resolved_at>=created_at`,
        ...range,
      ),
      () => rows(
        `select r.status,count(*)::int total from runbook_runs r join runbook_versions b on b.id=r.book
        where b.team=$1 and r.target_incident is not null and r.created_at between $2 and $3 group by r.status`,
        ...range,
      ),
      () => rows(
        `select id,role,models,status,requested_at,requested_by,decided_at,decided_by
        from model_access_reviews where team=$1 and (status='pending' or id in
          (select distinct on (role) id from model_access_reviews where team=$1 and status='approved' order by role,id desc)
          or decided_at between $2 and $3) order by id desc`,
        ...range,
      ),
      () => rows(
        `select model,sum(input_tokens) as input,sum(output_tokens) as output
        from model_usage where team=$1 and created between $2 and $3 group by model`,
        team, new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth(),1)), end,
      ),
      () => one("select monthly_tokens from team_budgets where team=$1", team),
    ]);
    const month = {
      input: 0, output: 0, pricedModels: 0,
      tokens: 0,
      limit: Number(budget?.monthly_tokens || 0),
      usd: 0,
      alert: rules.spend_alert,
      unpriced: 0,
    };
    for (const row of monthUsage) {
      month.input += Number(row.input);
      month.output += Number(row.output);
      month.tokens += Number(row.input) + Number(row.output);
      const rate = rules.prices.find((p) => p.model === row.model);
      if (rate) {
        month.pricedModels++;
        month.usd += (row.input * rate.input + row.output * rate.output) / 1e6;
      } else month.unpriced++;
    }
    const group = (key) => {
      const result = new Map();
      for (const row of usage) {
        const label = key(row);
        const item = result.get(label) ?? {
          label,
          requests: 0,
          tokens: 0,
          estimated: 0,
          unpriced: 0,
          usd: 0,
        };
        item.requests += row.requests;
        item.estimated += row.estimated;
        item.tokens += Number(row.input) + Number(row.output);
        const rate = rules.prices.find((p) => p.model === row.model);
        if (rate)
          item.usd +=
            (Number(row.input) * rate.input +
              Number(row.output) * rate.output) /
            1e6;
        else item.unpriced += row.requests;
        result.set(label, item);
      }
      return [...result.values()]
        .sort((a, b) => b.tokens - a.tokens)
        .map((item) => ({
          ...item,
          usd: item.requests === item.unpriced ? null : item.usd,
        }));
    };
    const counts = (list) =>
      Object.fromEntries(list.map((r) => [r.status, r.total]));
    res.set("Cache-Control", "no-store").json({
      team,
      start,
      end,
      days,
      policyRevision: rules.revision,
      month,
      access,
      localOnly: rules.local_only,
      screening: rules.screen_credentials,
      workspaceModels: rules.models,
      dlpMode: rules.dlp_mode,
      daily,
      totals: group(() => team)[0] ?? {
        requests: 0,
        tokens: 0,
        estimated: 0,
        unpriced: 0,
        usd: null,
      },
      models: group((r) => r.model),
      people: group((r) => r.email ?? "Unattributed"),
      endpoints: group((r) => r.endpoint),
      blocks,
      agents,
      approvals: counts(approvals),
      automation: counts(automation),
      incidents,
      recovery: counts(recovery),
    });
  });
  app.get(base, async (req, res) => {
    const team = await workspace(req.query.team, req.user);
    const config = await policy(team);
    const people = await rows(
      `select p.id,p.email,coalesce(b.monthly_tokens,0)::text budget,
        coalesce(u.used,0)::text used from people p
        left join person_budgets b on b.person=p.id
        left join (select person,sum(input_tokens+output_tokens) used from model_usage
          where team=$1 and created>=date_trunc('month',now()) group by person) u on u.person=p.id
        where p.team=$1 order by p.email`,
      team,
    );
    const totals = await rows(
      `select model,count(*)::int requests,sum(input_tokens)::text input,sum(output_tokens)::text output,
        count(*) filter(where estimated)::int estimated,
        percentile_disc(0.95) within group(order by ms) p95
       from model_usage where team=$1 and created>=date_trunc('month',now()) group by model order by model`,
      team,
    );
    const usage = totals.map((r) => {
      const price = config.prices.find((p) => p.model === r.model);
      return {
        ...r,
        cost: price
          ? (Number(r.input) * price.input + Number(r.output) * price.output) /
            1e6
          : null,
      };
    });
    res.json({
      team,
      ...config,
      people,
      usage,
      modelPrivate: privateEndpoint(modelUrl),
      voicePrivate: voiceUrl ? privateEndpoint(voiceUrl) : null,
    });
  });
  app.post(base, async (req, res) => {
    const team = await workspace(req.body.team, req.user);
    const { revision, models, local_only, screen_credentials, prices } =
      req.body;
    check(
      Number.isSafeInteger(revision) &&
        revision >= 0 &&
        typeof local_only === "boolean" &&
        typeof screen_credentials === "boolean",
      "Invalid policy",
      400,
    );
    check(
      Array.isArray(models) &&
        models.length <= 100 &&
        Array.isArray(prices) &&
        prices.length <= 100,
      "Use at most 100 models or rates",
      400,
    );
    const allowed = [...new Set(models.map((m) => field(m)))];
    check(
      allowed.every(permittedModel),
      "Model blocked by deployment policy",
      400,
    );
    const rates = prices.map((p) => {
      check(
        [p?.input, p?.output].every(
          (v) => Number.isFinite(v) && v >= 0 && v <= 1000000,
        ),
        "Use rates between 0 and 1,000,000",
        400,
      );
      return { model: field(p.model), input: p.input, output: p.output };
    });
    check(
      new Set(rates.map((p) => p.model)).size === rates.length,
      "Duplicate price for a model",
      400,
    );
    const alert = req.body.spend_alert;
    check(
      alert === undefined ||
        (Number.isFinite(alert) &&
          alert >= 0 &&
          alert <= 1e9 &&
          Number(alert.toFixed(2)) === alert),
      "Enter a monthly USD alert with up to two decimals",
      400,
    );
    const mode = req.body.dlp_mode;
    check(
      mode === undefined || ["off", "mask", "block"].includes(mode),
      "Invalid data protection mode",
      400,
    );
    const saved = await one(
      `with saved as (
         insert into ai_policies as a(team,revision,models,local_only,screen_credentials,prices,dlp_mode,spend_alert)
         select $1,1,$3,$4,$5,$6,coalesce($9::text,'off'),coalesce($10::numeric,0) where $2::int=0 or exists
           (select 1 from ai_policies where team=$1 and revision=$2)
         on conflict(team) do update set revision=a.revision+1,models=excluded.models,
           local_only=$4,screen_credentials=$5,prices=$6,spend_alert=coalesce($10,a.spend_alert),dlp_mode=coalesce($9,a.dlp_mode) where a.revision=$2 returning revision,dlp_mode
       ) insert into audit_log(person,team,module,action)
         select $7,$1,'Governance','Updated policy v'||revision||$8::text||' · protection '||dlp_mode from saved returning id`,
      team,
      revision,
      allowed,
      local_only,
      screen_credentials,
      JSON.stringify(rates),
      req.user.id,
      " · local only " +
        local_only +
        " · credential screening " +
        screen_credentials +
        " · " +
        allowed.length +
        " allowed model IDs",
      mode ?? null,
      alert ?? null,
    );
    check(saved, "Workspace policy changed. Reload and try again.", 409);
    res.json({ ok: true });
  });
  app.post(base + "/budget", async (req, res) => {
    const { person, monthly_tokens, team } = req.body;
    assertTeamScope(check, req.user, field(team, 60));
    check(
      Number.isInteger(person) &&
        Number.isSafeInteger(monthly_tokens) &&
        monthly_tokens >= 0 &&
        monthly_tokens <= 1e12,
      "Invalid account or monthly token budget",
      400,
    );
    const saved = await one(
      `with changed as (
        insert into person_budgets(person,monthly_tokens)
        select id,$2 from people where id=$1 and team=$3
        on conflict(person) do update set monthly_tokens=excluded.monthly_tokens returning person
      ) insert into audit_log(person,team,module,action)
      select $4,$3,'Governance','Monthly token budget for account #'||person||' set to '||$2::bigint from changed returning id`,
      person,
      monthly_tokens,
      field(team, 60),
      req.user.id,
    );
    check(saved, "Account not found in workspace", 404);
    res.json({ ok: true });
  });
  return { policy, enforce, roleModels };
}
