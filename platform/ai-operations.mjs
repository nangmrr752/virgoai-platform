import { createHash } from "node:crypto";
import { connectionIssue, testProvider } from "./gateway.mjs";
import { recordEvidence } from "./monitoring.mjs";

export function forecast(usage, prices, now) {
  const days = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0),
  ).getUTCDate();
  let tokens = 0,
    unpriced = 0,
    amount = 0;
  const models = usage.map((row) => {
    const price = prices.find((p) => p.model === row.model);
    const total = Number(row.input) + Number(row.output);
    tokens += total;
    const usd = price
      ? (row.input * price.input + row.output * price.output) / 1e6
      : null;
    if (usd === null) unpriced += row.requests;
    else amount += usd;
    return {
      model: row.model,
      requests: row.requests,
      tokens: total,
      usd,
      p95: row.p95,
    };
  });
  // Count today as a full calendar day to avoid a spike at midnight.
  const factor = days / now.getUTCDate();
  const cost = unpriced ? null : amount;
  return {
    models,
    tokens,
    cost,
    unpriced,
    projectedTokens: Math.round(tokens * factor),
    projectedCost: unpriced ? null : amount * factor,
  };
}

export function installAiOperations({
  gatewayHealth,
  app,
  base,
  one,
  rows,
  settings,
  pool,
  check,
  allow,
  event,
  resolve,
  upstream,
}) {
  const path = base + "/ai";
  const cache = new Map();
  async function probe(team, name) {
    const started = Date.now();
    let status = "Failed";
    try {
      if (name === null) {
        const response = await upstream(
          "/models",
          undefined,
          AbortSignal.timeout(7000),
        );
        const chunks = [];
        let size = 0;
        for await (const chunk of response.body) {
          size += chunk.byteLength;
          if (size > 1048576) throw Error("Model list too large");
          chunks.push(chunk);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString());
        status =
          Array.isArray(body.data) && body.data.some((m) => m?.id)
            ? "Connected"
            : "Model missing";
      } else {
        const config = await settings.read("provider", name);
        if (!config?.enabled || config.team !== team || !config.route)
          return null;
        status = await testProvider(config);
      }
    } catch (error) {
      return { name, status, ms: Date.now() - started, issue: connectionIssue(error) };
    }
    return { name, status, ms: Date.now() - started };
  }
  async function services(team) {
    const list = await rows(
      `select name from settings where kind='provider' and enabled
      and config->>'team'=$1 and config->'route'='true'::jsonb order by name limit 9`,
      team,
    );
    const names = [null, ...list.slice(0, 8).map((x) => x.name)];
    const checks = await Promise.all(names.map((name) => probe(team, name)));
    return {
      services: checks.filter(Boolean),
      more: list.length > 8,
      checked: new Date(),
    };
  }
  function snapshot(team) {
    const entry = cache.get(team);
    if (entry && entry.until > Date.now()) return entry.result;
    if (cache.size >= 512) cache.delete(cache.keys().next().value);
    const result = services(team);
    cache.set(team, { result, until: Date.now() + 25000 });
    return result;
  }
  app.get(path, async (req, res) => {
    const team = req.user.team;
    const now = new Date();
    const start = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );
    const reader = await resolve(req, "prometheus");
    const queries = [
      '100 * (1 - avg(rate(node_cpu_seconds_total{mode="idle"}[5m])))',
      "100 * (1 - sum(node_memory_MemAvailable_bytes) / sum(node_memory_MemTotal_bytes))",
      "avg(DCGM_FI_DEV_GPU_UTIL)",
    ];
    const [health, usage, policy, traffic, hardware, departments, activity, history, providers] =
      await Promise.all([
        snapshot(team),
        rows(
          `select model,count(*)::int requests,sum(input_tokens) input,sum(output_tokens) output,
        percentile_disc(0.95) within group(order by ms) p95 from model_usage
        where team=$1 and created >= $2 and created <= $3 group by model order by requests desc,model`,
          team,
          start,
          now,
        ),
        one("select prices from ai_policies where team=$1", team),
        one(
          `select count(*)::int attempts,
        count(*) filter(where action !~ ' · HTTP 2[0-9]{2} · attempt [123]$')::int failures,
        count(*) filter(where action ~ ' · HTTP 2[0-9]{2} · attempt [23]$')::int recovered
        from audit_log where team=$1 and module='Gateway' and created>=now()-interval '24 hours'`,
          team,
        ),
        Promise.all(
          queries.map((q) =>
            reader ? reader.query(q).catch(() => null) : null,
          ),
        ),
        req.user.role === "admin"
          ? rows(
              `select team, count(*)::int requests, sum(input_tokens+output_tokens)::text tokens,
           percentile_disc(0.95) within group(order by ms) p95,
           case when count(rate.model)=count(*) then
             sum(input_tokens*rate.input+output_tokens*rate.output)/1000000.0 end cost
         from model_usage u left join ai_policies p using(team)
         left join lateral jsonb_to_recordset(p.prices)
           as rate(model text,input float8,output float8) on rate.model=u.model
         where u.created >= $1 and u.created <= $2
         group by team order by sum(input_tokens+output_tokens) desc,team`,
              start,
              now,
            )
          : undefined,
        req.user.role === "admin" ? one(
          `with runs as (
            select 'Agents' kind,id,status,coalesce(completed_at,created_at) updated,person
            from agent_runs where team=$1 and (status in ('queued','running','waiting_approval')
              or completed_at>=now()-interval '24 hours')
            union all
            select 'Studio',s.id,s.status,s.updated,a.person
            from studio_runs s join studio_automations a on a.id=s.automation
            join people p on p.id=a.person where p.team=$1 and
              (s.status in ('queued','running','pending') or s.updated>=now()-interval '24 hours')
          )
          select
            (select count(*)::int from security_incidents where team=$1
              and status not in ('resolved','closed')) incidents,
            (select json_agg(stats) from (
              select kind,count(*) filter(where status in ('queued','running')) active,
                count(*) filter(where status in ('waiting_approval','pending')) pending,
                count(*) filter(where status in ('succeeded','completed')) completed,
                count(*) filter(where status='failed') failed
              from runs group by kind
            ) stats) runs,
            (select json_agg(f) from (
              select kind,id,updated,person=$2 mine from runs where status='failed'
              order by updated desc,id desc limit 8
            ) f) failures,
            (select json_agg(e) from (
              select module,max(created) created,count(*) events from audit_log
                where team=$1 and created>=now()-interval '24 hours'
                group by module order by created desc limit 5
            ) e) audit`,
          team, req.user.id,
        ) : undefined,
        rows(`select action,ms,created from audit_log where team=$1 and module='Gateway'
          and created>=now()-interval '24 hours' order by id desc limit 10`, team),
        rows(`select name,updated::text revision from settings where kind='provider'
          and enabled and config->>'team'=$1 and config->'route'='true'::jsonb`, team),
      ]);
    const circuits = gatewayHealth(team).filter(c =>
      providers.some(p => p.name === c.name && p.revision === c.revision)
    ).map(({revision, ...rest}) => rest);
    res.json({
      circuits, history,
      team,
      departments,
      activity,
      ...health,
      ...forecast(usage, policy?.prices || [], now),
      traffic,
      hardware,
    });
  });
  app.post(path + "/incident", allow("Security"), async (req, res) => {
    const team = req.user.team;
    const name = req.body?.name;
    const current = (await snapshot(team)).services.find(
      (s) => s.name === name,
    );
    check(
      current && current.status !== "Connected",
      "Refresh service health before opening an incident",
      409,
    );
    const service = await probe(team, name);
    check(
      service && service.status !== "Connected",
      "Service recovered or configuration changed",
      409,
    );
    const now = new Date().toISOString();
    const key =
      "ai:" +
      createHash("sha256")
        .update(JSON.stringify([name, now.slice(0, 10)]))
        .digest("hex");
    const result = await recordEvidence(pool, req.user, {
      source: "AI Operations",
      category: "Availability",
      key,
      since: now,
      severity: "medium",
      title: "Model discovery failed · " + (name ?? "Deployment"),
      message:
        "Model list check returned " +
        service.status +
        ". Verify provider availability, credentials and configured model IDs.",
      resource: { provider: name },
    });
    await event(
      req,
      "Security",
      (result.created ? "Created" : "Located") +
        " AI service incident #" +
        result.id,
    );
    res.json(result);
  });
}
