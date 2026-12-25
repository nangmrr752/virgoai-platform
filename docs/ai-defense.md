# AI attacker detection

Security → AI defense (`#Security/ai-defense`) defends against
**attacker AI agents**: automated actors that probe prompts, tools and
APIs at machine speed. It scans the same stored application / network /
security logs as [log anomaly](log-anomaly.md) plus Connector Hub
events, on demand or on a schedule.

## What it detects

Per actor (grouped by source IP, else session, device, user or
user-agent) the deterministic engine combines:

- **Speed and cadence** — peak events in 60 seconds, median
  inter-action gap (≤2s is not human-paced), and regular low-jitter
  machine cadence.
- **Systematic scanning** — many distinct paths, sequential numeric
  ID enumeration, many destination ports, and high auth/not-found
  error ratios while probing.
- **Prompt probing** — prompt injection / instruction hijack,
  system-prompt and secret extraction, guardrail boundary probing,
  reasoning / chain-of-thought probes, and iterative prompt
  refinement (many varied prompt probes from one actor).
- **Tool probing** — tool/function-call and MCP discovery,
  OpenAPI/Swagger and agent-manifest fetching, GraphQL introspection.
- **API enumeration** — admin/internal/debug/config/user/key/model/
  tool endpoints, `.env`, `.git`, actuator and similar targets.
- **Credential testing** — failure bursts across many users.
- **Bulk harvesting** — export-all / dump / download-all probes.
- **Agent fingerprints** — LangChain/AutoGen/CrewAI/LlamaIndex,
  browser-use, Playwright/Puppeteer/Selenium/headless and scripted
  HTTP client user-agents, plus user-agent rotation from one actor.

Each actor gets a stable fingerprint, a confidence score (0–100), a
classification — **likely AI agent** (≥75), **possible AI agent**
(≥55) or **suspicious automation** (≥35) — severity, evidence
snippets (secrets redacted), a timeline, entities (IPs, users,
devices, sessions, assets, user-agents, paths), **MITRE ATT&CK**
techniques and **OWASP Top 10 for LLM Applications** mapping
(LLM01 prompt injection, LLM02 sensitive information disclosure,
LLM06 excessive agency, LLM07 system prompt leakage, LLM10 unbounded
consumption), plus recommended next steps.

## Scheduling and incidents

- Schedules run every 5 minutes to 7 days over a 1–720 hour window.
  Due schedules are claimed atomically (`FOR UPDATE SKIP LOCKED`,
  next run advanced at claim), so replicas do not double-run.
  Run-now, enable/disable and run history are in the UI.
- Actors at or above the schedule confidence threshold open a
  deduped incident (`ai-defense:<fingerprint>`) and notify through
  the normal incident channels. Re-scans update the same actor and
  incident instead of duplicating.
- Actor status can be acknowledged, resolved or archived. Virgo
  **never auto-blocks**: authorized scanners, red teams and your own
  agents can look identical to attacker agents, so verify
  authorization first, then use the approval-only response actions in
  log anomaly / API shield.

## Feeding it

Ingest logs in Observe → Log anomaly (JSON, NDJSON, CSV, syslog, CEF,
LEEF) or connect application/network/security tools in Connect →
Connectors; include `source_ip`, `user`, `session_id`, `path` /
request line and `user_agent` fields where your logs have them — the
more identity and request detail, the stronger the fingerprint. The
**Sample AI attack** button seeds a synthetic agent attack (API/ID
enumeration, MCP/OpenAPI probing, prompt injection, credential
testing) so the page can be evaluated without real logs.

## Honest limits

- Behavioural triage, not proof: confidence means "acts like an
  automated/AI agent attacker", not identity, intent or compromise.
  Legitimate automation, uptime checkers, search crawlers and
  authorized scanners will score; allowlist them operationally by
  acknowledging/resolving their actor records.
- Detection quality depends on log fields. Without user-agent, path
  or prompt text in the logs, only speed/cadence/scan/credential
  signals remain.
- A patient attacker agent that mimics human pacing and phrasing can
  stay under the threshold; this complements, and does not replace,
  WAF/API-shield rate limits, prompt/tool firewalls and least-
  privilege agent identity (planned next in the AI-defense batch).
- Prompt text is matched deterministically and redacted for secrets;
  Virgo does not send log content to a model for this feature.
