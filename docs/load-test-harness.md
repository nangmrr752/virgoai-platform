# Load test harness

Admin → **Load test** (`#Admin/load-test`) runs a safe, bounded load
check against this server's own fixed local scenarios and stores the
report per workspace (migration `0112_load_test_harness`).

## Scenarios (fixed, read-only, loopback only)

| Scenario | Target |
| --- | --- |
| Health endpoint | `GET /health/ready` |
| Session state API | `GET /api/state` with your session |
| App shell / docs entry | `GET /` |
| Executor registry API | `GET /api/operations/computer-agent` (read only, nothing dispatched) |
| Vendor validation API | `GET /api/operations/vendor-validation` (read only, no vendor probed) |

Arbitrary URLs, hosts and target fields are refused. The harness only
ever calls `http://127.0.0.1:<PORT>` on this deployment.

## Hard caps

- Administrator only; one run at a time (a second run is refused 409).
- At most 500 requests, concurrency 20, rate cap 50 rps, 30 seconds,
  5 second per-request timeout. A run that would exceed the duration
  cap at the chosen rate is refused before it starts.
- Read-only `GET` requests only; nothing is written except the report
  row and an audit event.

## Metrics, thresholds, reports

Each run records requests, errors and error rate, elapsed time,
achieved rps, bytes, status counts and latency min/p50/p95/p99/max/avg.
Thresholds are administrator-set (default p95 ≤ 1000 ms, error rate
≤ 1%); the run passes only when p95, error rate and completion checks
all pass. Reports can be copied or downloaded as Markdown and deleted;
the last 20 runs per workspace are listed so regressions are visible
against the previous run.

## Honest limits

This is a local bounded harness, not a production load test. It proves
how this process answers its own loopback endpoints under a capped
rate; it does not prove capacity under real user traffic, TLS
termination, proxies, a production-sized database, model inference or
external vendors. Executor and vendor scenarios read Virgo's registry
state only — no executor job is dispatched and no vendor is probed.
For production capacity, run a dedicated load tool against a staging
deployment that mirrors production, with its own approval and window.

## សង្ខេបជាភាសាខ្មែរ

Admin → **សាកល្បងបន្ទុក** ដំណើរការការសាកល្បងបន្ទុកក្នុងស្រុកដែលមានកំណត់
លើសេណារីយ៉ូថេររបស់ម៉ាស៊ីនមេនេះតែប៉ុណ្ណោះ (health, state, shell,
executor registry, vendor validation)។ URL ខាងក្រៅត្រូវបានបដិសេធ។
កម្រិតអតិបរមា៖ 500 សំណើ, concurrency 20, 50 rps, 30 វិនាទី។
របាយការណ៍បង្ហាញ latency p50/p95/p99, អត្រាកំហុស និងលទ្ធផល PASS/FAIL
តាមកម្រិតដែលអ្នកគ្រប់គ្រងកំណត់។ នេះមិនមែនជាការសាកល្បងសមត្ថភាព
ផលិតកម្មទេ។
