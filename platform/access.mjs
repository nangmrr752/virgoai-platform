const permissions = [
  "Coder",
  "Studio",
  "Security",
  "Operations",
  "PodLogs",
  "BuildLogs",
  "GitLabLogs",
  "LogSearch",
  "PipelineRetry",
  "MCPReview",
  "StudioReview",
  "RunbookStaging", "RunbookProduction",
  "RequireMFA",
];
const channels = ["MCP", "Studio", "Security"];

// Workspace role='admin' is scoped to its own workspace. Only a
// platform admin (people.platform_admin) may cross workspaces or
// change global settings/runtime. SSO/SCIM group mapping can grant
// workspace admin, never platform admin.
export const isPlatformAdmin = (user) => user?.platform_admin === true;
export function requirePlatformAdmin(check, user) {
  check(isPlatformAdmin(user),
    "Platform administrator required for this global setting", 403);
}
// Startup secret validation (security batch 4): placeholder or
// reused secrets must fail closed at boot instead of silently running
// with the .env.example values. Returns human-readable errors (never
// secret values); the caller throws if the list is non-empty.
const PLACEHOLDER_SECRET =
  /change[_-]?me|generate[_-]?a[_-]?random|placeholder|replace[_-]?me|your[_-]?(secret|password|key)|example[_-]?(secret|password|key)|^(password|secret|changeme|letmein|admin123)$/i;
export function isPlaceholderSecret(value) {
  return typeof value === "string" && PLACEHOLDER_SECRET.test(value.trim());
}
export function validateStartupSecrets(env = {}) {
  const errors = [];
  const setup = env.SETUP_KEY || "";
  if (!setup || setup.length < 16)
    errors.push("SETUP_KEY must be a random secret of at least 16 characters");
  else if (isPlaceholderSecret(setup))
    errors.push("SETUP_KEY is still a placeholder; generate a unique random secret");
  const settings = env.SETTINGS_KEY || "";
  if (settings) {
    if (isPlaceholderSecret(settings))
      errors.push("SETTINGS_KEY is still a placeholder; generate a unique 32-byte secret");
    else if (!/^[0-9a-f]{64}$/i.test(settings) &&
      Buffer.from(settings, "base64").length !== 32)
      errors.push("SETTINGS_KEY must be 32 bytes, as 64 hex characters or base64");
  }
  // Database password may arrive as DB_PASSWORD, PGPASSWORD (compose)
  // or inside DATABASE_URL; DB_PASSWORD/PGPASSWORD are the same slot.
  let dbPassword = env.DB_PASSWORD || env.PGPASSWORD || "";
  if (!dbPassword && env.DATABASE_URL) {
    try { dbPassword = decodeURIComponent(
      new URL(env.DATABASE_URL).password || ""); } catch { /* pg reports it */ }
  }
  if (dbPassword && isPlaceholderSecret(dbPassword))
    errors.push("Database password is still a placeholder; generate a unique random secret");
  const named = [["SETUP_KEY", setup], ["SETTINGS_KEY", settings],
    ["database password", dbPassword]].filter(([, v]) => v);
  for (let i = 0; i < named.length; i++)
    for (let j = i + 1; j < named.length; j++)
      if (named[i][1] === named[j][1])
        errors.push(`${named[i][0]} and ${named[j][0]} must not be the same secret`);
  return errors;
}
// TRUST_PROXY validation (security batch 4): only an explicit hop
// count is accepted. Anything else fails at startup instead of being
// silently ignored (or, worse, trusting X-Forwarded-For from anyone).
export function parseTrustProxy(value) {
  const raw = String(value ?? "").trim().toLowerCase();
  if (!raw || raw === "false" || raw === "0")
    return { hops: 0, warning: null };
  if (raw === "true") return { hops: 1, warning:
    "TRUST_PROXY is on: X-Forwarded-For is trusted from 1 proxy hop. " +
    "Only enable this behind a reverse proxy you control; if the app " +
    "is directly reachable, clients can spoof their IP." };
  if (/^[1-5]$/.test(raw)) return { hops: Number(raw), warning:
    `TRUST_PROXY trusts X-Forwarded-For from ${raw} proxy hops. ` +
    "Only enable this behind reverse proxies you control; if the app " +
    "is directly reachable, clients can spoof their IP." };
  throw Error("TRUST_PROXY must be false, true, or a hop count from 1 to 5");
}
// Session idle timeout (security batch 4): sessions already expire
// absolutely 12h after start; activity slides expiry to now+idle,
// capped at start+12h, so an idle session dies long before the cap.
// SESSION_IDLE_MINUTES=0 disables the idle slide (absolute only).
export function sessionIdleMinutes(env = {}) {
  const raw = env.SESSION_IDLE_MINUTES;
  if (raw === undefined || raw === "") return 60;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 720 || (n > 0 && n < 5))
    throw Error("SESSION_IDLE_MINUTES must be 0 (disabled) or 5 to 720");
  return n;
}
export function nextSessionExpiry({ now = new Date(), started = null,
  expires = null, idleMinutes = 60 } = {}) {
  if (!idleMinutes) return null;
  const t = now instanceof Date ? now.getTime() : Date.parse(now);
  let desired = t + idleMinutes * 60000;
  const startMs = started ? Date.parse(started) : NaN;
  if (Number.isFinite(startMs))
    desired = Math.min(desired, startMs + 12 * 3600000);
  const current = expires ? Date.parse(expires) : NaN;
  // Rewrite at most about once a minute per session.
  if (Number.isFinite(current) && Math.abs(current - desired) <= 60000)
    return null;
  return new Date(desired);
}
export function assertTeamScope(check, user, team) {
  check(isPlatformAdmin(user) || team === user?.team,
    "Workspace administrators can only manage their own workspace", 403);
}

