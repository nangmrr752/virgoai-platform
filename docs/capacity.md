# Capacity forecasting

**Operations → Capacity** forecasts when a resource runs out and drafts
autoscaling advice. Virgo **advises only** — it never scales, resizes,
or touches a cluster; you review and apply any YAML yourself.

## Ingest formats

Paste or upload (500 KB max) one of:

- **CSV** with header `timestamp,resource,metric,value,capacity`
  (resource/metric/capacity optional; timestamp ISO or epoch s/ms).
  Without a capacity column, series whose values stay ≤ 100 are treated
  as percent with capacity 100.
- **Prometheus JSON** — a `query_range` or instant-query response
  (`data.result[]` with `values`/`value`); resource comes from
  `instance`/`pod`/`deployment`/`node`/`job` labels, metric from
  `__name__`, optional `capacity` label.
- **Exposition text** — `metric{labels} value [timestamp]` lines
  (single snapshot; history builds across ingests only via CSV/range).

The **Sample metrics** button loads 30 days of CPU/memory/disk history
to see the forecast immediately.

## Forecast

Per series Virgo fits a least-squares linear trend (slope/day, R²) and,
with ≥ 14 days of history, a day-of-week seasonal index on detrended
residuals. It reports current value, headroom %, estimated exhaustion
date, 7/30/90-day horizon values, and confidence (high: ≥ 14 points
and R² ≥ 0.6).

Status: **critical** — at/over capacity, ≤ 7 days to exhaustion, or
< 10% headroom; **warning** — ≤ 30 days or < 20%; **watch** — ≤ 90
days or < 35%; otherwise **ok**.

## Autoscaling advice

For CPU/memory series, with your current replica count:

- **HPA** (`autoscaling/v2`): replicas needed now for a 70% target
  utilization, min/max bounds, ready-to-review YAML.
- **VPA** (`autoscaling.k8s.io/v1`, `updateMode: "Off"` —
  recommendation only): request = p95 + 15%, limit = max + 25%.

## Headroom alerts

Administrators can run **Raise headroom alerts** on the latest
snapshot: each warning/critical series opens one deduped incident
(`capacity:<resource>:<metric>` group key) until resolved.

## Limits

Linear + weekly-seasonal only — step changes, launches and monthly
cycles will bend the forecast; confidence and R² say how much to trust
it. Re-ingest weekly. Snapshots keep the last 200 points per series.
