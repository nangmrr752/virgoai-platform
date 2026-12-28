import React, { useEffect, useState } from "react";
export function Repository({ info, api, fail, edit, draft }) {
  const [path, select] = useState(info.files[0]),
    [file, set] = useState(null),
    [content, change] = useState(""),
    [busy, run] = useState(""),
    [output, show] = useState(null);
  async function act(action) {
    let message;
    if (action === "commit") {
      message = prompt(
        "Commit " + path + " to " + info.branch + "? Enter the commit message.",
      );
      if (!message?.trim()) return;
    }
    run(action);
    show(null);
    try {
      const result = await api("project/" + action, {
        path,
        content,
        message,
        revision: file?.revision,
      });
      if (action === "open") {
        set(result);
        change(result.content);
      } else if (action === "commit") {
        set(null);
        show({ stdout: "Committed to " + info.branch + ". Reopen to edit." });
      } else show(result);
    } catch (e) {
      fail(e);
    } finally {
      run("");
    }
  }
  const dirty = file && file.content !== content;
  return (
    <details className="lab">
      <summary>
        {info.repo} · {info.branch}
      </summary>
      <fieldset disabled={!!busy} className="stack">
        <div className="row">
          <select
            aria-label="Project file"
            value={path}
            onChange={(e) => {
              if (dirty && !confirm("Discard edits?")) return;
              select(e.target.value);
              set(null);
              show(null);
            }}
          >
            {info.files.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
          <button
            onClick={() => {
              if (!dirty || confirm("Discard edits?")) act("open");
            }}
          >
            Open
          </button>
        </div>
        {file && (
          <>
            <textarea
              spellCheck={false}
              rows="12"
              aria-label="File contents"
              value={content}
              onChange={(e) => {
                change(e.target.value);
                show(null);
              }}
            />
            <div className="row wrap">
              <button
                disabled={!!draft || content.length > 31500}
                onClick={() => edit("Review " + path + "\n" + content)}
              >
                Prepare AI review
              </button>
              {info.executor && (
                <>
                  <button onClick={() => act("validate")}>Run tests</button>
                  <button onClick={() => act("build")}>Docker build</button>
                  {/\.html?$/i.test(path) && (
                    <button onClick={() => act("preview")}>Screenshots</button>
                  )}
                </>
              )}
              {info.write && (
                <button
                  className="primary"
                  disabled={!dirty}
                  onClick={() => act("commit")}
                >
                  Commit edit
                </button>
              )}
            </div>
            {dirty && (
              <details>
                <summary>Original file</summary>
                <pre>{file.content}</pre>
              </details>
            )}
          </>
        )}
        {busy && <p role="status">{busy}…</p>}
        {output?.images
          ? output.images.map((x) => (
              <figure key={x.width}>
                <figcaption>
                  {x.width} × {x.height}
                </figcaption>
                <img
                  width={x.width}
                  src={"data:image/jpeg;base64," + x.base64}
                  alt="Rendered HTML"
                />
              </figure>
            ))
          : output && (
              <pre>
                {output.ok === false ? "Failed\n" : ""}
                {output.stdout}
                {output.stderr}
              </pre>
            )}
      </fieldset>
    </details>
  );
}
const gb = (bytes) =>
  Number.isFinite(bytes) ? (bytes / 1e9).toFixed(2) + " GB" : "Unknown size";

export function Runtime({ api, providers, choose }) {
  const [data, set] = useState(null),
    [busy, lock] = useState(""),
    [error, warn] = useState(""),
    [tag, edit] = useState(""),
    [servers, save] = useState([]),
    [name, select] = useState(""),
    [benchmarks, scores] = useState(new Map()),
    [inventory, show] = useState(null),
    [hardware, metrics] = useState(null);

  async function run(label, task) {
    lock(label);
    warn("");
    try {
      await task();
    } catch (e) {
      warn(label + " failed. " + e.message);
    } finally {
      lock("");
    }
  }
  const refresh = async () => set(await api("admin/runtime"));
  useEffect(() => {
    run("Runtime check", refresh);
    api("admin/settings")
      .then((result) => {
        const entries = result.items.filter(
          (s) =>
            s.kind === "provider" &&
            s.enabled &&
            ["ollama", "vllm", "openai", "openai-compatible"].includes(
              s.config.type,
            ),
        );
        save(entries);
        select(entries[0]?.name || "");
      })
      .catch((e) => warn(e.message));
  }, []);
  function change(action, model, digest) {
    const message =
      action === "delete"
        ? "Permanently remove " + model + " from the shared Ollama server?"
        : action === "pull"
          ? "Download " +
            model +
            " to the shared server? This may use several GB of disk space."
          : action + " " + model + " on the shared server?";
    if (!confirm(message)) return;
    run(action, async () => {
      if (["delete", "pull"].includes(action))
        await api("admin/runtime/library", { action, model, digest });
      else await api("admin/runtime", { model, load: action === "Load" });
      if (action === "pull") edit("");
      await refresh();
    });
  }
  const loaded = data?.models?.filter((m) => m.loaded) || [];
  return (
    <div className="stack model-hub">
      <section className="card stack">
        <div className="row wrap">
          <h2>Local model hub</h2>
          <button
            disabled={!!busy}
            className="right"
            onClick={() => run("Runtime check", refresh)}
          >
            Refresh runtime
          </button>
        </div>
        {busy && <small role="status">{busy} in progress…</small>}
        {error && <p role="alert">{error}</p>}
        {data?.models ? (
          <>
            <div className="hub-stats">
              {[
                [data.models.length, "Installed"],
                [loaded.length, "Loaded"],
                [gb(loaded.reduce((sum, m) => sum + m.vram, 0)), "GPU memory"],
              ].map(([value, label]) => (
                <div key={label}>
                  <small>{label}</small>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
            {data.models.map((m) => (
              <div className="hub-model" key={m.name}>
                <div>
                  <strong>{m.name}</strong>
                  <small>
                    {[
                      gb(m.size),
                      m.parameters,
                      m.quantization,
                      m.loaded ? gb(m.vram) + " VRAM" : "Unloaded",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </div>
                {benchmarks.has(m.name) && (
                  <small role="status">{benchmarks.get(m.name)}</small>
                )}
                <div className="row wrap">
                  <button
                    disabled={!!busy}
                    onClick={() => {
                      if (
                        confirm(
                          "Run one fixed prompt on " +
                            m.name +
                            "? This may load the model and uses up to 64 output tokens.",
                        )
                      ) {
                        run("Benchmark", async () => {
                          const result = await api("admin/runtime/benchmark", {
                            model: m.name,
                          });
                          const rate =
                            result.rate == null
                              ? "Rate unavailable"
                              : result.rate.toFixed(1) + " tokens/s";
                          scores((previous) =>
                            new Map(previous).set(
                              m.name,
                              rate + " · " + result.ms + " ms total",
                            ),
                          );
                          await refresh();
                        });
                      }
                    }}
                  >
                    Benchmark
                  </button>
                  <button
                    disabled={!!busy}
                    onClick={() => change(m.loaded ? "Unload" : "Load", m.name)}
                  >
                    {m.loaded ? "Unload" : "Load for 10 min"}
                  </button>
                  {data.manage && !m.loaded && m.digest && (
                    <button
                      disabled={!!busy}
                      onClick={() => change("delete", m.name, m.digest)}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            ))}
            {data.manage ? (
              <form
                className="row wrap"
                onSubmit={(e) => {
                  e.preventDefault();
                  change("pull", tag.trim());
                }}
              >
                <input
                  aria-label="Ollama model tag"
                  placeholder="Model tag, e.g. gemma3:4b"
                  value={tag}
                  maxLength={128}
                  onChange={(e) => edit(e.target.value)}
                />
                <button disabled={!!busy || !tag.trim()}>Install model</button>
              </form>
            ) : (
              <small>
                Downloads and removal are off. Enable OLLAMA_MANAGE on the
                server to manage installed models.
              </small>
            )}
          </>
        ) : data?.issue ? (
          <p role="alert">
            Ollama · {data.issue}. Check the server address and network access,
            then refresh.
          </p>
        ) : (
          data && (
            <small>
              Configure OLLAMA_URL to manage a native Ollama server.
            </small>
          )
        )}
        {data?.gpuUnavailable && <small>GPU metrics unavailable</small>}
        {data?.gpu?.map((g) => (
          <small key={g.gpu + g.metric}>
            GPU {g.gpu} · {g.metric} · {g.value}
            {g.metric === "GPU_UTIL"
              ? "%"
              : g.metric === "GPU_TEMP"
                ? " °C"
                : " MiB"}
          </small>
        ))}
        <div className="row wrap">
          <button
            disabled={!!busy}
            onClick={() =>
              run("Metrics", async () =>
                metrics((await api("operations/ai")).hardware),
              )
            }
          >
            Check workspace hardware
          </button>
          <small>Prometheus · CPU, memory and GPU</small>
        </div>
        {hardware && (
          <div className="hub-stats">
            {["CPU busy", "Memory used", "GPU usage"].map((label, i) => (
              <div key={label}>
                <small>{label}</small>
                <strong>
                  {hardware[i] == null ? "N/A" : hardware[i].toFixed(1) + "%"}
                </strong>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="card stack">
        <div className="row wrap">
          <h2>Provider inventory</h2>
          <button className="right" onClick={providers}>
            Manage providers
          </button>
        </div>
        {servers.length ? (
          <div className="row wrap">
            <select
              aria-label="Inference provider"
              value={name}
              disabled={!!busy}
              onChange={(e) => {
                select(e.target.value);
                show(null);
              }}
            >
              {servers.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name} · {s.config.type} ·{" "}
                  {!s.config.route
                    ? "Saved only"
                    : s.config.backup
                      ? "Backup"
                      : "Primary"}
                </option>
              ))}
            </select>
            <button
              className="primary"
              disabled={!!busy}
              onClick={() =>
                run("Discovery", async () => {
                  show(null);
                  const result = await api("admin/model-inventory", { name });
                  show(result);
                  choose(
                    result.models
                      .filter((m) => m.available && m.approved)
                      .map((m) => m.id),
                  );
                })
              }
            >
              Scan provider
            </button>
          </div>
        ) : (
          <small>
            Add an enabled Ollama, vLLM or OpenAI-compatible provider to
            discover models.
          </small>
        )}
        {inventory && (
          <>
            <small>
              {inventory.ms} ms discovery ·{" "}
              {inventory.models.filter((m) => m.available).length} available.
              Approved IDs are suggested in Model routing below.
            </small>
            <small>
              Latency covers all {inventory.team || "workspace"} requests per
              model over 24 hours.
            </small>
            {inventory.models.map((m) => (
              <div key={m.id} className="hub-model">
                <div>
                  <strong>{m.id}</strong>
                  <small>
                    {m.available ? "Available" : "Missing"} ·{" "}
                    {m.assigned ? "Assigned" : "Unassigned"}
                    {!m.approved && " · Blocked by deployment"}
                  </small>
                </div>
                <small>
                  {m.performance
                    ? m.performance.requests +
                      " requests · P50 " +
                      m.performance.median +
                      " ms · P95 " +
                      m.performance.p95 +
                      " ms"
                    : "No recent measurements"}
                </small>
              </div>
            ))}
          </>
        )}
      </section>
    </div>
  );
}
