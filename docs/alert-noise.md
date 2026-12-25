# AI alert noise reducer

Operations → Observe → **Noise** turns alert history into a short list
of dedupe and tuning fixes. Paste or upload history, load the sample,
or analyze the workspace's own incidents. Virgo never silences, routes
or pages anything itself — suggestions are for a human to apply in
Alertmanager.

## History you can ingest

- **Alertmanager webhook payloads** — `{alerts:[{labels:{alertname,
  severity, service, instance}, status, startsAt, endsAt, fingerprint,
  annotations:{summary}}]}`.
- **Generic JSON** — a plain array, or `{incidents:[…]}` /
  `{entries:[…]}` with `name/title, service, severity, status,
  startsAt, endsAt, occurrence_count`.
- **CSV** — a header row with an `alertname`/`name` column plus any of
  `severity, service, instance, status, startsAt, endsAt, fingerprint`.
- **Workspace incidents** — one click analyzes the incidents already in
  Virgo (title, source, severity, occurrence count, first/last seen).

Caps: 1 MB pasted, 5,000 alerts per snapshot. Raw history is not
stored — only the normalized clusters and suggestions.

## Clustering and noise score

Near-duplicates cluster by a normalized template: numbers, IPs, UUIDs,
hex ids and quoted values are stripped, so `DiskFull /dev/sda1 92%` and
`DiskFull /dev/sdb2 97%` land in one cluster (per service). Each
cluster is scored 0–100 for noise with `[N1]` refs and named reasons:

- episode volume and share of all alerts;
- **flapping** — refiring ≤30 minutes after resolving;
- short episodes auto-resolving in <10 minutes;
- low/info/warning severity share;
- many instances alerting separately.

Sustained critical/high clusters get a signal discount and are
labelled **signal** (keep paging), not noise. The summary noise index
is the episode-weighted average; the grouped estimate counts one
notification per cluster per 4-hour window (Alertmanager `group_by` +
`repeat_interval: 4h`), so the reduction percentage is an estimate,
not a promise.

## Suggestions

- **Group** — `group_by: [alertname, service]`, `group_wait: 30s`,
  `group_interval: 5m`, `repeat_interval: 4h` for high-volume or
  multi-instance clusters, with estimated saving.
- **Inhibit** — a lower-severity cluster that mostly (≥60%, at least 3
  episodes) starts ≤10 minutes after a critical/high parent on the
  same service gets an `inhibit_rules` suggestion (`equal: [service]`).
- **Flap guard** — `for: 10m` plus threshold hysteresis for clusters
  refiring after resolving.
- **Silence candidate** — mostly low/info noisy clusters: route to a
  ticket/chat channel or silence with a review date. Critical/high is
  never suggested for silencing.
- **Keep** — sustained critical/high signal explicitly marked do not
  suppress.

## AI summary

With **AI summary** on, manual analysis may use the workspace model
(Operations, else Chat). The model sees only the clusters and
suggestions as untrusted data, must cite `[N1]`-style refs, invented
refs are stripped, and uncited output is discarded for the
deterministic template summary. The source (`ai`/`template`) and model
are labelled. No model configured simply means the template summary.

## Snapshots and diff

Each analysis name keeps snapshot history. Re-ingesting diffs against
the previous snapshot: new/gone clusters, newly flapping, quieted
(noisy → not noisy), and noise-index movement. Administrators can
archive/restore snapshots.

## Honest limits

- Snapshot-based: Virgo does not connect to Alertmanager, Prometheus
  or PagerDuty, and does not apply grouping/inhibition/silences.
- Clustering is template-based, not semantic; two differently worded
  alerts for one root cause stay separate unless inhibition
  co-occurrence catches them.
- Flapping/short-episode detection needs start/end times; untimed
  history scores volume and severity only.
- Inhibition is co-occurrence on the same service, not proof of
  causation — verify before applying.
- The grouped-notification estimate assumes 4-hour repeat windows;
  your Alertmanager timers may differ.
