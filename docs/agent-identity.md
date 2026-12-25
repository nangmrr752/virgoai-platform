# Agent identity & least privilege

Security → Agent identity (`#Security/agent-identity`) gives every AI
agent its own identity instead of a shared admin token. It is the third
AI-agent defense layer: [AI attacker detection](ai-defense.md) finds
attacker agents, the [prompt & tool firewall](prompt-firewall.md)
inspects their instructions, and agent identity limits what **your**
agents may do even when they are manipulated.

## Registry

Each identity records owner, purpose, allowed tools (`name:mode` where
mode is `read`, `write` or `sensitive`; trailing-`*` prefixes allowed,
bare `*` scores critical risk), data scopes, a daily budget (cost units,
reset each day or by an admin), whether sensitive actions need approval,
an optional linked AI-defense anomaly actor (IP/user), and an expiry.
A deterministic risk score (0–100) flags missing owner/purpose, wildcard
tools, sensitive/critical tools, write tools, broad/production data
scope, large budgets, missing/long expiry and sensitive actions without
approval. Sample identities include a deliberately dangerous
`legacy-admin-bot` so the risk scoring is visible immediately.

## Tokens

Admins issue short-lived tokens (5 minutes–24 hours, default 60,
capped by identity expiry) shown **once** and stored only as SHA-256
hashes. Rotate revokes every previous token; individual tokens can be
revoked; pause blocks evaluation; the **kill switch** marks the identity
killed and revokes all tokens instantly. A killed identity cannot be
resurrected by re-registering the same name.

## Evaluate

Before each tool or data action the calling app posts to
`POST /api/agent-identity/evaluate` with `Authorization: Bearer
virgo_ag_…` and `{tool_name, mode, data_scope, cost, args}`. Decisions:

- **block** — unknown/killed/paused/archived/expired identity, tool not
  in the allowlist, requested mode above the grant, data scope outside
  the identity's scope, or daily budget exceeded. Blocked actions open
  deduped incidents with notifications.
- **require_approval** — sensitive/critical tool, write action by a
  high-risk agent, write to a sensitive scope, or undeclared data scope.
  Approval binds identity + tool + mode + scope + canonical args by
  hash, needs a different operator, expires in 60 minutes and is
  consumed once via `approval_id`.
- **allow** — budget is spent atomically (concurrent overspend blocks).

The in-UI tester evaluates without a token for operators. Every
registration, token issue/rotate/revoke, pause/kill, budget reset,
evaluation and approval decision is audit-logged.

## Honest limits

Virgo decides; the calling application must enforce the decision and
must actually present its token — an agent that bypasses the evaluate
call is only caught later by detection/logging. Risk scoring is a
heuristic over declared grants, not proof of safety; declared tools and
scopes are only as complete as the operator's registry. Budget units are
operator-defined cost, not measured spend. Different-operator approval
consumption is unit/API-proven; the single-admin preview cannot prove
the two-person path end to end.
