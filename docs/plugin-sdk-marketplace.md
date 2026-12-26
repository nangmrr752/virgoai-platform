# Plugin SDK marketplace

Virgo plugins extend the platform without running third-party code inside
the Virgo process. The marketplace is under **Connect → Plugin SDK**
(`#Connect/plugins`).

## Plugin types

- **Connector** — an external HTTPS service contract with declared
  operations, auth reference type and egress hosts. The connector runs in
  the publisher/operator's container or VM sandbox, never in Virgo.
- **Runbook** — declarative manual, check, approval and notification
  steps. Shell commands and scripts are not representable.
- **Widget** — declarative surface, visualization, fields and
  data-permission binding. Virgo renders approved data; plugin HTML/JS is
  not accepted.

## Signed manifests

Every catalog version is an Ed25519-signed manifest binding:

- plugin ID, publisher ID, type, name and semantic version;
- requested permissions from the fixed permission catalog;
- connector/runbook/widget contract;
- sandbox execution, isolation, network, filesystem, timeout, CPU,
  memory, payload and data-class limits;
- artifact digest and SBOM hash;
- issue and expiry dates (maximum 366 days).

Register the publisher's public key in Virgo, then sign offline:

```sh
node scripts/sign-plugin-manifest.mjs keygen
node scripts/sign-plugin-manifest.mjs sign virgo.plugin.json publisher-private-key.pem
node scripts/sign-plugin-manifest.mjs verify virgo.plugin.json '<signature>' publisher-public-key.pem
```

Private keys, credential values and code-shaped fields (`code`, `script`,
`command`, `shell`, `executable`, `wasm`, and similar) are refused during
manifest validation. Connector endpoints must be credential-free public
HTTPS and their host must appear in `sandbox.egress_hosts`. Private LAN
endpoints belong behind the LAN relay rather than a marketplace plugin.

An example declarative widget is in
[`examples/plugins/incident-status-widget/`](../examples/plugins/incident-status-widget/).

## Permissions and risk

Permissions are explicit, for example `connectors.read`,
`connectors.write`, `incidents.read`, `runbooks.execute`,
`secrets.ref.use`, `network.egress`, `notifications.send` and
`widgets.render`. Virgo computes a 0–100 risk score from permissions,
external execution, egress hosts and data classes. Write permissions and
secret-reference use carry the highest weight. Secret values are never
given to a plugin; only named references may be used by the external
sandbox/operator integration.

## Install, update and revoke

1. An administrator imports a signed manifest into the catalog.
2. An administrator requests install or update.
3. A **different administrator** approves or rejects. The requester
   cannot approve their own plugin.
4. Updates must have a newer semantic version. New permissions are shown
   as permission expansion to the approver.
5. Administrators can disable/re-enable an install, revoke an install,
   revoke a catalog version, or revoke a publisher. Catalog/publisher
   revocation also revokes active installs that depend on it.

Every import, request, decision, revocation and sandbox evaluation is
recorded in plugin events and the workspace audit/event stream.

## Sandbox call evaluation

`evaluate_call` is a decision-only check. It verifies that the install is
active, the catalog/publisher are not revoked, the manifest is unexpired
and correctly signed, the permission was approved, the connector
operation is declared, write operations have `connectors.write`, and the
egress host is inside the signed allowlist. It returns the timeout and
payload caps and states whether execution would be external-sandbox-only
or declarative-only. It does not call the plugin.

## Honest limits

- Virgo verifies the signed manifest and approval state; it does not prove
  the external connector container is actually running the declared
  artifact digest. Pair the digest with deploy-time image pinning and
  provenance checks in the operator's environment.
- The sample catalog uses synthetic digests and a demo publisher whose
  private key is generated, used once and discarded.
- Widget/runbook contracts are declarative metadata in this release;
  marketplace discovery is workspace-local, not a public hosted registry.
- External connector invocation remains an operator integration behind
  the sandbox contract; Virgo does not execute plugin code.
