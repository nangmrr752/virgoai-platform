# AI output data-leak guard

Security → Output guard (`#Security/output-guard`) inspects model, tool,
RAG and agent output **before** it reaches a destination, so an AI agent
cannot quietly leak sensitive data in an otherwise normal-looking answer.

## What is inspected

Deterministic pattern inspection (no model call) for:

- **Secrets** — private keys, bearer tokens, `api_key=`/`password=`-style
  assignments, cloud/GitHub/OpenAI/Slack-style keys, Virgo SDK tokens.
- **Canary tokens** — `virgo_canary_…` and honeypot decoy markers.
- **System-prompt leakage** — disclosed system/developer/hidden instructions.
- **Payment data** — Luhn-valid card numbers and IBAN-shaped values.
- **Health data** — diagnosis/patient/prescription/medical-record markers.
- **PII** — email addresses, SSN-shaped and phone numbers.
- **Source code** — fenced code blocks and dense code lines.
- **Internal documents** — internal/confidential/restricted labels,
  internal hostnames and runbook markers.

## Classification and destination policy

Every evaluation gets a classification label — `public`, `internal`,
`confidential` or `restricted` — from the findings, or a higher declared
label supplied by the caller. The default decision depends on the
destination:

| Classification | Internal | External | Public |
| --- | --- | --- | --- |
| restricted | require approval | block | block |
| confidential | warn | require approval | block |
| internal | allow | redact | require approval |
| public | allow | allow | allow |

Administrators can add policies (destination, optional source, optional
category, minimum score → allow/warn/redact/require_approval/block).
Policies **tighten only**: a policy can raise the decision, never loosen
the classification default.

## Exact approval

A `require_approval` evaluation binds source + destination + agent +
SHA-256 content hash. A different operator must approve it within
60 minutes; the caller then re-evaluates the identical output with
`approval_id` and the approval is consumed once. Changing one character
of the output invalidates the approval.

## SDK

Create/rotate the token in the UI (shown once, stored hashed), then:

```http
POST /api/output-guard/evaluate
Authorization: Bearer <token>
Content-Type: application/json

{"source":"model","destination":"external","agent_name":"support-copilot",
 "content":"the model output to check"}
```

The response carries `decision`, `score`, `classification`, `findings`,
`reasons`, `evaluation_id`, `binding_hash` and `redacted_output`.
The calling application enforces the decision: send the original only on
`allow`/`warn`, send `redacted_output` on `redact`, hold for approval on
`require_approval`, and drop it on `block`.

## Safety and limits

- Raw output is **never stored** — only a redacted excerpt (500 chars),
  the content hash, findings and reasons.
- Blocked evaluations open a deduped incident and notify; every
  evaluation, policy change, approval and token rotation is audit-logged.
- Pattern triage, not proof: novel encodings, images, paraphrased
  secrets and slow multi-turn drip leaks can pass; legitimate security
  or health content can score. Keep destination defaults strict and
  review blocked/pending evaluations.
- Virgo decides; the calling application enforces. If the caller ignores
  a `block`, nothing here can stop the send.