export function installAccess(app, { one, rows, check, field, event }) {
  const route = "/api/admin/access";
  const members = (team) =>
    rows(
      "select id,email,role,directory_groups,directory_synced from people where team=$1 order by email limit 1000",
      team,
    );
  app.get(route, async (req, res) => {
    const team = field(req.query.team ?? req.user.team, 60);
    assertTeamScope(check, req.user, team);
    check(
      await one("select 1 from teams where name=$1", team),
      "Unknown workspace",
      404,
    );
    const stored = await one(
      "select revision,config from workspace_access where team=$1",
      team,
    );
    res.json({
      team,
      people: await members(team),
      permissions,
      directoryEnabled: !!process.env.OIDC_ISSUER,
      channels,
      revision: stored?.revision ?? 0,
      ...(stored?.config ?? { roles: [], groups: [], independent: [] }),
    });
  });

  app.post(route, async (req, res) => {
    const team = field(req.body.team, 60);
    assertTeamScope(check, req.user, team);
    const { revision } = req.body;
    check(
      Number.isSafeInteger(revision) && revision >= 0,
      "Invalid revision",
      400,
    );
    check(
      await one("select 1 from teams where name=$1", team),
      "Unknown workspace",
      404,
    );
    const people = await members(team);
    const ids = new Set(people.map((p) => p.id));
    function list(values, valid) {
      check(
        Array.isArray(values) &&
          values.every(valid) &&
          new Set(values).size === values.length,
        "Invalid or duplicate permission, role or workspace member",
        400,
      );
      return values;
    }
    function entries(items, read) {
      check(
        Array.isArray(items) && items.length <= 100,
        "Expected up to 100 entries",
        400,
      );
      const names = new Set();
      return items.map((item) => {
        const name = field(item?.name, 60);
        check(!names.has(name.toLowerCase()), "Names must be unique", 400);
        names.add(name.toLowerCase());
        return {
          name,
          members: list(item.members, (id) => ids.has(id)),
          ...read(item),
        };
      });
    }
    const roles = entries(req.body.roles, (r) => ({
      permissions: list(r.permissions, (p) => permissions.includes(p)),
    }));
    const groups = entries(req.body.groups, (g) => ({
      directory: g.directory ? field(g.directory, 500) : "",
      roles: list(g.roles, (name) => roles.some((r) => r.name === name)),
    }));
    check(
      process.env.SETTINGS_KEY ||
        !roles.some((r) => r.permissions.includes("RequireMFA")),
      "Set SETTINGS_KEY before requiring authenticator enrollment.",
      409,
    );
    const independent = list(req.body.independent, (c) => channels.includes(c));
    const grants = {};
    for (const role of roles) {
      const inherited = groups
        .filter((g) => g.roles.includes(role.name))
        .flatMap((g) => g.members);
      for (const id of new Set([...role.members, ...inherited]))
        grants[id] = [...new Set([...(grants[id] ?? []), ...role.permissions])];
    }
    const admins = people.filter((p) => p.role === "admin").length;
    if (independent.length) {
      check(
        admins >= 2,
        "Independent review requires two active workspace administrators so admin requests can be reviewed.",
        409,
      );
    }
    const config = { roles, groups, independent };
    const result = await one(
      `with saved as (
        insert into workspace_access as w(team,revision,config,grants)
        select $1,1,$3::jsonb,$4::jsonb where $2::int=0 or exists
          (select 1 from workspace_access where team=$1 and revision=$2)
        on conflict(team) do update set revision=w.revision+1,config=excluded.config,grants=excluded.grants
        where w.revision=$2 returning revision
      )
      insert into audit_log(person,team,module,action)
      select $5,$1,'Admin','Updated workspace access v'||revision||' · '||$6::text from saved returning id`,
      team,
      revision,
      config,
      grants,
      req.user.id,
      roles.length +
        " roles, " +
        groups.length +
        " groups, independent review: " +
        (independent.join(", ") || "off"),
    );
    check(result, "Workspace access changed. Reload before saving.", 409);
    res.json({ ok: true });
  });

  for (const admin of [false, true]) {
    const base = admin ? "/api/admin/sessions" : "/api/account/sessions";
    app.get(base, async (req, res) => {
      res.set("Cache-Control", "no-store");
      res.json(
        await rows(
          `select s.public_id as id,s.started,s.expires,s.method,p.email,p.team,
          s.token=$1 as current from sessions s join people p on p.id=s.person
         where s.expires>now() and p.role!='disabled'
          and ($2::boolean or p.id=$3)
          and (not $2::boolean or $4::boolean or p.team=$5)
         order by current desc,s.expires desc`,
          req.token,
          admin,
          req.user.id,
          isPlatformAdmin(req.user),
          req.user.team,
        ),
      );
    });
    app.post(base + "/revoke", async (req, res) => {
      const id = req.body?.id;
      const others = !admin && id === "others";
      check(
        others ||
          (typeof id === "string" &&
            /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)),
        "Invalid session",
        400,
      );
      const revoked = await rows(
        `delete from sessions s using people p
          where p.id=s.person and s.token<>$1
          and ($2::boolean or s.person=$3)
          and ($4::uuid is null or s.public_id=$4)
          and s.expires>now()
          and (not $2::boolean or $5::boolean or p.team=$6)
          returning s.person`,
        req.token,
        admin,
        req.user.id,
        others ? null : id,
        isPlatformAdmin(req.user),
        req.user.team,
      );
      check(
        others || revoked.length,
        "Session not found or is your current session",
        404,
      );
      if (revoked.length)
        await event(
          req,
          "Admin",
          "Revoked " +
            revoked.length +
            (revoked.length === 1 ? " session" : " sessions") +
            " for account #" +
            revoked[0].person,
        );
      res.json({ revoked: revoked.length });
    });
  }
}
