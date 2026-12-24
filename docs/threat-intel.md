# Threat intel CVE watch

Operations → Governance → **Intel** watches known-exploited and
high-probability CVEs against the software you actually run. Paste or
upload a feed; Virgo scores patch priority and matches every CVE
against your latest [SBOM snapshots](sbom-risk.md). Virgo fetches no
feed itself and never patches anything.

## Feeds you can ingest

- **CISA KEV catalog** — the Known Exploited Vulnerabilities JSON
  (`{vulnerabilities:[{cveID, vendorProject, product, dueDate,
  knownRansomwareCampaignUse, …}]}`) from
  <https://www.cisa.gov/known-exploited-vulnerabilities-catalog>.
- **FIRST EPSS export** — JSON (`{data:[{cve, epss, percentile,
  date}]}`) or the daily CSV (`cve,epss,percentile`, leading
  `#`-comment lines are skipped) from <https://www.first.org/epss/>.
- **NVD-style** — `{vulnerabilities:[{cve:{id, descriptions, metrics,
  configurations}}]}`; CVSS and the first CPE product are read.
- **Generic JSON/CSV** — `{entries:[{cve, vendor, product, severity,
  cvss, epss, percentile, kev, ransomware, due_date, fixed}]}` or a
  CSV with a `cve` column.

A mixed array of KEV rows and EPSS rows for the same CVE merges into
one entry, so you can combine feeds in a single paste. Caps: 1 MB
pasted, 5,000 CVEs per snapshot. Raw feeds are not stored — only the
normalized, scored entries.

## SBOM matching

Each CVE is matched against the components of the latest active SBOM
snapshot of every application in the workspace:

- **Confirmed** — the CVE id is reported in a component's
  vulnerabilities in the SBOM itself.
- **Possible** — the feed's product name matches a component name
  (normalized, prefix-tolerant, e.g. `Log4j2` vs `log4j-core` style
  names may still need a human check). Verify the version before
  acting; Virgo does not evaluate affected-version ranges.

If no SBOM has been ingested yet, the watch still scores the feed and
says so — ingest one under Governance → SBOM to enable matching.

## Patch priority (0–100)

Per CVE, with named reasons and `[T1]`, `[T2]`, … refs, worst first:

| Signal | Points |
| --- | --- |
| CISA KEV (known exploited) | +45 |
| Known ransomware campaign use | +15 |
| EPSS probability | up to +30 (EPSS × 30) |
| CVSS | up to +15 (CVSS × 1.5) |
| KEV due date passed / due within 7 days | +10 / +6 |
| Confirmed SBOM match / possible match | +10 / +4 |

The watch gate is about **your** exposure: **block** when a
known-exploited or ransomware CVE matches your SBOM (or any matched
CVE scores ≥70), **caution** when anything matches, **proceed** when
nothing matches — an unmatched KEV entry is watch-only.

## Snapshots, diff and incidents

Every ingest is kept as a snapshot of its named watch and diffed
against the previous one: CVEs added/removed, newly KEV, newly
ransomware, newly matched, matches resolved, and EPSS jumps of
≥20 points. Search and filter (matched / KEV / ransomware /
EPSS ≥50%) apply across the visible snapshots.

An urgent match — matched and (KEV, ransomware, EPSS ≥50% or
priority ≥70) — opens a deduped incident (`threat-intel:<watch>`);
a later snapshot with no urgent match auto-resolves it while it is
still open and unassigned. Administrators can archive/restore
snapshots. Every ingest is audit-logged.

## Honest limits

- Snapshot-based only: no live KEV/EPSS polling or webhook yet —
  re-ingest the feed to refresh. A partial feed looks like a smaller
  threat picture.
- Possible matches are product-name heuristics, not
  affected-version-range evaluation; confirmed matches are only as
  good as the vulnerabilities your SBOM scanner reported.
- EPSS is a probability of exploitation activity, not proof your
  deployment is reachable; priority is a triage heuristic.
- Virgo holds no patching credentials and never upgrades, removes or
  reconfigures a component.
