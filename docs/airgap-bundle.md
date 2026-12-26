# Offline air-gap bundle

Admin → Air-gap bundle (`#Admin/airgap`) registers and verifies the
signed bundle a disconnected site runs Virgo from. The bundle is a
manifest, not a download: Virgo fetches nothing for it, and it carries
no secrets.

## What a bundle declares

- **Images pinned by digest** — platform, database, model server and
  any executors, each `name@sha256:<64 hex>` with a role and size.
  Tags alone are refused: a tag cannot be verified offline.
- **File checksums** — every transferred file (compose/Helm values,
  docs, model files) with its SHA-256 and size.
- **Offline runtime values** — `deploy/airgap/compose.airgap.yaml`
  (`pull_policy: never`, local `MODEL_URL`) and
  `deploy/airgap/values.airgap.yaml` (`imagePullPolicy: Never`,
  offsite backup disabled).
- **Local model** — name and format, either checksummed or an honest
  `placeholder: true` until the model file is transferred (see
  `deploy/airgap/models/README.md`).
- **Migration** — the newest database migration the bundle applies,
  so the site can plan the upgrade window.

The whole manifest is Ed25519-signed offline. Virgo stores only the
public key and fingerprint; private-key uploads and secret-shaped
fields or values are refused on import.

## Build a bundle (connected side)

```sh
node scripts/airgap-bundle.mjs keygen ./keys        # once; keep private key offline
# edit deploy/airgap/manifest.example.json with real image digests
node scripts/airgap-bundle.mjs checksums ./bundle ./bundle/manifest.json
node scripts/airgap-bundle.mjs sign ./bundle/manifest.json \
  ./keys/airgap-signing-key.pem "release" > ./bundle/bundle.json
docker save <images…> -o ./bundle/images.tar
```

## Install / update (disconnected side)

```sh
node scripts/airgap-bundle.mjs verify ./bundle/bundle.json ./bundle
docker load -i ./bundle/images.tar
docker compose -f platform/compose.yaml \
  -f deploy/airgap/compose.airgap.yaml --profile ollama up -d
```

Then import `bundle.json` in Admin → Air-gap bundle. Import verifies
the signature (a tampered manifest is refused), shows the update plan
against the current bundle (changed/added/removed image digests), and
the readiness checklist scores the bundle: images pinned, signature
valid, checksums present, never-pull runtime, local model, no
external endpoints configured, migration declared. Export downloads
the stored bundle JSON for the next site; Re-verify re-checks the
signature and digest of a stored bundle.

## Honest limits

- Virgo verifies the manifest signature and declared checksums; it
  does not inspect the running containers. Pair the digests with
  `docker load` / node image inventory on the site.
- The sample bundle uses synthetic digests and a demo signer whose
  private key is generated, used once and discarded.
- Model weights, image tarballs and backup media are carried by the
  operator; nothing here transfers them.
