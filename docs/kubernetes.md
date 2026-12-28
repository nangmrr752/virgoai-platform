# Kubernetes: multi-cluster operations

Virgo reads Kubernetes clusters read-only. Add **one connection per cluster**
in Connect → Infrastructure → Kubernetes: a name (for example `prod-eu`),
the workspace, the API origin (`https://…:6443`), a **namespace allowlist**
(comma separated, for example `production, staging`), and a read-only token.
Tokens are encrypted at rest and never shown again. Operations → Health shows
an **All clusters** overview (pods, nodes, warning events per cluster) and a
switcher for per-cluster pods, deployments, nodes and warning events.
Pod logs are bounded, redacted, and limited to allowlisted namespaces.
The connection **Test** button runs API discovery (`/version`, `/apis`).

## Minimal read-only RBAC

Create a ServiceAccount per cluster and bind only the verbs Virgo uses.
Nodes are cluster-scoped; drop that rule if node visibility is not wanted
(the UI then shows "Nodes unavailable").

```yaml
apiVersion: v1
kind: ServiceAccount
metadata: { name: virgo-reader, namespace: production }
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata: { name: virgo-reader }
rules:
  - apiGroups: [""]
    resources: [pods, pods/log, events]
    verbs: [get, list]
  - apiGroups: [apps]
    resources: [deployments]
    verbs: [get, list]
  - apiGroups: [metrics.k8s.io]
    resources: [pods]
    verbs: [get, list]
  - apiGroups: [""]
    resources: [nodes]
    verbs: [get, list]
  - nonResourceURLs: [/version, /apis]
    verbs: [get]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata: { name: virgo-reader }
roleRef: { apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: virgo-reader }
subjects: [{ kind: ServiceAccount, name: virgo-reader, namespace: production }]
```

For namespace-scoped-only access, replace ClusterRole/Binding with
Role/RoleBinding in each allowlisted namespace and remove the nodes rule.
Mint a token with `kubectl create token virgo-reader -n production --duration=8760h`
and paste it into the connection. The API origin must be HTTPS; requests are
GET-only, redirect-free, time-bounded and size-capped.

## Honest limits

- Read-only: no scaling, restart or exec actions.
- Up to 20 namespaces per connection and 20 clusters in the overview;
  snapshots are bounded (200 items per resource type per namespace).
- Validated live against a real k3s v1.31.4 apiserver (two namespaces,
  deployments, discovery test, aggregate overview). That test cluster ran
  without an agent, so pods stayed pending and no nodes registered; validate
  against your cluster's RBAC with the Test button before relying on it.
