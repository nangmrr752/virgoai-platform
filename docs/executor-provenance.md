# Signed executor provenance

Security → Provenance (`#Security/provenance`) is Virgo's supply-chain
trust gate for its isolated executors: pentest tool workers, the computer
agent executor, the SSH/WinRM executor and the LAN relay agent.

## Model

- **Trusted signer registry** — Ed25519 public keys with a fingerprint
  (`sha256:` of the SPKI DER), optional expiry and revocation. Private
  keys never enter Virgo; uploading a private-key PEM is refused.
- **Signed manifests** — each manifest binds an executor kind to a name,
  version, container **image digest** (`sha256:<64 hex>`), **SBOM hash**,
  declared **capabilities**, signer and a validity window (max 366 days).
  The Ed25519 signature covers a canonical JSON payload
  (`virgo-executor-manifest-v1`), so any field change invalidates it.
- **Dispatch verification** — pentest tool jobs, computer guarded-action
  dispatch, SSH/WinRM connector sync and LAN relay job claims verify the
  newest manifest for their kind before anything runs:
  - a present-but-revoked, expired, unknown-signer, signer-revoked/expired
    or badly signed manifest **always blocks** dispatch;
  - with no manifest registered, dispatch proceeds unless the per-kind
    **policy** switch "require signed manifest" is on.
- **Transparency log** — signer registration, manifest import, revocations,
  policy changes and every dispatch verification/block append to a
  hash-chained log (`entry_hash = sha256(prev_hash + canonical(entry))`).
  The UI recomputes the chain and shows intact/BROKEN.

## Signing offline

Generate a keypair and sign a manifest on your build machine:

```sh
node scripts/sign-executor-manifest.mjs keygen
# prints public_key_pem (register in Security → Provenance) and
# private_key_pem (store in your secret manager — never upload it)

node scripts/sign-executor-manifest.mjs sign manifest.json signer-private.pem
# prints {manifest, signature} ready to import
```

`manifest.json`:

```json
{
  "executor_kind": "pentest",
  "name": "virgo-pentest-executor",
  "version": "0.1.0",
  "image_digest": "sha256:<64 hex of the image you actually run>",
  "sbom_hash": "sha256:<64 hex of the SBOM document>",
  "capabilities": ["httpx-probe", "nuclei-curated", "nmap-service"],
  "signer_id": "release-signer",
  "issued_at": "2026-12-26T00:00:00Z",
  "expires_at": "2027-03-26T00:00:00Z"
}
```

Register the signer (admin), import the signed manifest (admin; signature
is verified at import), then turn on "Require" for that executor kind.
Revoking a signer or manifest blocks the next dispatch immediately.

The **Sample signed manifests** button creates a demo signer (private key
generated server-side, used once, discarded) and one signed manifest per
executor kind so the flow can be inspected. Sample digests are synthetic —
replace them with real signed manifests before requiring provenance.

## Honest limits

- Virgo verifies the manifest you registered; it cannot measure the
  running executor's actual image. Pair the digest with your deploy
  system pinning the same digest, or the signature proves intent, not the
  running bits.
- The transparency log is hash-chained inside Virgo's database — tamper
  evidence against edits that don't recompute the whole chain, not an
  external witness. Export/anchor the head hash externally for stronger
  guarantees.
- Capability checks are declared, not measured; dispatch paths verify the
  kind-level manifest (per-tool capability binding is future work).
- One active manifest per kind is used (newest wins); staged rollouts
  should import the new manifest only when the fleet has moved.
