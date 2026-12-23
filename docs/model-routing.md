# Model pools, workload policies and route simulation

Workspace completions can be routed through approved provider pools instead
of only the deployment default, with per-workload overrides.

## Where
- **Admin → Providers** — add an OpenAI-compatible / OpenAI / Ollama / vLLM
  server per workspace, set exact model IDs, **Test** its `GET /models`, then
  enable **Route completion requests**. Existing entries stay inactive until
  opted in.
- **Admin → Models** — choose matching model IDs; global/workspace allowlists
  and local-only rules still apply.
- **Admin → Routing** — workload policies and the route simulator.

## Behaviour
- Only `POST /chat/completions` uses the gateway; setup discovery, voice and
  embeddings keep existing endpoints. Models without a matching route use the
  deployment default. Native Azure/Anthropic settings remain storage only.
- Per workspace+model, each API process rotates the starting server among
  enabled matches; private addresses take precedence and even a disabled
  private route prevents external fallback. Disabling every server in a pool
  blocks requests; unchecking routing restores default routing.
- Failover tries up to three distinct servers on transport errors, 30-second
  header timeouts, HTTP 429 or 5xx, within the caller's deadline. Accepted
  responses are not replayed and redirects are not followed; an upstream may
  still charge for failed work. Audit records omit credentials and prompts.
- Workload rules (General Chat, Coder, Security, Studio incl. scheduled runs)
  override the requested model; a Security override requires a private
  address. Route edits are revision-checked and audited.
- **Chat → Sources and tools → Complex reasoning** appears when a reasoning
  model is assigned; document context takes precedence and users opt in
  explicitly (no classifier sees prompts). **Private documents** requires a
  private endpoint, disables Chat tools/voice, and once a private turn is
  recorded the thread stays protected — start a new conversation to return to
  standard routing.
- The simulator previews the eligible pool for the default/draft model under
  current allowlists/restrictions; it sends no prompt and does not advance
  rotation.

## Limits
Private/external classification follows the configured URL rules in
Governance — use network egress controls and only activate destinations
approved to receive the workspace's messages, excerpts and tool results.
Live availability, budget, credential screening and the user's actual model
choice can still change a real request. Plain pasted text has no automatic
sensitivity label; document indexing, agent models and non-Chat file handling
keep their existing configuration. Reload open Chat sessions after admin
changes (the server checks live rules per request).

## Gateway recovery and local Ollama (v0.6.0-alpha)

Failing model routes pause automatically and recover with visible attempt history. Local Ollama models can be managed and benchmarked from Virgo, provider model inventories can be discovered, and backup routes can be reserved for failover. Failover is proven against local stubs; live provider tenants remain operator-validated (see `docs/live-validation.md`).
