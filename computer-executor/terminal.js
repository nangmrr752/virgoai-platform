// Real terminal executor: fixed read/diagnostic profiles only, executed
// with execFile argv arrays — never a shell, never caller-supplied
// commands. Output is capped and redacted; proof "live-terminal".
import { execFile } from "node:child_process";
import fs from "node:fs";

const SECRET_RE = /(sk-[a-z0-9]{16,}|ghp_[a-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN|password\s*[:=]\s*\S+|api[_-]?key\s*[:=]\s*\S+)/i;
export const redactTerm = (v, max = 4096) => String(v ?? "").slice(0, max)
  .replace(SECRET_RE, "[redacted]")
  .replace(/\b(token|secret|cookie|authorization)\s*[:=]\s*\S+/gi, "$1=[redacted]");

// profile -> list of fixed argv commands (first success wins per step).
export const PROFILE_COMMANDS = {
  system_info: [["uname", "-a"]],
  disk_usage: [["df", "-h"]],
  memory: [["free", "-m"]],
  network_interfaces: [["ip", "-brief", "address"]],
  listening_ports: [["ss", "-tln"]],
  process_list: [["ps", "-eo", "pid,comm,%cpu,%mem", "--sort=-%cpu"]],
  service_status: [], // built from validated service name below
};
export const TERMINAL_PROFILE_NAMES = Object.keys(PROFILE_COMMANDS);

function runArgv(argv, timeoutMs, cap) {
  return new Promise((resolve) => {
    execFile(argv[0], argv.slice(1),
      { timeout: timeoutMs, maxBuffer: Math.max(cap * 2, 65536),
        env: { PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
          HOME: "/tmp", LANG: "C" }, shell: false },
      (err, stdout, stderr) => resolve({
        ok: !err, code: err?.code ?? 0,
        out: redactTerm(`${stdout || ""}${stderr ? `\n${stderr}` : ""}`, cap),
        error: err ? redactTerm(err.message, 200) : null }));
  });
}
export async function runTerminalJob(body) {
  const started = Date.now();
  const cap = body.max_output_bytes || 16384;
  const timeoutMs = Math.min((body.timeout_seconds || 30) * 1000, 60000);
  const profile = body.tool === "terminal.observe"
    ? "system_info" : body.args?.profile;
  if (!TERMINAL_PROFILE_NAMES.includes(profile))
    throw Error("Terminal profile is not allowlisted; no arbitrary shell");
  let commands = PROFILE_COMMANDS[profile];
  if (profile === "service_status") {
    const service = String(body.args?.service || "");
    if (!/^[a-z0-9@_.-]+$/i.test(service))
      throw Error("Service name is invalid");
    commands = [["systemctl", "is-active", "--", service]];
  }
  const parts = [];
  for (const argv of commands) {
    const r = await runArgv(argv, timeoutMs, cap);
    parts.push(`$ ${argv.join(" ")}\n${r.out || r.error || "(no output)"}`);
    if (!r.ok && profile !== "service_status")
      parts.push(`(exit ${r.code})`);
  }
  if (profile === "system_info") {
    try {
      const rel = fs.readFileSync("/etc/os-release", "utf8")
        .split("\n").filter((l) => /^(NAME|VERSION_ID)=/.test(l)).join("\n");
      if (rel) parts.push(redactTerm(rel, 500));
    } catch { /* os-release optional */ }
  }
  const output = redactTerm(parts.join("\n"), cap);
  const summary = `Terminal profile ${profile} executed on isolated ` +
    `executor (proof: live-terminal)`;
  return { ok: true, executed: true, stub: false, proof: "live-terminal",
    exact_hash: body.exact_hash, tool: body.tool,
    duration_ms: Date.now() - started, output,
    observation: { surface: "terminal", summary, blocked_egress: 0 } };
}
