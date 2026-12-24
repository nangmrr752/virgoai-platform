# SBOM & dependency risk

Operations → Governance → **SBOM** ingests a software bill of
materials per application, scores every component for known
vulnerabilities and license risk, and diffs each new snapshot
against the previous one — so a release review can answer "what
changed, what is vulnerable, and what license are we shipping?"
from one screen.

## Ingest formats

Paste or upload (max 200 KB, up to 2,000 components):

- **CycloneDX JSON** — `components[]` with `licenses`, `purl`, and
  `vulnerabilities[]` (ratings/CVSS + `affects` refs), as produced
  by Syft, Trivy, cdxgen or Dependency-Track exports.
- **SPDX JSON** — `packages[]` with `versionInfo`,
  `licenseConcluded`/`licenseDeclared` and purl external refs.
- **npm `package-lock.json`** — direct vs transitive is derived
  from the `node_modules` path; licenses come from the lockfile.
- **Generic JSON** — `{components:[{name,version,license,ecosystem,
  vulnerabilities:[{id,severity,cvss,fixed}]}]}`.
- **CSV** — header row `name,version,license,ecosystem,vuln,
  severity,fixed`.

Duplicate `name@version` rows are merged (vulnerabilities unioned).

## Scoring

Each component gets a 0–100 risk score with named reasons and a
`[S1]`, `[S2]`, … reference, worst first:

- Vulnerabilities: critical +62, high +32, medium +15, low +6,
  info +2 (severity from the SBOM, or derived from CVSS), plus +8
  when a critical/high vulnerability records no fixed version.
- Licenses (pattern-based classification): strong copyleft /
  source-available (GPL, AGPL, SSPL…) +22, proprietary +14, weak
  copyleft (LGPL, MPL, EPL…) +12, unknown expression +10, no
  license declared +18, permissive (MIT, Apache, BSD, ISC…) +0.
- No version pinned: +6.

The application score combines the worst component, vulnerability
volume (any critical floors the score at 70) and license flags,
with a gate: **proceed** <40, **caution** 40–69, **block** 70+.
License-class and ecosystem breakdowns, vulnerable-component and
fixable counts are shown per snapshot.

## Snapshots, diff and incidents

Every ingest is kept as a snapshot (application, owner,
environment, format). A new snapshot of the same application is
diffed against the previous active one: added / removed /
version-changed components, new vulnerabilities, fixed
vulnerabilities, and risk before → after. Ingesting an SBOM with
critical or high vulnerabilities opens a deduped incident
(`sbom:<app>`) naming the worst findings; a later clean snapshot
auto-resolves it while it is still open and unassigned.
Archive/restore is administrator-only.

## Honest limits

- **Virgo fetches no vulnerability feed.** It scores the
  vulnerabilities your SBOM already reports — generate it with a
  scanner that embeds them (Trivy/Syft + Grype, cdxgen with audit),
  or a plain component list will score licenses only.
- License classification is pattern matching on the declared
  expression, not legal advice; dual-license expressions
  (`MIT OR GPL-2.0`) are flagged at the stricter class for review.
- No reachability analysis: a vulnerable transitive dependency
  counts the same as a direct one (direct/transitive is shown
  where the format provides it).
- Pasted SBOMs are capped at 200 KB / 2,000 components; very large
  monorepo SBOMs should be split per application.
- Virgo never modifies dependencies or lockfiles.
