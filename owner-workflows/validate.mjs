// Read-only validation for the owner workflow pack.
//
// The prepared workflows in this directory are deliberately NOT in
// .github/workflows/: the GitHub App used for pull requests has no
// workflows permission, so enabling each one is a repository-owner step
// in the GitHub web UI (docs/owner-workflow-pack.md). This validator
// checks the pack is complete, least-privilege and safe to copy in —
// it never copies, pushes or enables anything.
//
// Usage: node owner-workflows/validate.mjs
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Each prepared workflow: the file the owner copies, the permissions it
// may declare (least privilege per job), and the markers that prove the
// safety contract (owner-step header, draft-only release, and so on).
export const PACK = [
  { file: "executors.yml", permissions: ["contents: read"],
    markers: ["OWNER STEP", "pentest-executor", "computer-executor",
      "relay-agent", "ssh-winrm-executor", "npm test",
      "npm audit --package-lock-only", "cloudflare"] },
  { file: "pages.yml", permissions: ["contents: read", "pages: read",
      "pages: write", "id-token: write"],
    markers: ["OWNER STEP", "actions/deploy-pages",
      "node docs-site/pages/validate.mjs"] },
  { file: "codeql.yml", permissions: ["contents: read",
      "security-events: write", "actions: read"],
    markers: ["OWNER STEP", "github/codeql-action/init",
      "github/codeql-action/analyze", "security-extended"] },
  { file: "release.yml", permissions: ["contents: read",
      "contents: write"],
    markers: ["OWNER STEP", "workflow_dispatch", "--draft",
      "never re-tag", "needs: validate"] },
  { file: "backup-tools.yml", permissions: ["contents: read"],
    markers: ["OWNER STEP", "backup-tools-proof.sh", "postgres:17",
      "Dockerfile.backup-tools", "restore drill"] },
];

const SECRET_SHAPED = [
  /ghp_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/,
  /AKIA[0-9A-Z]{16}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /(?:api[_-]?key|password|secret|token)\s*[:=]\s*["'][^"']{8,}["']/i,
];

export async function validatePack(root = ROOT) {
  const checks = [];
  const check = (name, ok, detail = "") =>
    checks.push({ name, ok: Boolean(ok), detail });
  for (const entry of PACK) {
    const prepared = path.join(root, "owner-workflows", entry.file);
    const live = path.join(root, ".github", "workflows", entry.file);
    check(`${entry.file}: prepared file exists`, existsSync(prepared));
    // The whole point of the pack: nothing is live until the owner
    // copies it in through the web UI.
    check(`${entry.file}: not enabled in .github/workflows`,
      !existsSync(live));
    if (!existsSync(prepared)) continue;
    const text = await readFile(prepared, "utf8");
    check(`${entry.file}: declares a name and triggers`,
      /^name:/m.test(text) && /^on:/m.test(text));
    for (const permission of entry.permissions)
      check(`${entry.file}: declares ${permission}`,
        text.includes(permission));
    // No permission beyond the allowlist: every `x: write` line must be
    // one of the declared permissions for this workflow.
    const writes = [...text.matchAll(/^\s+([\w-]+): write$/gm)]
      .map((m) => `${m[1]}: write`);
    check(`${entry.file}: no undeclared write permissions`,
      writes.every((w) => entry.permissions.includes(w)),
      writes.join(", "));
    for (const marker of entry.markers)
      check(`${entry.file}: contains ${marker}`, text.includes(marker));
    check(`${entry.file}: no secret-shaped text`,
      !SECRET_SHAPED.some((re) => re.test(text)));
    // Major-version tags today; a full 40-char commit SHA is also
    // accepted so the owner can SHA-pin once each SHA is verified
    // against the action's repository (never invent one).
    check(`${entry.file}: actions are version-pinned`,
      [...text.matchAll(/uses:\s*(\S+)/g)]
        .every((m) => /@(v\d+|[0-9a-f]{40})$/.test(m[1])));
    // Hardening invariants (security scan 2026-12-28, Low): checkout
    // must not persist the token into git config where repository code
    // runs, every job is time-bounded, and no write permission is
    // granted workflow-wide (write scopes live on the single job that
    // needs them and runs no repository code).
    const checkouts =
      [...text.matchAll(/uses:\s*actions\/checkout@/g)].length;
    const noPersist =
      [...text.matchAll(/persist-credentials:\s*false/g)].length;
    check(`${entry.file}: checkout persist-credentials false`,
      checkouts > 0 && noPersist >= checkouts,
      `${noPersist}/${checkouts}`);
    const jobs = [...text.matchAll(/^\s+runs-on:/gm)].length;
    const timeouts = [...text.matchAll(/timeout-minutes:/g)].length;
    check(`${entry.file}: every job has a timeout`,
      jobs > 0 && timeouts >= jobs, `${timeouts}/${jobs}`);
    check(`${entry.file}: no workflow-level write permission`,
      !/^ {2}[\w-]+: write$/m.test(text));
  }
  // The Pages copy in the pack must not drift from the deploy pack's
  // canonical workflow.
  const packPages = path.join(root, "owner-workflows", "pages.yml");
  const canonical = path.join(root, "docs-site", "pages", "pages.yml");
  if (existsSync(packPages) && existsSync(canonical))
    check("pages.yml: identical to docs-site/pages/pages.yml",
      (await readFile(packPages, "utf8")) ===
        (await readFile(canonical, "utf8")));
  return { ok: checks.every((c) => c.ok), checks };
}

if (process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { ok, checks } = await validatePack();
  for (const c of checks)
    console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name}` +
      (c.detail && !c.ok ? ` (${c.detail})` : ""));
  console.log(ok ? `\nOwner workflow pack valid (${checks.length} checks).`
    : "\nOwner workflow pack INVALID — fix the FAIL lines above.");
  process.exit(ok ? 0 : 1);
}
