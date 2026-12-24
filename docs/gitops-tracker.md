# GitOps deploy tracker

Operations → Deliver → **GitOps** tracks Argo CD and Flux deployments
from exports you paste or upload. Virgo holds no cluster credentials,
never syncs, prunes, suspends or rolls anything back — it scores what
you give it and drafts the commands for a human to review and run.

## Ingest

Name the fleet/cluster (snapshots diff against the previous snapshot
with the same name), set owner/environment, then paste or upload one of:

- **Argo CD**: `kubectl get applications -n argocd -o json`
  (ApplicationList or a single Application). Sync/health status,
  desired vs live revision, history (previous revision), resources
  out of sync / degraded, error conditions, auto-sync/prune/self-heal.
- **Flux**: `kubectl get kustomizations,helmreleases -A -o json`.
  Ready condition, last applied vs attempted revision, suspended
  state, prune, chart version/history.
- **Generic JSON**: `{applications:[{name,namespace,cluster,controller,
  sync,health,repo,live_revision,previous_revision,auto_sync}]}`.
- **CSV**: header row with at least `name`, plus optional
  `namespace,cluster,controller,sync,health,repo,revision,previous`.

Limits: 300 KB pasted, up to 1,000 applications. Credential-looking
URL userinfo in repo URLs is redacted before storage.

## Scoring

Each application gets a 0–100 risk score with `[G1]` refs and named
reasons: degraded health (+55), missing resources (+50), failed sync
(+45), out-of-sync/drift (+30), progressing (+18), live ≠ desired
revision (+15), suspended (+12), unknown health/sync (+10/+8),
out-of-sync and degraded resources, error conditions, and drift with
auto-sync off (will not self-heal). The fleet risk is the worst
application, gated proceed <40 / caution 40–69 / block 70+.

An application is **drifted** when it is out of sync, has out-of-sync
resources, or its live revision differs from the desired revision.

## Snapshots, diff, incidents

Every ingest is kept. The diff vs the previous snapshot of the same
fleet lists added/removed applications, revision changes
(`old → new`), newly drifted, newly degraded and recovered
applications, and the risk delta. Degraded, missing or sync-failed
applications open a deduped incident (`gitops:<fleet>`); a later clean
snapshot auto-resolves it while it is still open and unassigned.
Administrators can archive/restore snapshots.

## Rollback guidance

Each application card has **Rollback guidance**: controller-specific
steps a human can review — `argocd app history` / `argocd app rollback`
(with the previous revision from history when known), Flux
suspend → revert in Git → resume (plus `helm history` for
HelmReleases), and the standing advice that reverting in Git keeps
Git as the source of truth, especially when auto-sync is on (a manual
rollback would be overwritten). Virgo never runs these commands.

## Honest limits

- Snapshot-based: Virgo sees only what you paste, when you paste it.
  There is no live Argo CD/Flux connection, polling or webhook yet.
- Flux resource-level drift is not in the export, so Flux drift is
  judged from Ready conditions and applied-vs-attempted revisions.
- Scores are a triage heuristic, not proof an application is broken —
  a progressing rollout scores points until it settles.
- Rollback steps are guidance; verify revision, namespace and
  auto-sync state in your own tooling before running anything.

Migration `0073_gitops_tracker`.
