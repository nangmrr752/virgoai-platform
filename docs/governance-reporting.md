# Governance reporting (usage, cost and outcomes)

## Where
**Admin → Governance → Dashboard** (administrators): pick a workspace and
7, 30 or 90 UTC calendar days including today.

## What it shows
Recorded model usage and costs (current USD prices applied to recorded
tokens, including estimates; missing prices are excluded), endpoint type for
new records (earlier requests are unknown; external addresses do not prove
cloud hosting), Studio run success rate (completed ÷ completed+failed, using
the current owner's workspace), agent permissions from active configuration,
approval/recovery counts by current status for requests created in the
period, median incident resolution time, and policy-block counts including
suspected credential matches and data-protection masking/blocks (see
`docs/data-protection.md`).

## Exports and limits
The executive text summary omits individual accounts and agent names. The
detailed JSON includes emails and configured agent permissions — restrict its
distribution. Neither export includes prompts, model responses, approval
arguments or operator notes. Costs are estimates at today's prices, not
invoices.

## Governance controls (v0.6.0-alpha)

Role-based model approvals decide which roles may use which models, agent permission reviews surface the tools each agent may call for periodic re-approval, and governance spending alerts warn when AI spend approaches its budget. Migration `0056_governance_controls`.
