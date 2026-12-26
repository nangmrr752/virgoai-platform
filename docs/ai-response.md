# Autonomous AI response playbook

Security → AI response (`#Security/ai-response`) turns AI-attack signals
into a graduated, bounded response instead of an alert nobody acts on.

## Triggers

Playbooks subscribe to AI attacker detection actors, honeypot hits,
prompt-firewall block/approval evaluations, log-anomaly attack chains,
AI red-team findings, or a manual/simulated signal. **Scan signals**
pulls current open signals from those modules; only signals at or above
the playbook score threshold create runs.

## Graduated actions

`notify → rate_limit → challenge → block_ip → disable_agent_token →
revoke_sessions → waf_rule → isolate_device`, each with a risk level.

- Only **notify, rate_limit and challenge** may be preapproved for
  auto-run, and only when the playbook is not in dry-run. They are
  bounded by the playbook TTL, expire automatically, and can be rolled
  back from the run timeline.
- Sensitive actions require a **different operator** to approve before
  the approval expires. External writes (IP block, device isolation,
  session revocation, WAF rule) remain **approved_not_executed** — Virgo
  records the decision for your enforcement layer; it does not silently
  change firewalls or identity providers.
- The one sensitive action executed inside Virgo after approval is
  disabling a named Virgo agent identity (kill switch), because that
  state is Virgo's own.
- Dry-run is the default: simulate first, watch the planned ladder,
  then enable live low-risk auto actions deliberately.

## Audit and rollback

Every playbook save, run, approval, rejection and rollback is
audit-logged; runs keep source, actor, agent, score, severity, action
statuses and expiry as the incident timeline. Rollback marks executed /
approved / pending actions rolled back; expired approvals and auto
actions are swept automatically.

## Honest limits

Response quality depends on upstream signal quality — a false-positive
actor can be rate-limited/challenged if you preapprove it, so keep
thresholds high and dry-run first. Virgo does not execute external
enforcement; connect your WAF/IdP/EDR to approved decisions through
your own automation. Agent-token disable only matches an exact Virgo
agent identity name.
