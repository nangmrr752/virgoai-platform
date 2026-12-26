# MCP tool security gateway

Security → MCP gateway (`#Security/mcp-gateway`) is a registry and policy
decision point for Model Context Protocol servers and tools. It complements
the existing MCP client configuration: before an agent calls a tool, the
calling application asks Virgo for a decision. **Virgo never executes the
MCP tool.**

## Registry

- Servers: owner, credential-free endpoint, transport, trust level
  (`trusted` / `internal` / `untrusted`), per-minute rate limit and daily
  cost budget. Credential URLs are refused.
- Tools: mode (`read` / `write` / `sensitive`), JSON input schema, output
  policy, allowed agent identities and data scopes. Schema risk scoring
  flags command/code-like, external-URL and credential-like properties,
  open additional properties, and sensitive modes.

## Evaluation

Each proposed call is checked against:

1. Server/tool status and trust level.
2. Agent identity allowlist, mode, data scope, expiry, kill state and
   daily budget (Agent identity).
3. Tool-level allowed agents and data scopes.
4. Input schema required fields, primitive types and unexpected fields.
5. Prompt/tool firewall inspection of content and arguments.
6. Per-server rate limit and daily budget.
7. Output policy when tool output is supplied: recursive redaction, or
   block secret-like output under `block_secrets`.

Decisions are `allow`, `warn`, `require_approval` or `block`. Sensitive or
high-risk tools, untrusted write/sensitive servers, and tools without an
agent allowlist require approval. Approvals bind the exact agent, tool,
scope, cost and canonical arguments by hash, expire after 60 minutes, must
be decided by a different operator, and are consumed once when the exact
call is re-evaluated with `approval_id`. Any argument change invalidates it.
Blocked calls open deduped security incidents and notify responders.
Allowed calls charge server and identity budgets. Every decision is
audit-logged with `executed: false`.

## SDK API

Create or rotate the workspace token in the UI (shown once, stored hashed),
then:

```http
POST /api/mcp-gateway/evaluate
Authorization: Bearer virgo_mcp_...
Content-Type: application/json

{
  "server": "docs",
  "tool": "search_docs",
  "agent_name": "support-copilot",
  "data_scope": "kb/public",
  "args": {"query": "refund policy"},
  "output": {"answer": "..."}
}
```

The response contains the decision, score, reasons, evaluation id, binding
hash, redacted output and `executed: false`. The calling application must
enforce the decision and perform any approved tool call itself.

## Honest limits

- Decision point only: no MCP transport, discovery or tool execution is
  performed by this gateway, and a caller that ignores the decision is not
  stopped.
- Schema validation covers required fields, primitive types and unexpected
  fields, not full JSON Schema.
- Output redaction is pattern/key based; novel secret formats can pass.
  Keep `block_secrets` for sensitive tools and least-privilege identities.
- Rate and budget counters are database counts; extreme concurrency can
  overshoot slightly before evaluations land.
