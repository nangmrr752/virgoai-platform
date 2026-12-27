// Full API reference generated from the platform source: every Express
// route registered in platform/*.mjs is extracted statically (method,
// path, auth class, module permission, request fields, error statuses),
// rendered as an OpenAPI 3.1 document plus the docs-site explorer data.
// A committed snapshot (docs/api-routes.json) is compared in tests, so
// adding or removing a route without regenerating fails as drift.
//
// Honest limits: extraction is static. Request/response schemas are
// inferred from the fields the handler reads (req.body/query/params) and
// the statuses it can raise — not a hand-written contract per route.
// Auth class follows registration order in platform/api.mjs: routes
// installed before the session gate are token/webhook/public surfaces
// with their own checks; everything after needs a signed-in session,
// plus the module permission where allow("…") guards the route.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const METHODS = ["get", "post", "put", "patch", "delete", "all"];

// Variable -> possible path values, from `const base = "/api/…"`,
// ternaries with two literals, `const path = base + "/suffix"` and
// `for (const kind of ["slack", "jira"])` loop variables.
function variableMap(src, seed = {}) {
  const vars = new Map(Object.entries(seed));
  const seeded = new Set(Object.keys(seed));
  const add = (name, values) => {
    const clean = values.filter((v) => typeof v === "string" && v.startsWith("/"));
    if (!clean.length) return;
    // A local declaration replaces the composition-root seed.
    if (seeded.has(name)) { vars.set(name, [...new Set(clean)]); seeded.delete(name); }
    else vars.set(name, [...new Set([...(vars.get(name) || []), ...clean])]);
  };
  for (const m of src.matchAll(
    /(?:const|let|var|,)\s*([A-Za-z_$][\w$]*)\s*=\s*([^;\n]+)/g)) {
    const [, name, rhs] = m;
    const literals = [...rhs.matchAll(/"(\/[^"]*)"|'(\/[^']*)'/g)]
      .map((x) => x[1] ?? x[2]);
    const concat = rhs.match(/^([A-Za-z_$][\w$]*)\s*\+\s*"(\/[^"]*)"$/);
    if (concat && vars.has(concat[1]))
      add(name, vars.get(concat[1]).map((v) => v + concat[2]));
    else if (literals.length && !/[+`]/.test(rhs.replace(/"[^"]*"/g, "")))
      add(name, literals);
  }
  for (const m of src.matchAll(
    /for\s*\(\s*const\s+([A-Za-z_$][\w$]*)\s+of\s*\[([^\]]+)\]/g)) {
    const values = [...m[2].matchAll(/"([^"]+)"|'([^']+)'/g)]
      .map((x) => x[1] ?? x[2]);
    if (values.length && values.every((v) => /^[a-z0-9_-]+$/i.test(v)))
      vars.set(m[1], values);
  }
  return vars;
}

function resolveExpr(expr, vars) {
  expr = expr.trim();
  const str = expr.match(/^"([^"]+)"$/) || expr.match(/^'([^']+)'$/);
  if (str) return [str[1]];
  const concat = expr.match(/^([A-Za-z_$][\w$]*)\s*\+\s*"([^"]*)"$/);
  if (concat) return (vars.get(concat[1]) || []).map((v) => v + concat[2]);
  if (/^[A-Za-z_$][\w$]*$/.test(expr)) return vars.get(expr) || [];
  const tpl = expr.match(/^`([^`]+)`$/);
  if (tpl) {
    let parts = [""];
    for (const seg of tpl[1].split(/(\$\{[^}]+\})/)) {
      const hole = seg.match(/^\$\{([A-Za-z_$][\w$]*)\}$/);
      const options = hole ? (vars.get(hole[1]) || []) : [seg];
      if (!options.length) return [];
      parts = parts.flatMap((p) => options.map((o) => p + o));
    }
    return parts;
  }
  return [];
}

// Enclosing exported install function for a position: the last
// `export function install…` starting before it (inner helpers do not
// reset the installer that registers the route).
function enclosingFn(src, index) {
  const before = src.slice(0, index);
  const matches = [...before.matchAll(
    /export\s+(?:async\s+)?function\s+(install[A-Za-z]+|integrations)\s*\(/g)];
  return matches.length ? matches[matches.length - 1][1] : null;
}

// Which install functions api.mjs calls before the session gate
// (check(req.user, "Sign in again", 401)) — those surfaces carry their
// own token/webhook/public checks instead of a browser session.
export function publicInstallers(apiSrc) {
  const gate = apiSrc.indexOf('"Sign in again"');
  const before = gate === -1 ? "" : apiSrc.slice(0, gate);
  const names = new Set();
  for (const m of before.matchAll(/\b(install[A-Za-z]+|integrations)\s*\(/g))
    names.add(m[1]);
  // installMfa registers session account routes plus sign-in challenge
  // routes; it is not a token surface (its gate runs per request).
  names.delete("installMfa");
  return { names, gate };
}

const humanize = (p) => p.replace(/^\/api\//, "").replace(/^\/health\//, "health ")
  .split("/").filter((s) => s && !s.startsWith(":"))
  .map((s) => s.replace(/[-_.]/g, " ")).join(" · ");

export function groupFor(p) {
  const seg = p.split("/").filter(Boolean);
  if (seg[0] === "health") return "Health";
  if (seg[1] === "operations" && seg[2]) return seg[2].replace(/-/g, " ");
  if (seg[1] === "admin") return "Admin";
  return (seg[1] || "root").replace(/-/g, " ");
}

export async function extractRoutes(root = ROOT) {
  const apiSrc = await readFile(path.join(root, "platform/api.mjs"), "utf8");
  const { names: publicFns, gate } = publicInstallers(apiSrc);
  const files = (await readdir(path.join(root, "platform")))
    .filter((f) => f.endsWith(".mjs") && f !== "test.mjs").sort();
  const routes = [];
  const unresolved = [];
  // Composition root: operations.mjs passes its `base` into installers
  // that declare it as a parameter (ai-operations, gitlab-ci, search).
  const opsSrc = await readFile(path.join(root, "platform/operations.mjs"), "utf8")
    .catch(() => "");
  const sharedBase = variableMap(opsSrc).get("base") || [];
  for (const file of files) {
    const src = await readFile(path.join(root, "platform", file), "utf8");
    const vars = variableMap(src,
      sharedBase.length ? { base: sharedBase } : {});
    const routeRe = new RegExp(
      `app\\.(${METHODS.join("|")})\\(\\s*(\`[^\`]+\`|"[^"]+"|'[^']+'|[A-Za-z_$][\\w$]*(?:\\s*\\+\\s*"[^"]*")?)\\s*,`, "g");
    const hits = [...src.matchAll(routeRe)];
    hits.forEach((m, i) => {
      const method = m[1].toUpperCase();
      const paths = resolveExpr(m[2], vars);
      if (!paths.length) {
        unresolved.push(`${file}: ${method} ${m[2]}`);
        return;
      }
      const segEnd = i + 1 < hits.length ? hits[i + 1].index : src.length;
      const segment = src.slice(m.index, Math.min(segEnd, m.index + 6000));
      const allow = segment.slice(0, 300).match(/allow\("([^"]+)"\)/)?.[1] || null;
      const fn = enclosingFn(src, m.index);
      const fields = (kind) => [...new Set(
        [...segment.matchAll(new RegExp(`req\\.${kind}\\??\\.([A-Za-z_$][\\w$]*)`, "g"))]
          .map((x) => x[1]))].sort();
      const statuses = [...new Set([
        ...[...segment.matchAll(/check\([^)]*?,\s*(\d{3})\s*\)/g)].map((x) => +x[1]),
        ...[...segment.matchAll(/res\.status\((\d{3})\)/g)].map((x) => +x[1]),
        // rateLimiter middleware raises 429 before the handler runs.
        ...(/rateLimiter\s*\(/.test(segment.slice(0, 300)) ? [429] : []),
      ])].sort();
      for (const p of paths) {
        let auth;
        if (p.startsWith("/health/") || p.startsWith("/api/signin"))
          auth = "public";
        else if (file === "api.mjs") auth = m.index < gate ? "public" : "session";
        else if (fn && publicFns.has(fn)) auth = "token";
        else auth = "session";
        routes.push({
          method, path: p, auth,
          module: allow || (auth === "session" && p.startsWith("/api/admin/")
            ? "Admin" : null),
          group: groupFor(p), summary: humanize(p),
          source: `platform/${file}`,
          bodyFields: method === "GET" ? [] : fields("body"),
          queryFields: fields("query"),
          params: [...p.matchAll(/:([A-Za-z_$][\w$]*)/g)].map((x) => x[1]),
          statuses,
        });
      }
    });
  }
  const seen = new Map();
  for (const r of routes) seen.set(`${r.method} ${r.path}`, r);
  return {
    routes: [...seen.values()].sort((a, b) =>
      a.path.localeCompare(b.path) || a.method.localeCompare(b.method)),
    unresolved,
  };
}

const ERROR_SCHEMA = {
  type: "object", required: ["error"],
  properties: { error: { type: "string", example: "Access denied" } },
};
const STATUS_TEXT = {
  200: "OK", 201: "Created", 400: "Invalid request", 401: "Sign in again",
  403: "Access denied", 404: "Not found", 409: "Conflict",
  429: "Rate limited", 502: "Request failed", 503: "Unavailable",
};

export function openApiDocument(routes, version = "0.9.0-alpha") {
  const paths = {};
  for (const r of routes) {
    const oaPath = r.path.replace(/:([A-Za-z_$][\w$]*)/g, "{$1}");
    paths[oaPath] ||= {};
    const responses = {
      [r.method === "POST" ? "200" : "200"]: {
        description: STATUS_TEXT[200],
        content: { "application/json": { schema: { type: "object" } } },
      },
    };
    const errorCodes = new Set(r.statuses.filter((s) => s >= 400));
    if (r.auth === "session") { errorCodes.add(401); errorCodes.add(403); }
    if (r.method !== "GET") errorCodes.add(400);
    errorCodes.add(502);
    for (const code of [...errorCodes].sort())
      responses[String(code)] = {
        description: STATUS_TEXT[code] || "Error",
        content: { "application/json": { schema: ERROR_SCHEMA } },
      };
    const op = {
      summary: `${r.method} ${r.path}`,
      description: `${r.summary} — source \`${r.source}\`. Auth: ${r.auth}` +
        (r.module ? `, module permission: ${r.module}` : "") + ".",
      tags: [r.group],
      operationId: `${r.method.toLowerCase()}_${oaPath.replace(/[^a-zA-Z0-9]+/g, "_")}`,
      parameters: [
        ...r.params.map((name) => ({
          name, in: "path", required: true, schema: { type: "string" },
        })),
        ...r.queryFields.map((name) => ({
          name, in: "query", required: false, schema: { type: "string" },
        })),
      ],
      responses,
      security: r.auth === "public" ? []
        : r.auth === "token" ? [{ tokenAuth: [] }] : [{ sessionCookie: [] }],
    };
    if (r.bodyFields.length)
      op.requestBody = {
        required: true,
        content: { "application/json": { schema: {
          type: "object",
          properties: Object.fromEntries(
            r.bodyFields.map((f) => [f, { type: "string" }])),
        } } },
      };
    if (r.method === "ALL")
      for (const m of ["get", "post", "put", "patch", "delete"])
        paths[oaPath][m] = { ...op, operationId: `${m}_${op.operationId.slice(4)}` };
    else paths[oaPath][r.method.toLowerCase()] = op;
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Virgo AI Platform API", version,
      description: "Generated from the platform source by " +
        "docs-site/api-reference.mjs. Schemas are inferred from handler " +
        "fields and statuses; see docs/api-reference.md for auth, error " +
        "and example conventions and the honest limits.",
    },
    servers: [{ url: "/", description: "Your self-hosted Virgo workspace" }],
    tags: [...new Set(routes.map((r) => r.group))].sort()
      .map((name) => ({ name })),
    paths,
    components: {
      schemas: { Error: ERROR_SCHEMA },
      securitySchemes: {
        sessionCookie: {
          type: "apiKey", in: "cookie", name: "virgo",
          description: "Browser session cookie set by POST /api/signin. " +
            "Non-GET requests also need a matching Origin header and " +
            "application/json content type.",
        },
        tokenAuth: {
          type: "http", scheme: "bearer",
          description: "Per-surface token/webhook secret (evaluate SDK " +
            "tokens, webhook signing secrets, relay enrollment tokens). " +
            "Each guide states its exact header and signing rule.",
        },
      },
    },
  };
}

export function curlExample(route) {
  const url = route.path.replace(/:([A-Za-z_$][\w$]*)/g, "<$1>");
  const lines = [`curl -X ${route.method} https://virgo.example.org${url}`];
  if (route.auth === "session")
    lines.push(route.method === "GET"
      ? `  -H "Cookie: virgo=<session>"`
      : `  -H "Cookie: virgo=<session>" -H "Origin: https://virgo.example.org"`);
  else if (route.auth === "token")
    lines.push(`  -H "Authorization: Bearer <token>"`);
  if (route.bodyFields.length) {
    lines.push(`  -H "Content-Type: application/json"`);
    lines.push(`  -d '${JSON.stringify(
      Object.fromEntries(route.bodyFields.map((f) => [f, "…"])))}'`);
  }
  return lines.join(" \\\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { routes, unresolved } = await extractRoutes();
  if (process.argv.includes("--write-snapshot")) {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(path.join(ROOT, "docs/api-routes.json"),
      JSON.stringify({ generatedBy: "docs-site/api-reference.mjs",
        count: routes.length, routes }, null, 1) + "\n");
    console.log(`Snapshot written: ${routes.length} routes`);
  }
  console.log(`${routes.length} routes, ${unresolved.length} unresolved`);
  for (const u of unresolved) console.log("  unresolved:", u);
  const byAuth = {};
  for (const r of routes) byAuth[r.auth] = (byAuth[r.auth] || 0) + 1;
  console.log("auth:", JSON.stringify(byAuth));
}
