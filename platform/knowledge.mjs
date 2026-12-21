export function expiry(value, check) {
  if (!value) return null;
  check(
    typeof value === "string" &&
      /^\d{4}-\d\d-\d\d$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value &&
      value > "0000-12-31",
    "Invalid expiration date",
    400,
  );
  return value;
}

// Reciprocal rank fusion keeps lexical and vector scores on independent scales.
export function hybrid(keyword, semantic) {
  const merged = new Map();
  for (const results of [keyword, semantic]) {
    results.forEach((passage, index) => {
      const key = JSON.stringify([passage.id, passage.revision, passage.part]);
      const item = merged.get(key) || { passage, score: 0 };
      item.score += 1 / (60 + index + 1);
      merged.set(key, item);
    });
  }
  return [...merged.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((x) => x.passage);
}

export async function downloadSource(source, request = fetch) {
  const url = new URL(source.endpoint);
  if (url.protocol !== "https:" || url.username || url.password || url.hash)
    throw Error("Invalid source");
  if (source.provider === "ServiceNow") {
    if (
      !/^\/api\/now\/table\/kb_knowledge\/[a-f0-9]{32}$/i.test(url.pathname) ||
      url.search
    )
      throw Error("Invalid article URL");
    url.searchParams.set("sysparm_fields", "text");
  }
  const headers =
    source.provider === "GitLab"
      ? { "PRIVATE-TOKEN": source.token }
      : { Authorization: "Bearer " + source.token };
  if (source.provider === "ServiceNow") headers.Accept = "application/json";
  const res = await request(url, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw Error("Source unavailable");
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of res.body) {
    size += chunk.byteLength;
    if (size > 500000) throw Error("Source too large");
    chunks.push(chunk);
  }
  let text = new TextDecoder("utf-8", { fatal: true }).decode(
    Buffer.concat(chunks),
  );
  if (source.provider === "Confluence" || source.provider === "ServiceNow") {
    const page = JSON.parse(text);
    const html =
      source.provider === "ServiceNow"
        ? page.result?.text
        : page.body?.storage?.value;
    if (typeof html !== "string") throw Error("Missing storage body");
    text = html
      .replace(/<[^>]{1,4096}>/g, " ")
      .replaceAll("&amp;", "&")
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&nbsp;", " ");
  } else if (/text\/html/i.test(res.headers.get("content-type") || ""))
    throw Error("Unexpected HTML");
  text = text.trim();
  if (!text || text.length > 50000 || text.includes("\0"))
    throw Error("Invalid source text");
  return text;
}

export function installKnowledge({
  app,
  one,
  rows,
  check,
  field,
  event,
  allow,
  settings,
}) {
  const base = "/api/library";
  const editor = allow("Studio");
  app.get(base + "/:id/versions", editor, async (req, res) => {
    const { team, id } = req.user;
    const doc = await one(
      "select id from resources where id=$1 and kind='Knowledge' and author=$2 and knowledge_team=$3",
      req.params.id,
      id,
      team,
    );
    check(doc, "Document unavailable", 404);
    res.json(
      await rows(
        "select revision,title,body,audience,expires_on::text,archived_at from knowledge_versions where resource=$1 order by revision desc limit 20",
        doc.id,
      ),
    );
  });
  app.post(base + "/:id/revise", editor, async (req, res) => {
    const { team, id } = req.user;
    const { revision, audience } = req.body;
    check(
      [
        "private",
        "all",
        "member",
        "analyst",
        "developer",
        "builder",
        "admin",
      ].includes(audience),
      "Unknown audience",
      400,
    );
    check(
      Number.isSafeInteger(revision) && revision > 0,
      "Invalid revision",
      400,
    );
    const saved = await one(
      `update resources set title=$4,body=case when sync_name is null then $5 else body end,audience=$6,expires_on=$7
 where id=$1 and kind='Knowledge' and author=$2 and knowledge_team=$3 and revision=$8 returning revision`,
      req.params.id,
      id,
      team,
      field(req.body.title),
      field(req.body.body, 50000),
      audience,
      expiry(req.body.expires_on, check),
      revision,
    );
    check(saved, "Document changed or unavailable. Reload and try again.", 409);
    await event(
      req,
      "Knowledge",
      "Revised document #" + req.params.id + " v" + saved.revision,
    );
    res.json(saved);
  });

  const syncPath = "/api/admin/knowledge-sources";
  app.get(syncPath, async (req, res) => {
    res.json(
      await rows(
        `select s.name,s.config->>'provider' provider,s.config->>'hourly'='true' hourly,r.synced_at,r.sync_failed,r.revision,
 r.sync_revision is distinct from s.updated::text changed from settings s left join resources r on
 r.sync_name=s.name and r.knowledge_team=$1 where s.kind='knowledge_source' and s.enabled and s.config->>'team'=$1 order by s.name`,
        req.user.team,
      ),
    );
  });
  async function sync(user, name, scheduled) {
    const s = await settings.read("knowledge_source", name);
    check(
      s?.enabled &&
        s.team === user.team &&
        (!scheduled || (s.hourly && s.revision === scheduled.sync_revision)),
      "Source unavailable or changed",
      409,
    );
    let body;
    try {
      body = await downloadSource(s);
    } catch {
      check(
        false,
        "Could not import source. Check credentials, URL and document format.",
        502,
      );
    }
    const result = await one(
      `insert into resources(kind,title,body,author,audience,sync_name,sync_revision,synced_at,sync_due,sync_failed)
 select 'Knowledge',$1,$2,p.id,'private',$1,$3,now(),case when $4 then now()+interval '1 hour' end,false
 from people p join settings s on s.kind='knowledge_source' and s.name=$1 and s.updated::text=$3 and s.enabled
 where p.id=$5 and p.role='admin' and p.team=$6 and ($7::int is null or exists(select from active_knowledge where id=$7 and sync_revision=$3))
 on conflict(knowledge_team,sync_name) where sync_name is not null do update
 set audience=case when resources.sync_revision is distinct from excluded.sync_revision then 'private' else resources.audience end,body=excluded.body,synced_at=now(),sync_due=excluded.sync_due,sync_revision=excluded.sync_revision,sync_failed=false
 where resources.author=$5 and ($7::int is null or (resources.id=$7 and resources.sync_revision=$3))
 returning id,revision`,
      name,
      body,
      s.revision,
      !!s.hourly,
      user.id,
      user.team,
      scheduled?.id ?? null,
    );
    check(result, "Source changed or owned by another administrator", 409);
    await event(
      { user },
      "Knowledge",
      "Synced document #" + result.id + " v" + result.revision,
    );
    return result;
  }
  app.post(syncPath, async (req, res) =>
    res.json(await sync(req.user, field(req.body.name, 60))),
  );
  let working = false;
  const timer = setInterval(async () => {
    if (working) return;
    working = true;
    try {
      const jobs =
        await rows(`update resources set sync_due=now()+interval '1 hour' where id in
 (select id from resources where sync_due<=now() and sync_name is not null and (expires_on is null or expires_on>(now() at time zone 'UTC')::date)
 order by sync_due limit 4 for update skip locked) returning id,author,knowledge_team,sync_name,sync_revision`);
      for (const job of jobs) {
        try {
          await sync(
            { id: job.author, team: job.knowledge_team },
            job.sync_name,
            job,
          );
        } catch {
          await rows(
            "update resources set sync_failed=true where id=$1 and sync_revision=$2",
            job.id,
            job.sync_revision,
          );
        }
      }
    } catch {
      console.error("Knowledge refresh unavailable");
    } finally {
      working = false;
    }
  }, 60000);
  timer.unref();
  return () => clearInterval(timer);
}
