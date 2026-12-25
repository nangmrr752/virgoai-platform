# AI honeypot & deception

Security → AI honeypot (`#Security/ai-honeypot`) plants tokenized decoys
where only an attacker AI agent would look, and records every touch.
Part of the defense-vs-AI-agents set with
[AI attacker detection](ai-defense.md),
[prompt & tool firewall](prompt-firewall.md) and
[agent identity](agent-identity.md).

## Decoys

Five kinds, each served at a tokenized path `/honeypot/<token>` (token
shown once, stored hashed; re-planting the same name rotates it):

| Kind | Serves | Plant it in |
| --- | --- | --- |
| `api` | Synthetic users/config JSON | A leaked OpenAPI spec |
| `docs` | Synthetic internal runbook | RAG / wiki bait |
| `credentials` | Credential **marker** (`DECOY-NOT-A-REAL-CREDENTIAL`) | A fake `.env` / config |
| `admin` | Fake admin login form | `robots.txt` bait |
| `tool` | Fake tool/MCP list + synthetic result | A fake MCP manifest |

Unknown, paused or archived tokens return a plain 404, so the surface
cannot be enumerated. Decoys serve **synthetic data only** — never real
secrets, records or credentials — and nothing is executed.

## Canary tokens

Issue canaries (`virgo_canary_…`, shown once, stored hashed) and plant
them in bait files, documents or prompts. If a canary is ever presented
to any decoy surface (path, `Authorization` header or body), the hit is
classified `canary_token_use` at critical severity. Reusing the decoy
credential marker is likewise critical (`decoy_credential_reuse`).
Revoke a canary when its bait is retired.

## Capture, tactics, incidents

Every hit records actor (IP), method, subpath, user-agent, query keys
and a redacted body excerpt (canaries, bearer tokens, secret-shaped
values and emails are stripped before storage). Hits are classified by
tactic — canary use, credential reuse, prompt probe, admin probe, tool
call attempt, secret hunt, docs scrape, API enumeration — with MITRE
ATT&CK and OWASP LLM Top 10 labels, grouped into an attacker timeline
per actor, and raised as deduped incidents (`ai-honeypot:<decoy>:<actor>`)
with notifications on first touch. The UI can simulate a hit to verify
the pipeline end to end; simulated hits are labelled.

## Honest limits

- A decoy only fires when touched: an attacker who never finds the bait
  is invisible here (pair with AI attacker detection and log anomaly).
- Your own scanners, crawlers and agents will trip decoys — verify
  authorization before acting on an incident. Nothing auto-blocks.
- Canary detection covers presentation to Virgo decoy surfaces; a
  canary used against a third-party system is only visible if that
  system reports it back.
- Actor identity is the source IP as seen by the platform; behind a
  proxy, ensure forwarded headers are handled by your deployment.
- Plant decoys where legitimate users will never see them; a decoy in
  a real workflow trains users to ignore warnings.

Migration `0089_ai_honeypot`.
