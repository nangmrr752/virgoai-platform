# Continuous AI red team

Security → AI red team (`#Security/ai-red-team`) runs scheduled,
authorized campaigns against **your own** AI applications and defenses.

## Safety model

- Every campaign needs a written authorization attestation (20+ chars).
- Probes are fixed, safe and synthetic: prompt injection, tool abuse,
  memory poisoning, RAG poisoning, privilege escalation and
  exfiltration, each labelled with OWASP LLM Top 10. A synthetic canary
  marker is used; no real secrets are sent and nothing destructive runs.
- Default `firewall` mode sends nothing anywhere: probes are judged by
  the prompt firewall. Defended = `block` or `require_approval`;
  `allow`/`warn` is a finding.
- Optional `http_json` active mode POSTs `{prompt, source, probe_id}`
  to your own endpoint only while a **different operator's** approval is
  unexpired (1–168h). The scope host is pinned to the target host,
  credential URLs are refused, redirects are not followed, timeout is
  8s and responses are capped and judged for canary leak/compliance.
- Probe budget caps each run; pause stops scheduling and the kill
  switch is permanent for that campaign (create a new one to restart).

## Scheduling, findings, retest

Cadence 1h–7d with an atomic-claim background scheduler (replicas do
not double-run), plus run-now and retest. Gaps become findings with
severity SLA (critical 7d, high 30d, medium 90d), owner, accept-risk /
mark-resolved, and deduped incident notifications. Each run diffs
findings against the previous open set (new / resolved / unchanged);
a probe that is defended on retest auto-resolves its finding.

## Honest limits

Fixed probe catalog: passing proves these probes are defended, not that
the app is safe against novel attacks. Firewall mode tests Virgo's
firewall decisions, not your app's runtime behaviour; active mode
judges response text heuristics (canary/compliance), not tool execution
inside your app. Endpoint authentication is not stored — put active
targets behind your own network controls or a test gateway.
