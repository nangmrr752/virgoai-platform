# Incident Status Widget (example plugin)

This is a declarative Virgo widget plugin. It contains no code for Virgo
to execute: the signed manifest declares the overview surface, status
visualization, fields, read-only data permissions and sandbox limits.

Before publishing a real version:

1. Replace `publisher_id`, artifact digest and SBOM hash with your real
   publisher and build evidence.
2. Generate a publisher key offline:

   ```sh
   node scripts/sign-plugin-manifest.mjs keygen
   ```

3. Register only `public_key_pem` in **Connect → Plugin SDK**.
4. Sign the manifest offline:

   ```sh
   node scripts/sign-plugin-manifest.mjs sign \
     examples/plugins/incident-status-widget/virgo.plugin.json \
     publisher-private-key.pem
   ```

5. Import the manifest and signature in Virgo. A different administrator
   must approve installation.

Never upload the private key. Manifest fields named `code`, `script`,
`command`, `shell`, `executable` or credential values are refused.
