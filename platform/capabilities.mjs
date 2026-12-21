import { labeledText } from "./dlp.mjs";
import {splitPassages} from "./features.mjs";
export function groupRules(config) {
  const rules = JSON.parse(config || "[]");
  if (
    !Array.isArray(rules) ||
    rules.some(
      (r) =>
        !r ||
        typeof r.group !== "string" ||
        !r.group.trim() ||
        !["developer", "builder", "analyst", "member"].includes(r.role),
    )
  )
    throw Error("Invalid OIDC_ROLE_RULES");
  return rules;
}

export async function provision(one, claims, address, rules, jit, requiredGroup) {
  const identity = JSON.stringify([claims.iss, claims.sub]);
  const groups = Array.isArray(claims.groups)
    ? claims.groups.filter(g => typeof g === "string" && g.length <= 500 && !g.includes("\0"))
    : [];
  const role = rules.find(r => groups.includes(r.group))?.role;
  if ((rules.length && !role) || (requiredGroup && !groups.includes(requiredGroup))) {
    // Only a verified identity already bound to this issuer and subject can
    // invalidate its previous directory access. Never match by email alone.
    await one(
      `with removed as (
         update people set directory_groups='{}',directory_synced=now()
         where identity=$1 and hash is null returning id
       ) delete from sessions where person in (select id from removed) returning person`,
      identity,
    );
    return null;
  }
  return one(
    `with updated as (
      update people set identity=$1,role=coalesce($3::text,role),
        directory_groups=directory_matches(team,$5),directory_synced=now()
      where email=$2 and hash is null and (identity is null or identity=$1)
        and role!='disabled' and (role!='admin' or $3::text is null) returning id,team
    ), created as (
      insert into people(identity,email,role,directory_groups,directory_synced)
      select $1,$2,$3,directory_matches('General',$5),now()
      where $4 and $3::text is not null and exists(select 1 from org)
        and not exists(select 1 from updated)
      on conflict do nothing returning id,team
    ), changed as (
      select u.id from updated u join people p on p.id=u.id
      where p.role<>coalesce($3::text,p.role)
        or p.directory_groups<>directory_matches(p.team,$5)
    ), revoked as (
      delete from sessions where person in (select id from changed)
    ) select * from updated union all select * from created`,
    identity, address, role || null, jit, groups,
  );
}

export function parseSteps(body, check) {
  if (!body.startsWith("virgo-flow:1\n"))
    return body.split(/\r?\n---\r?\n/).map((prompt) => ({ prompt }));
  let steps;
  try {
    steps = JSON.parse(body.slice("virgo-flow:1\n".length));
  } catch {}
  check(
    Array.isArray(steps) &&
      steps.length > 0 &&
      steps.length <= 5 &&
      steps.every(
        (s) =>
          s &&
          typeof s.prompt === "string" &&
          s.prompt.trim() &&
          typeof s.when === "string" &&
          s.when.length <= 120 &&
          typeof s.otherwise === "string" &&
          (!s.when.trim() || s.otherwise.trim()),
      ),
    "Use one to five complete workflow steps",
    400,
  );
  return steps;
}
export function resolveStep(step, input) {
  return step.when?.trim() &&
    !input.toLowerCase().includes(step.when.trim().toLowerCase())
    ? step.otherwise
    : step.prompt;
}

export async function semanticIndex({ rows, one, check, upstream, model }) {
  await rows("create extension if not exists vector");
  await rows(`create table if not exists passages (
 resource integer references resources on delete cascade, model text not null,
 part integer not null, content text not null, embedding vector not null,
 primary key(resource,model,part))`);
  await rows("alter table passages add column if not exists doc_revision int not null default 1, add column if not exists location text");
  async function embed(input, user) {
    const r = await upstream(
      "/embeddings",
      { model, input },
      AbortSignal.timeout(30000), user,
    );
    const data = (await r.json()).data;
    check(
      Array.isArray(data) && data.length === input.length,
      "Embedding count mismatch",
      502,
    );
    return data
      .sort((a, b) => a.index - b.index)
      .map(({ embedding: v, index }, i) => {
        check(
          index === i &&
            Array.isArray(v) &&
            v.length > 0 &&
            v.length <= 16000 &&
            v.every(Number.isFinite) &&
            v.some((x) => x !== 0) &&
            v.length === data[0].embedding.length,
          "Invalid embedding response",
          502,
        );
        return JSON.stringify(v);
      });
  }
  return {
    async index(id, user) {
      const doc = await one(
        "select title,body,revision from active_knowledge where id=$1 and knowledge_team=$2 and (author=$3 or ($4 and audience in ('all','admin')))",
        id,user.team,user.id,user.role==="admin",
      );
      check(doc, "Missing document", 404);
      const parts=splitPassages(doc.body);
      check(parts.length<=150,"Too many document sections",400);
      const vectors=await embed(parts.map(p=>labeledText(doc,p.text)),user);
      const saved=await rows(
        `insert into passages(resource,model,part,content,embedding,location,doc_revision)
 select $1,$2,n,chunk,val::vector,loc,$6 from unnest($3::text[],$4::text[],$5::text[]) with ordinality as u(chunk,val,loc,n)
 where exists(select from active_knowledge where id=$1 and revision=$6)
 on conflict(resource,model,part) do update set embedding=excluded.embedding,content=excluded.content,location=excluded.location,doc_revision=excluded.doc_revision
 where passages.doc_revision<=excluded.doc_revision returning part`,
        id,model,parts.map(p=>p.text),vectors,parts.map(p=>p.location??null),doc.revision);
      check(saved.length===parts.length,"Document changed. Index again.",409);
      return parts.length;
    },
    async search(query, user) {
      const [vector] = await embed([query], user);
      return rows(
        `select r.id,r.title,r.body,r.revision,p.part,p.location,p.content as text from passages p join active_knowledge r on p.resource=r.id and p.doc_revision=r.revision
 where r.knowledge_team=$6 and (r.author=$1 or r.audience in ('all',$2)) and p.model=$3
 and vector_dims(p.embedding)=$5 and (p.embedding <=> $4::vector)<0.8
 order by p.embedding <=> $4::vector limit 5`,
        user.id,
        user.role,
        model,
        vector,
        JSON.parse(vector).length,
        user.team,
      ).then(matches => matches.map(({body,...match}) => ({...match,text:labeledText({body,title:match.title},match.text)})));
    },
  };
}
