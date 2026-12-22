# Database health & slow-query advisor

Operations → **Database** turns a snapshot of your PostgreSQL workload
into a ranked, redacted slow-query report with index drafts to review.

## Ingest

Paste or upload (500 KB cap) any of:

- `pg_stat_statements` CSV export with `query,calls,total_exec_time,
  mean_exec_time,max_exec_time,rows` columns (older `total_time` /
  `mean_time` names work too),
- the same as a JSON array of row objects,
- psql aligned table output with a `query` column,
- PostgreSQL slow-log lines: `duration: 1234.5 ms statement: SELECT …`
  (set `log_min_duration_statement` on your server).

## What Virgo does

- **Fingerprints** each query: string/number/email/UUID literals become
  `?`, `IN (?, ?, ?)` collapses, comments drop. Only the redacted
  fingerprint and aggregate stats are stored — never raw query text.
- **Aggregates** by fingerprint: calls, total/mean/max ms, rows, and
  share of total database time, ranked heaviest first as `[Q1]`, `[Q2]`, …
- **Flags patterns**: `SELECT *`, unbounded scans, leading-`%` LIKE,
  sort without LIMIT, OFFSET pagination, `NOT IN`, functions on filtered
  columns, many joins, whole-table `COUNT(*)`, N+1-shaped frequency,
  and mean time ≥100 ms / ≥1 s.
- **Suggests indexes** from WHERE/JOIN columns as
  `CREATE INDEX CONCURRENTLY …` drafts.
- **Scores health** 0–100 from top-query dominance, slow-query share
  and flagged patterns, with named reasons.
- **AI summary** (optional): the workspace model must cite findings as
  `[Q1]`; invented citations are stripped and an uncitable answer falls
  back to a labelled template.

## Honest limits

- Virgo **never connects to or modifies any database**. It holds no
  database credentials; index suggestions are drafts.
- Verify every suggestion with `EXPLAIN (ANALYZE, BUFFERS)` and check
  for equivalent existing indexes before creating one — a redundant
  index taxes every write.
- Pattern flags are heuristics from query shape and aggregate stats,
  not execution plans; a flagged query may already be well indexed,
  and a clean-looking query can still wait on locks or I/O.
- `pg_stat_statements` aggregates since its last reset; note the window
  when comparing imports.

Migration `0052_db_health`.
