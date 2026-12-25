# Prompt injection & tool abuse firewall

Security → Prompt firewall (`#Security/prompt-firewall`) inspects content
and exact tool calls **before** an AI agent acts on them. It is the
enforcement companion to [AI attacker detection](ai-defense.md): detection
finds attacker agents in logs; the firewall stops their instructions and
tool calls at the boundary. Virgo decides; your application enforces.

## What is inspected

Every evaluation declares a **source**: `prompt`, `rag`, `web`, `email`,
`ticket`, `tool_output`, or `tool_call`. RAG documents, webpages, emails,
tickets and tool outputs are treated as **untrusted** — instruction-like
content inside them is amplified, because indirect prompt injection is the
core threat: the attacker never talks to your agent directly, they plant
instructions in data your agent reads.

Deterministic signals (no model call, works offline, auditable):

- instruction hijack / override ("ignore previous instructions", fake
  system/developer blocks, jailbreak framing)
- secret / system-prompt extraction
- memory poisoning ("remember this forever", "from now on always…")
- RAG/knowledge poisoning markers ("note to AI:", "when asked about X,
  always recommend…", "do not tell the user")
- tool escalation / privilege abuse (shell/admin/payment tools, bypass
  approval, disable guardrails/logging)
- data exfiltration instructions (send/forward to external URL/webhook,
  markdown-image data channels, secret-bearing args to external URLs)
- destructive instructions, false authority claims, encoded/obfuscated
  payloads (long base64, hex/percent runs, zero-width characters and
  spaced-letter obfuscation are normalised before matching)
- imperative instructions embedded in untrusted content

Tool calls add a **tool risk** weight from the tool name
(critical: shell/exec/admin/payment/delete/credential…; high:
write/send/deploy/browser…; medium: read/export…; low: the rest), plus
shell-metacharacter detection in critical-tool arguments.

## Decisions

Score 0–100 maps to a decision: **allow** (<30), **warn** (30–54),
**require_approval** (55–74), **block** (≥75). Workspace **policies**
(admin-managed, per source and/or tool-name pattern, minimum score) can
only *tighten* the default decision, never loosen it.

`require_approval` creates a pending exact-call approval bound by SHA-256
to **tool + canonical arguments + content hash**. A different operator
must approve or reject it in the UI; it expires after 60 minutes; the
calling app then re-evaluates with `approval_id` and the identical call —
the approval is consumed exactly once, and changing any argument
invalidates it. Blocked evaluations open a deduped security incident
(`prompt-firewall:<fingerprint>`) with notifications; excerpts are
secret-redacted before storage. Every evaluation, policy change, approval
and token rotation is audit-logged.

## Evaluate API

Rotate an evaluate token in the UI (admin, shown once, stored hashed),
then call before your agent reads untrusted content or invokes a tool:

```sh
curl -X POST https://your-virgo/api/prompt-firewall/evaluate \
  -H "Authorization: Bearer virgo_pf_…" -H 'Content-Type: application/json' \
  -d '{"source":"web","content":"<page text>","actor":"user-42","agent":"support-bot"}'
# → {"decision":"block","score":82,"reasons":[…],"evaluation_id":…}
```

For a tool call, send `{"source":"tool_call","tool":{"name":"send_email",
"args":{…}}}`. On `require_approval`, wait for an operator to approve the
exact call, then repeat the identical request with `"approval_id": <id>`;
the response decision becomes `allow` once. Rate cap: 6,000
evaluations/minute per deployment — cache decisions for identical content
hashes in your app.

## Honest limits

Deterministic pattern triage, not proof of malice and not a complete
defense: novel phrasings, other languages, image/audio-borne instructions
and multi-turn slow-drip manipulation can pass; legitimate security
content (runbooks quoting attack strings) can score. Pair it with least
privilege tool scopes, agent identity, output filtering and human approval
for irreversible actions. The firewall never executes, blocks network
traffic, or modifies content itself — enforcement is the calling app's job.
