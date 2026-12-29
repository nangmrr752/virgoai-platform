// Shared validation for Worker requests and the Docker executor. No shell command text is accepted.
export function registryTarget(value) {
  const host = String(value?.registry || "").trim().toLowerCase();
  const repository = String(value?.repository || "").trim();
  if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]+(?::\d{1,5})?$/.test(host) || /^\d+\.\d+\.\d+\.\d+/.test(host) || /(?:^|\.)(localhost|local|internal|lan)(?::\d+)?$/.test(host)) throw new Error("Use a registry hostname such as docker.io or ghcr.io, without a URL path.");
  // A port, if given, must be 1-65535 (":0", ":00" or ":70000" are rejected here with a clear message).
  const port = host.match(/:(\d+)$/)?.[1];
  if (port !== undefined && (Number(port) < 1 || Number(port) > 65535)) throw new Error("Invalid registry port.");
  if (repository.length > 200 || !/^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*$/.test(repository)) throw new Error("Use a lowercase registry repository such as your-team/your-app.");
  return { registry: host, repository };
}
export function repoPath(value, fallback = ".") {
  const text = value == null || value === "" ? fallback : String(value);
  if (text === ".") return text;
  if (text.length > 240 || text.includes("\\") || text.startsWith("/") || text.split("/").some((p) => !p || p === "." || p === ".." || p === ".git") || /[\x00-\x1f]/.test(text)) throw new Error("Docker paths must stay inside the repository.");
  return text;
}
export function dockerOptions(value = {}) {
  const context = repoPath(value.context, "."), dockerfile = repoPath(value.dockerfile, "Dockerfile");
  if (dockerfile === ".") throw new Error("Choose a Dockerfile path.");
  const tag = value.tag ? String(value.tag) : "";
  if (tag && !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$/.test(tag)) throw new Error("Invalid Docker image tag.");
  const platform = String(value.platform || "linux/amd64");
  if (!["linux/amd64", "linux/arm64"].includes(platform)) throw new Error("Choose linux/amd64 or linux/arm64.");
  const stage = String(value.stage || "");
  if (stage && !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,79}$/.test(stage)) throw new Error("Invalid build stage.");
  const args = value.buildArgs || {};
  if (!args || typeof args !== "object" || Array.isArray(args) || Object.keys(args).length > 20 || Object.entries(args).some(([k,v]) => !/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(k) || typeof v !== "string" || v.length > 2000 || /[\x00-\x1f]/.test(v))) throw new Error("Use at most 20 non-secret string build arguments.");
  return { context, dockerfile, tag, platform, stage, buildArgs: args, push: value.push === true };
}

// --- Executor-environment registry allowlist (finding 7) ---
// The job payload never decides which registries are trusted: the operator
// lists exact host[:port] entries in CODER_ALLOWED_REGISTRIES and every
// registry the executor may name (push target, Dockerfile base images) must
// match one exactly. Unset/empty means no Docker build job is accepted.
const REGISTRY_HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]+(?::\d{1,5})?$/;
export function allowedRegistries(value = process.env.CODER_ALLOWED_REGISTRIES) {
  const entries = String(value || "").split(",").map((entry) => entry.trim().toLowerCase()).filter(Boolean);
  for (const entry of entries) {
    const port = entry.match(/:(\d+)$/)?.[1];
    if (!REGISTRY_HOST.test(entry) || /^\d+\.\d+\.\d+\.\d+/.test(entry) ||
        /(?:^|\.)(localhost|local|internal|lan)(?::\d+)?$/.test(entry) ||
        (port !== undefined && (Number(port) < 1 || Number(port) > 65535)))
      throw new Error(`Invalid CODER_ALLOWED_REGISTRIES entry "${entry}": use exact public registry hostnames such as docker.io,ghcr.io.`);
  }
  return new Set(entries);
}
export function assertRegistryAllowed(host, allowlist) {
  if (!allowlist || allowlist.size === 0)
    throw new Error("Docker builds are denied until the operator sets CODER_ALLOWED_REGISTRIES on the executor (exact hostnames, e.g. docker.io,ghcr.io).");
  if (!allowlist.has(String(host || "").toLowerCase()))
    throw new Error(`Registry "${host}" is not on the executor CODER_ALLOWED_REGISTRIES allowlist.`);
}

