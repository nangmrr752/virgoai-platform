# Cloud cost optimization (Operations → Cost)

Virgo analyses billing exports and estimates waste savings. It
**never modifies cloud resources**: no cloud credentials, no SDK, no
write calls. Recommendations are applied by humans with your normal
change process.

## Ingest

Paste or upload one month of billing, CSV or JSON (500 KB max,
5,000 lines):

- **AWS** Cost & Usage Report — `lineItem/ProductCode`,
  `lineItem/ResourceId`, `lineItem/UnblendedCost`,
  `product/instanceType`, `resourceTags/user:*`.
- **GCP** billing export — `service.description`, `sku.description`,
  `cost`, `currency`, `labels`.
- **Azure** cost export — `ConsumedService`, `ResourceId`,
  `CostInBillingCurrency`, `MeterSubCategory`, `Tags`.

Provider is auto-detected from headers (or chosen explicitly).
Set **Period (days)** if the export is not a full month; costs are
scaled to a monthly figure. Duplicate lines per resource are
aggregated.

Sharper detection with optional enrichment columns (join from your
CMDB / CloudWatch / Azure Monitor): `cpu_util_percent`,
`memory_util_percent`, `status` (`running`, `stopped`, `available`,
`unattached`…), `age_days`, `environment`, `owner`.

## Waste rules and savings

Deterministic rules, each with a confidence and a concrete action:

| Rule | Signal | Est. saving |
|---|---|---|
| Unattached | volume/disk/IP status unattached/available | 100% |
| Idle compute | avg CPU < 5% | 90% |
| Stopped but billing | stopped/deallocated with cost | 70% |
| Non-prod 24/7 | dev/test/staging compute | 65% (off-hours) |
| Old snapshot | snapshot/backup age > 90 days | 80% |
| Oversized | avg CPU < 20% | 40% (one size down) |
| Legacy storage | gp2 volumes | 20% (gp3) |
| No owner tag | > $50/mo, no owner | governance |

Savings are estimates from the export, not quotes — validate before
deleting anything (standby, compliance retention, seasonal load).

## Budgets and alerts

Add monthly budgets per provider and/or service substring with an
alert threshold (default 80%). Every import is checked: **ok**,
**warning** (≥ threshold) or **exceeded** (≥ 100%), shown with a
spend bar and recorded in the audit event on ingest.

## AI summary

**AI summary (cited)** asks the workspace model to summarise using
only the computed summary and findings, citing them as `[C1]`,
`[C2]`, … Invented citations are stripped; uncitable output falls
back to a deterministic template. Resource names are treated as
untrusted data.

Migration `0045_cloud_cost`.
