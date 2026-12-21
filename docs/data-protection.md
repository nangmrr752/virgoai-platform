# Workspace data protection for model inputs

## Where / setup
**Admin → Governance → Policy and budgets**: select the workspace, choose a
sensitive-input policy, save. Default is **Off**; existing credential
screening and local-inference rules are preserved.

## Modes
- **Mask** — replaces detected email addresses, likely credentials and
  checksum-valid payment-card numbers in supported text fields before
  inference.
- **Block** — rejects matching requests. Existing credential blocking takes
  priority; a blocked request does not automatically reroute.
- Both modes reject audio uploads and sensitive values in unsupported
  structured fields. Text marked “Confidential”, “Restricted” or
  “Internal use only” requires a recognized private endpoint; Knowledge
  retrieval carries these markers into passages from other pages.
- Applies to direct and routed model requests, including embedding text.
  **Governance → Dashboard** counts masked/blocked attempts (retries can count
  more than once); audit events record the decision without the matched value.

## Limits
Stored originals, model responses and independent connector traffic are not
sanitized. Pattern matching can miss split/unusually formatted values and can
flag ordinary prose — use local-only inference when data must stay private.
