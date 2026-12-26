# Local model placeholder

The air-gap bundle declares its model in the signed manifest
(`model.name`, `model.format`, `model.sha256`). Until the real model
file is transferred, the manifest carries `placeholder: true` and the
readiness checker says so plainly.

To complete the bundle on the connected side:

1. Pull the model once (for example `ollama pull llama3.1:8b`) or
   download the GGUF/safetensors file.
2. Copy the model files into this directory (Ollama layout:
   `manifests/` + `blobs/`, mounted read-only by
   `compose.airgap.yaml`).
3. Record the model checksum in the manifest and re-run
   `scripts/airgap-bundle.mjs checksums` + `sign` so the signed
   manifest covers the model file. Never sign a placeholder and
   claim a model is inside.
