# Vendor risk & SLA credits

Operations → **Vendors** tracks the providers your organization depends on,
whether they meet their contracted SLA, and what credit is due when they
don't. Virgo tracks and drafts only — it never contacts vendors or files
claims itself.

## Registry

Each vendor contract records: vendor name, service bought, category,
criticality (low/medium/high/critical), monthly fee and currency, SLA target
percent, renewal date, internal owner, vendor contact, data sensitivity
(none/internal/confidential/regulated), exit plan, and an optional backup
provider. Archive/restore is administrator-only; archived vendors are
excluded from totals.

## Outages, uptime and credit tiers

Log each outage with start/end, severity, summary and ticket reference.
For the selected month (period selector, default current month, UTC) Virgo
computes:

- **Downtime** — outage minutes overlapping the month (outages crossing a
  month boundary are split).
- **Allowed downtime** — `(1 − SLA target) × minutes in month`
  (99.9% ≈ 43 minutes in a 30-day month).
- **Monthly uptime** vs the SLA target; a shortfall is a breach.

Credit tiers by shortfall below target, as a share of the monthly fee:

| Uptime vs target | Credit |
|---|---|
| At or above target | 0% |
| Up to 0.5 points below | 10% |
| Up to 1.5 points below | 25% |
| More than 1.5 points below | 50% |

These are common industry tiers, not your contract: **check the actual
credit schedule, claim window and exclusions in your agreement** before
claiming. When a breach exists, Virgo generates a copy-ready claim draft
listing the outages, uptime math and credit amount.

## Risk score

Deterministic 0–100 with explained reasons: criticality (5–45), spend
concentration (share of total vendor fees, up to +20), renewal horizon
(passed/≤30d/≤90d/untracked), missing exit plan (+12), no backup provider
for high-criticality services (+8), no internal owner (+6), confidential or
regulated data (+8), and an SLA breach in the selected period (+10).
Levels: low <40, medium 40–69, high 70+.

## Limits

- Uptime is only as complete as the outage log — Virgo does not monitor
  vendor status pages.
- Credit tiers are a default model; contracts vary (caps, exclusions,
  maintenance windows, claim deadlines).
- One currency per vendor; summary totals assume fees are comparable and do
  no FX conversion.
- Migration `0050_vendor_risk`.