// True for loopback/private/link-local/reserved/multicast addresses. Used to
// refuse registry hostnames that resolve inside the operator's network
// before any login/push traffic is sent to them.
export function isPrivateIp(ip) {
  const text = String(ip || "").trim().toLowerCase();
  const mapped = text.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIp(mapped[1]);
  if (text.includes(":")) {
    if (text === "::1" || text === "::") return true;
    const head = text.split(":")[0];
    const first = head === "" ? 0 : parseInt(head, 16);
    if (Number.isNaN(first)) return true; // unparseable: fail closed
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local (incl. fd00:ec2::254)
    if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    if (first === 0x2001 && /^2001:0?db8:/.test(text)) return true; // documentation
    return false;
  }
  const parts = text.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d+$/.test(part) || Number(part) > 255)) return true;
  const [a, b] = parts.map(Number);
  return a === 0 || a === 10 || a === 127 || // this-host, private, loopback
    (a === 169 && b === 254) || // link-local (cloud metadata)
    (a === 172 && b >= 16 && b <= 31) || // private
    (a === 192 && b === 168) || // private
    (a === 192 && b === 0) || (a === 192 && b === 2) || // IETF special / TEST-NET-1
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51) || (a === 203 && b === 0) || // TEST-NET-2/3
    a >= 224; // multicast + reserved + broadcast
}

// --- Digest-pinned Dockerfile images (finding 7) ---
// BuildKit pulls missing FROM images daemon-side even with --network none,
// so every external image a repository Dockerfile names (FROM, COPY --from,
// RUN --mount=from=, the # syntax= frontend) must be digest-pinned, come
// from an allowlisted registry, and already exist on the daemon (the caller
// checks presence; the executor never pulls).
const IMAGE_REF = /^([a-z0-9]+(?:[._-][a-z0-9]+)*(?:(?::\d{1,5})?\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*)(?::([a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}))?@sha256:([a-f0-9]{64})$/;
export function imageRegistryHost(name) {
  const first = String(name).split("/")[0];
  return first.includes(".") || first.includes(":") || first === "localhost" ? first : "docker.io";
}
function externalImage(ref, stages, allowlist, where) {
  const text = String(ref || "");
  if (text.toLowerCase() === "scratch" || stages.has(text.toLowerCase()) || /^\d+$/.test(text)) return null;
  if (text.includes("$"))
    throw new Error(`${where} uses a variable image reference ("${text}"); inline a digest-pinned image so the executor can verify it.`);
  const match = text.match(IMAGE_REF);
  if (!match)
    throw new Error(`${where} image "${text}" must be digest-pinned as name[:tag]@sha256:<64 hex>; the executor never pulls base images.`);
  assertRegistryAllowed(imageRegistryHost(match[1]), allowlist);
  return text;
}
export function dockerfileExternalImages(content, allowlist) {
  const images = [];
  const stages = new Set();
  // Join backslash line continuations, then walk instructions.
  const lines = String(content || "").replace(/\\\r?\n/g, " ").split(/\r?\n/);
  let directives = true;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      if (directives) {
        const syntax = line.match(/^#\s*syntax\s*=\s*(\S+)$/i);
        if (syntax) {
          const image = externalImage(syntax[1], stages, allowlist, "Dockerfile # syntax= frontend");
          if (image) images.push(image);
        }
      }
      continue;
    }
    directives = false;
    const tokens = line.split(/\s+/);
    const instruction = tokens[0].toUpperCase();
    if (instruction === "FROM") {
      let index = 1;
      while (index < tokens.length && tokens[index].startsWith("--")) {
        index += tokens[index].includes("=") ? 1 : 2; // e.g. --platform=linux/amd64 or --platform linux/amd64
      }
      const image = externalImage(tokens[index], stages, allowlist, "FROM");
      if (image) images.push(image);
      if (tokens[index + 1]?.toUpperCase() === "AS" && tokens[index + 2]) stages.add(tokens[index + 2].toLowerCase());
    } else if (instruction === "COPY") {
      for (let index = 1; index < tokens.length; index += 1) {
        const from = tokens[index].match(/^--from=(.+)$/)?.[1] || (tokens[index] === "--from" ? tokens[index + 1] : null);
        if (from) {
          const image = externalImage(from, stages, allowlist, "COPY --from");
          if (image) images.push(image);
        }
      }
    } else if (instruction === "RUN") {
      for (const token of tokens.slice(1)) {
        const mount = token.match(/^--mount=(.+)$/)?.[1];
        const from = mount?.split(",").find((part) => part.startsWith("from="))?.slice(5);
        if (from) {
          const image = externalImage(from, stages, allowlist, "RUN --mount from");
          if (image) images.push(image);
        }
      }
    }
  }
  return [...new Set(images)];
}
