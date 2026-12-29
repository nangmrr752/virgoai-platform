import { connectionIssue } from "./gateway.mjs";
import { isPlatformAdmin } from "./access.mjs";
import { executorEndpoint } from "./executor-transport.mjs";
import { randomUUID } from "node:crypto";
const config = process.env;
const encode = encodeURIComponent;
function requireValue(ok, message, status = 400) {
  if (!ok) throw Object.assign(Error(message), { public: true, status });
}
function endpoint(base, path) {
  const url = new URL(base.replace(/\/$/, "") + path);
  requireValue(!url.username && !url.password,
    "Configure a credential-free endpoint");
  requireValue(
    url.protocol === "https:" ||
      ["localhost", "127.0.0.1", "host.docker.internal", "ollama"].includes(
        url.hostname,
      ),
    "Configure an HTTPS or local endpoint",
  );
  return url;
}
async function call(
  url,
  token,
  body,
  method = body ? "POST" : "GET",
  timeout = 15000,
) {
  const r = await fetch(url, {
    method,
    redirect: "error",
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  requireValue(
    r.ok,
    "Integration returned HTTP " + r.status,
    r.status === 409 ? 409 : 502,
  );
  if (method === "DELETE") return;
  return r.json();
}
export function project(user, env = config) {
  if (
    !user.modules.includes("Coder") ||
    user.team !== (env.PROJECT_TEAM || "General")
  )
    return;
  const {
    PROJECT_PROVIDER: source,
    PROJECT_NAME: repo,
    PROJECT_BRANCH: branch,
  } = env;
  const files = (env.PROJECT_FILES || "")
    .split(",")
    .map((v) => v.trim())
    .filter(
      (v) =>
        /^[\w-][\w./-]*$/.test(v) && !v.includes("..") && !v.includes("/."),
    );
  if (
    !files.length ||
    !["github", "gitlab"].includes(source) ||
    !repo ||
    !/^virgo\/[\w-]+$/.test(branch || "")
  )
    return;
  return {
    source,
    repo,
    branch,
    files,
    write: env.PROJECT_WRITE === "true",
    executor: !!(env.CODER_EXECUTOR_URL && env.CODER_EXECUTOR_TOKEN),
  };
}
export async function repository(info, path, update, env = config) {
  requireValue(info?.files.includes(path), "File not configured", 403);
  const { source, repo, branch } = info,
    gh = source === "github";
  const base =
    env.PROJECT_API ||
    (gh ? "https://api.github.com" : "https://gitlab.com/api/v4");
  const file = gh
    ? "/repos/" + repo + "/contents/" + path.split("/").map(encode).join("/")
    : "/projects/" + encode(repo) + "/repository/files/" + encode(path);
  const url = endpoint(base, file);
  const token = env.PROJECT_TOKEN;
  if (!update) {
    url.searchParams.set("ref", branch);
    const data = await call(url, token);
    requireValue(
      data.encoding === "base64" &&
        typeof data.content === "string" &&
        data.size <= 100000,
      "Select a text file up to 100 KB",
    );
    const content = new TextDecoder("utf-8", { fatal: true }).decode(
      Buffer.from(data.content, "base64"),
    );
    requireValue(!content.includes("\0"), "Binary file");
    return { content, revision: gh ? data.sha : data.last_commit_id };
  }
  requireValue(info.write, "Writes are disabled", 403);
  const { revision, content, message } = update;
  requireValue(
    /^[a-f0-9]{40,64}$/i.test(revision) &&
      typeof message === "string" &&
      message.trim() &&
      message.length <= 180 &&
      typeof content === "string" &&
      Buffer.byteLength(content) <= 100000,
    "Invalid update",
  );
  await call(
    url,
    token,
    gh
      ? {
          branch,
          message,
          sha: revision,
          content: Buffer.from(content).toString("base64"),
        }
      : { branch, commit_message: message, last_commit_id: revision, content },
    "PUT",
  );
  return { ok: true };
}
export function integrations(
  app,
  allow,
  event,
  {
    requireApprovedModel,
    one,
    rows,
    enforce,
    reserveUsage,
    releaseUsage,
    privateEndpoint,
  },
) {
  app.use("/api/project", allow("Coder"));
  app.post("/api/project/:action", async (req, res) => {
    const { action } = req.params,
      info = project(req.user);
    const { path, content } = req.body;
    requireValue(
      info?.files.includes(path),
      "File is outside this project",
      403,
    );
    let result;
    if (action === "open" || action === "commit")
      result = await repository(
        info,
        path,
        action === "commit" ? req.body : null,
      );
    else {
      requireValue(
        info.executor && ["validate", "build", "preview"].includes(action),
        "Executor unavailable",
        403,
      );
      requireValue(
        typeof content === "string" && Buffer.byteLength(content) <= 100000,
        "File too large",
      );
      const { source, repo, branch } = info;
      const payload = { source, repo, branch, changes: [{ path, content }] };
      if (action === "build")
        Object.assign(payload, {
          registry: { registry: "docker.io", repository: "virgo/preview" },
          options: { tag: "test-" + randomUUID(), push: false },
        });
      let coderEndpoint;
      try {
        coderEndpoint = executorEndpoint(
          config.CODER_EXECUTOR_URL,
          "/v1/" + (action === "build" ? "docker/build" : action),
          { name: "CODER_EXECUTOR_URL", env: config,
            insecureVar: "CODER_EXECUTOR_ALLOW_INSECURE_HTTP" });
      } catch (e) { requireValue(false, e.message, 503); }
      result = await call(
        coderEndpoint,
        config.CODER_EXECUTOR_TOKEN,
        action === "preview" ? { html: content } : payload,
        "POST",
        190000,
      );
    }
    await event(
      req,
      "Coder",
      action + " " + path + (result.ok === false ? " failed" : ""),
    );
    res.json(result);
  });
  // Only the deployment-configured Ollama root can receive native API calls.
  function nativeEndpoint(path) {
    const base = config.OLLAMA_URL;
    return privateEndpoint(base)
      ? new URL(base.replace(/\/$/, "") + path)
      : endpoint(base, path);
  }
  app.post("/api/admin/runtime/benchmark", allow("Admin"), async (req, res) => {
    requireValue(isPlatformAdmin(req.user), "Platform administrator required for this global setting", 403);
    const { model } = req.body;
    const base = config.OLLAMA_URL;
    requireValue(
      base && privateEndpoint(base),
      "Benchmarking requires a private Ollama server",
    );
    requireApprovedModel(model);
    const payload = await enforce(
      req.user,
      "/chat/completions",
      {
        model,
        messages: [
          { role: "user", content: "List the numbers from 1 to 30 in order." },
        ],
      },
      base,
    );
    const installed = await call(
      nativeEndpoint("/api/tags"),
      config.OLLAMA_KEY,
    );
    requireValue(
      installed.models.some((m) => m.name === model),
      "Choose an installed model",
    );
    const reservation = await reserveUsage(req.user, 256);
    try {
      const started = Date.now();
      const result = await call(
        nativeEndpoint("/api/generate"),
        config.OLLAMA_KEY,
        {
          model,
          prompt: payload.messages[0].content,
          stream: false,
          options: { num_predict: 64, temperature: 0 },
        },
        "POST",
        120000,
      );
      const ms = Date.now() - started;
      const valid = (n) => Number.isSafeInteger(n) && n >= 0;
      const reported =
        valid(result.prompt_eval_count) && valid(result.eval_count);
      await rows(
        `insert into model_usage(person,team,module,model,input_tokens,output_tokens,estimated,ms,endpoint_class)
         values($1,$2,'Benchmark',$3,$4,$5,$6,$7,'private')`,
        req.user.id,
        req.user.team,
        model,
        reported ? result.prompt_eval_count : 192,
        reported ? result.eval_count : 64,
        !reported,
        ms,
      );
      await event(req, "Admin", "Benchmarked " + model, ms);
      res.json({
        ms,
        tokens: reported ? result.eval_count : null,
        rate:
          reported && result.eval_duration > 0
            ? (result.eval_count * 1e9) / result.eval_duration
            : null,
      });
    } finally {
      await releaseUsage(reservation);
    }
  });
  app.post("/api/admin/runtime/library", allow("Admin"), async (req, res) => {
    requireValue(isPlatformAdmin(req.user), "Platform administrator required for this global setting", 403);
    const { action, model, digest } = req.body;
    requireValue(
      config.OLLAMA_URL && config.OLLAMA_MANAGE === "true",
      "Enable OLLAMA_MANAGE on the server first",
      403,
    );
    requireValue(
      ["pull", "delete"].includes(action) &&
        typeof model === "string" &&
        model.length <= 128 &&
        /^[a-z0-9][a-z0-9_.-]*(?:\/[a-z0-9][a-z0-9_.-]*)?(?::[a-z0-9][a-z0-9_.-]*)?$/i.test(
          model,
        ),
      "Use a model name and optional tag without a registry",
    );
    requireValue(
      !model.includes("..") &&
        !model
          .split("/")
          .slice(0, -1)
          .some((part) => part.includes(".")),
      "Use a model without a registry",
    );
    if (action === "pull") requireApprovedModel(model);
    const native = (path, body, method, timeout) =>
      call(
        nativeEndpoint("/api/" + path),
        config.OLLAMA_KEY,
        body,
        method,
        timeout,
      );
    const canonical = (id) =>
      id
        ?.toLowerCase()
        .replace(/^library\//, "")
        .replace(/:latest$/, "");
    const same = (id) => canonical(id) === canonical(model);
    const installed = (await native("tags")).models.find((m) => same(m.name));
    if (action === "pull") {
      requireValue(
        !installed,
        "Already installed. Refresh the inventory.",
        409,
      );
      await event(req, "Admin", "Requested Ollama download " + model);
      const result = await native(
        "pull",
        { model, stream: false },
        "POST",
        900000,
      );
      requireValue(
        result.status === "success",
        "Download did not complete",
        502,
      );
    } else {
      requireValue(
        installed?.name === model && digest && installed.digest === digest,
        "Inventory changed. Refresh before removing.",
        409,
      );
      const { models } = await one("select models from org");
      const providers = await rows(
        "select config from settings where kind='provider' and config->'route'='true'::jsonb",
      );
      const agents = await rows(
        "select distinct model from agents where active",
      );
      const assigned = [
        ...Object.values(models).flat(),
        config.EMBEDDING_MODEL,
        ...agents.map((a) => a.model),
        ...providers.flatMap((p) =>
          p.config.models.split(",").map((id) => id.trim()),
        ),
      ];
      requireValue(
        !assigned.some(same),
        "Remove model assignments before deleting",
        409,
      );
      requireValue(
        !(await native("ps")).models.some((m) => same(m.name)),
        "Unload this model first",
        409,
      );
      await event(req, "Admin", "Requested Ollama removal " + model);
      await native("delete", { model }, "DELETE");
    }
    await event(
      req,
      "Admin",
      (action === "pull" ? "Installed " : "Removed ") + model,
    );
    res.json({ ok: true });
  });
  app.post("/api/admin/runtime", allow("Admin"), async (req, res) => {
    requireValue(isPlatformAdmin(req.user), "Platform administrator required for this global setting", 403);
    const { model, load } = req.body;
    requireValue(
      config.OLLAMA_URL && typeof load === "boolean",
      "Invalid runtime request",
    );
    const installed = await call(
      nativeEndpoint("/api/tags"),
      config.OLLAMA_KEY,
    );
    requireValue(
      installed.models.some((m) => m.name === model),
      "Select an installed model",
    );
    await call(
      nativeEndpoint("/api/generate"),
      config.OLLAMA_KEY,
      { model, stream: false, keep_alive: load ? "10m" : 0 },
      "POST",
      120000,
    );
    await event(req, "Admin", (load ? "Loaded " : "Unloaded ") + model);
    res.json({ ok: true });
  });
  app.get("/api/admin/runtime", allow("Admin"), async (req, res) => {
    requireValue(isPlatformAdmin(req.user), "Platform administrator required for this global setting", 403);
    const data = { manage: config.OLLAMA_MANAGE === "true" };
    if (config.OLLAMA_URL) {
      try {
        const get = (path) => call(nativeEndpoint(path), config.OLLAMA_KEY);
        const [all, active] = await Promise.all([
          get("/api/tags"),
          get("/api/ps"),
        ]);
        data.models = all.models.map((m) => {
          const loaded = active.models.find((a) => a.name === m.name);
          return {
            name: m.name,
            size: m.size,
            digest: m.digest,
            parameters: m.details?.parameter_size,
            quantization: m.details?.quantization_level,
            loaded: !!loaded,
            vram: loaded?.size_vram || 0,
          };
        });
      } catch (error) {
        data.issue = error.public ? error.message : connectionIssue(error);
      }
    }
    if (config.GPU_METRICS_URL) {
      try {
        const r = await fetch(endpoint(config.GPU_METRICS_URL, ""), {
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        });
        requireValue(r.ok, "GPU metrics unavailable", 502);
        data.gpu = (await r.text())
          .split("\n")
          .flatMap((line) => {
            const m = line.match(
              /^DCGM_FI_DEV_(GPU_UTIL|FB_USED|FB_FREE|GPU_TEMP)\{([^}]*)\}\s+([\d.]+)/,
            );
            return m
              ? [
                  {
                    gpu: m[2].match(/gpu="([^"]+)"/)?.[1] || "0",
                    metric: m[1],
                    value: Number(m[3]),
                  },
                ]
              : [];
          })
          .slice(0, 128);
      } catch {
        data.gpuUnavailable = true;
      }
    }
    res.json(data);
  });
}
