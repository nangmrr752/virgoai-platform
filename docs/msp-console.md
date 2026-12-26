# Multi-tenant MSP console

Govern → MSP console (`#Govern/msp`) lets a managed service provider
operate many client workspaces from one operator workspace.

## Tenants

Link a client workspace as a tenant with a tier
(standard/premium/enterprise), an SLA target and response-time minutes,
and an owner email. Linking an existing workspace never unlocks its
data by itself; creating a brand-new client workspace from the console
is explicit (`create_workspace`).

## Delegated access (isolation)

Cross-tenant metrics and client reports are served only while a
delegated-access grant is:

- requested with a written reason and an expiry (1–365 days),
- approved by a **different administrator** than the requester, and
- unexpired and not revoked.

Scopes are `read` (metrics), `report` (metrics + client reports) and
`admin`. Revoking or expiring a grant locks the tenant immediately —
the console then shows only registry metadata, no metrics. Every query
is scoped to the operator workspace, and tenant lookups by id are
operator-scoped, so one operator (or tenant) cannot read another's
registry, grants or reports.

## Cross-tenant health

Unlocked tenants show open incidents (critical/high), open pentest
findings (critical/high), SLO totals with warning/critical counts and
the lowest error budget remaining, and connector active/error/stale
counts, rolled into a 0–100 health score with named deductions and a
healthy/watch/at-risk/critical band.

## Client SLA reports

Generate a 7/30/90-day Markdown service report per tenant (downloaded
in the browser, stored with its metrics). Response-SLA attainment is
computed from incidents acknowledged in the period within the tenant's
response-minutes target; with no acknowledged incidents it is reported
as no data, never invented.

## Honest limits

- Approval is by a second operator administrator; Virgo does not yet
  collect consent from an administrator inside the client workspace —
  keep the written reason and your client contract as the consent
  record.
- Health is a triage score from counts Virgo already holds; a client
  workspace with no connectors/SLOs/findings fed in will look quiet,
  not proven healthy.
- The sample button creates three synthetic client workspaces with
  demo grants and sample incidents/connectors/SLO so the console can be
  evaluated; delete/archive them before real use.
