// Workspace search: finds words inside the signed-in person's own conversations
// and the tickets, incidents, documents and bots they can already open. Every
// query repeats the access rule of the page that shows the item.
import { canManage } from "./service-desk.mjs";

const LIMIT = 5;
const CONVERSATIONS = ["Chat", "Coder", "Security"];

export function searchTerms(query) {
  return [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))].slice(0, 8);
}

// A short excerpt around the first match, on one line.
export function excerpt(text, terms, size = 140) {
  const line = String(text || "").replace(/\s+/g, " ").trim();
  const lower = line.toLowerCase();
  const hits = terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0);
  const start = hits.length ? Math.max(0, Math.min(...hits) - 40) : 0;
  return (
    (start ? "…" : "") +
    line.slice(start, start + size).trim() +
    (start + size < line.length ? "…" : "")
  );
}

// True when every search word appears somewhere in the text. Plain substring
// matching: no wildcards to escape, and it works for Khmer, which has no spaces.
const has = (text, param) =>
  `not exists (select 1 from unnest(${param}::text[]) w where strpos(lower(${text}),lower(w))=0)`;

export function installSearch({ app, rows, check }) {
  // POST keeps search words out of URLs and access logs.
  app.post("/api/search", async (req, res) => {
    const q = req.body.q;
    check(
      typeof q === "string" && q.trim().length >= 2 && q.length <= 100,
      "Enter 2 to 100 characters",
      400,
    );
    const terms = searchTerms(q);
    const { id, role, team, modules } = req.user;
    const can = (name) => modules.includes(name);
    const number = /^#?(\d{1,9})$/.exec(q.trim())?.[1];

    const threads = CONVERSATIONS.filter(can);
    const library = ["Knowledge", "Bots"].filter(can);
    const [conversations, tickets, incidents, resources] = await Promise.all([
      threads.length &&
        rows(
          `select * from (
            select distinct on (t.module,t.thread) t.module,t.thread,t.id,t.prompt,t.answer,
              coalesce(t.title,left((select f.prompt from turns f where f.person=$1 and f.module=t.module and f.thread=t.thread order by f.id limit 1),65)) title
            from turns t where t.person=$1 and t.module=any($2::text[])
              and ${has("concat_ws(' ',t.title,t.prompt,t.answer)", "$3")}
            order by t.module,t.thread,t.id desc
          ) x order by id desc limit ${LIMIT}`,
          id, threads, terms,
        ),
      can("Service Desk") &&
        rows(
          `select id,title,description,status,priority from desk_tickets
            where team=$1 and (requester=$2 or $3)
              and (id=$5::int or ${has("concat_ws(' ',title,category,description)", "$4")})
            order by (id=$5::int) desc nulls last,resolved is not null,id desc limit ${LIMIT}`,
          team, id, canManage(req.user), terms, number ?? null,
        ),
      can("Security") &&
        rows(
          `select id,title,summary,severity,status from security_incidents
            where team=$1 and (id=$3::int or ${has("concat_ws(' ',title,summary)", "$2")})
            order by (id=$3::int) desc nulls last,status in ('resolved','closed'),last_seen desc limit ${LIMIT}`,
          team, terms, number ?? null,
        ),
      library.length &&
        rows(
          `select id,kind,title,body from resources where kind=any($4::text[]) and (
              (kind='Knowledge' and knowledge_team=$3 and (author=$1 or
                (audience in ('all',$2) and (expires_on is null or expires_on>(now() at time zone 'UTC')::date))))
              or (kind='Bots' and (author=$1 or
                (author in (select id from people where team=$3) and audience in ('all',$2)))))
              and ${has("concat_ws(' ',title,body)", "$5")}
            order by ${has("title", "$5")} desc,id desc limit ${LIMIT}`,
          id, role, team, library, terms,
        ),
    ]);
    res.json({
      results: [
        ...(conversations || []).map((t) => {
          const inPrompt = terms.some((w) => t.prompt.toLowerCase().includes(w));
          return {
            type: "Conversations", page: t.module, thread: t.thread, title: t.title,
            meta: t.module, text: excerpt(inPrompt ? t.prompt : t.answer, terms),
          };
        }),
        ...(tickets || []).map((t) => ({
          type: "Tickets", page: "Service Desk", id: t.id, title: t.title,
          meta: `#${t.id} · ${t.status} · ${t.priority}`, text: excerpt(t.description, terms),
        })),
        ...(incidents || []).map((i) => ({
          type: "Incidents", page: "Security", id: Number(i.id), title: i.title,
          meta: `#${i.id} · ${i.status.replace("_", " ")} · ${i.severity}`, text: excerpt(i.summary, terms),
        })),
        ...(resources || []).map((r) => ({
          type: r.kind === "Bots" ? "Bots" : "Documents", page: r.kind, id: r.id, title: r.title,
          meta: r.kind === "Bots" ? "Bot" : "Document", text: excerpt(r.body, terms),
        })),
      ],
    });
  });
}
