# AI remediation runbooks

Every Security incident has a **Remediation runbooks** panel (incident →
Response, under the root-cause copilot). Virgo proposes a short plan of
safe actions from the root-cause leads; a human approves it; execution
is audited step by step and stops at the first failure.

## The safe-action catalog

Plans can only contain these actions — there is no arbitrary shell,
command, or URL execution anywhere in remediation:

| Action | Risk | What it does |
|---|---|---|
| `k8s_rollout_restart` | medium | Rolling restart of one deployment (`kubectl.kubernetes.io/restartedAt` annotation) |
| `k8s_scale` | medium | Bounded replica change: 1–50, at most 3x or +10 up, never below half |
| `gitlab_pipeline_retry` | low | Retry one failed pipeline via the connection's retry token |
| `cache_clear_webhook` | low | Signed `cache_clear` POST to a configured webhook |
| `manual_checklist` | low | Human steps recorded for the responder; Virgo runs nothing |
| `notify_escalate` | low | Journal note + re-notify incident channels |
| `verify_health` | low | Read-only check: incident status, SLO status, or deployment readiness |

Each step shows its target, risk, expected effect, rollback note, and
the root-cause evidence it cites (`[E1]`, `[E2]`, …).

## Proposal

- **AI plan** — the workspace model receives the incident, the latest
  root-cause hypotheses/evidence, the catalog, and the concrete
  targets Virgo can see (deployments on connected clusters, recent
  GitLab pipelines, cache webhooks). Steps naming targets that do not
  exist, actions outside the catalog, or evidence refs that do not
  exist are dropped. Hypotheses stay unconfirmed.
- **Template plan** — deterministic fallback from the same targets
  (restart the least-available deployment, retry the failed pipeline,
  clear cache, checklist, verify). Used when no model is reachable.
- **Manual / templates** — build a plan from the built-in templates
  (restart unhealthy deployment, scale up under load, retry + clear
  cache) or save your own workspace templates (admin).

Plans are versioned per incident and journaled on proposal.

## Approval gate

- An administrator approves or rejects in the incident panel or the
  **Approvals** center ("Remediation run").
- Approval **expires** (default 60 minutes, 5–240). An expired
  approval cannot execute; approve again.
- When the workspace requires independent review for Security, the
  approver must differ from the proposer.
- **Dry-run preview** is available before approval: Kubernetes steps
  use server-side dry-run PATCH (`?dryRun=All`), other steps report
  what they would do. Nothing mutates.
- Duo Push confirmation applies to real execution when enabled.

## Execution

Execution re-validates every step against the catalog and live state
(e.g. scale bounds against the current replica count), runs steps in
order, and **stops at the first failure** — later steps never run.
The per-step audit trail (before-state, result, error) is stored on
the plan and summarised in the incident journal. Plans can be
cancelled while proposed/approved.

## Kubernetes write access (separate token)

The Kubernetes connection's API token is **read-only** and is never
used to mutate. Remediation writes need the optional **Remediation
write token** on the connection (Admin → settings → Kubernetes),
minted from a separate ServiceAccount with only:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: virgo-remediation
  namespace: production        # one Role per allowed namespace
rules:
  - apiGroups: ["apps"]
    resources: ["deployments"]
    verbs: ["get", "patch"]
  - apiGroups: ["apps"]
    resources: ["deployments/scale"]
    verbs: ["get", "patch"]
```

Bind it only in the namespaces on the connection's allowlist — Virgo
also refuses namespaces outside that allowlist. Without a write token,
Kubernetes steps fail closed with an explanatory error; dry-run also
requires it (the API server authorises dry-run PATCHes).

GitLab retries reuse the connection's separate retry token. Cache
webhooks reuse the notification webhook settings (URL + optional
HMAC signing secret, `x-virgo-signature: sha256=…`).

## Honest limits

- One plan executes synchronously, step by step; there is no scheduler
  or automatic execution — a human always approves and executes.
- Verify steps check once, immediately; they do not wait for rollout
  completion. Re-run verify or watch Operations.
- AI plans are only as good as the root-cause leads and your model;
  the approval gate is the safety boundary, not the proposal.
- Rollback notes are guidance; Virgo does not auto-rollback.
