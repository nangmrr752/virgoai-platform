# Secrets rotation tracker

**Operations → Secrets** is a metadata-only registry of the credentials
your organisation depends on — API keys, passwords, tokens, database
credentials, SSH/signing keys, webhook secrets — with age policy,
overdue incidents and a guided rotation checklist.

> **Virgo never receives or stores secret values.** Only metadata is
> kept: name, kind, system/provider, environment, owner, vault location
> (a reference such as `vault:prod/payments`), consumers, criticality,
> last-rotated date and policy. Inputs that look like secret material
> (private-key blocks, `sk-…`/`ghp_…`/`AKIA…` keys, JWTs, long hex/base64
> blobs, `Bearer …`) and value-shaped fields (`value`, `password`,
> `token`, …) are rejected before anything is stored.

## Age policy

Each secret has a maximum age (`policy_days`). Defaults by kind:
tokens 60d; API keys, passwords and database credentials 90d; webhook
secrets 180d; SSH, signing and certificate keys 365d. Status is computed
from the last-rotated date:

- **ok** — due date is beyond the warning window (default 14d)
- **due-soon** — due within the warning window
- **overdue** — past the policy date
- **critical** — overdue by more than 30 days or half the policy,
  whichever is larger
- **unknown** — no last-rotated date recorded; record it or rotate now

Registering an already-overdue secret raises a deduped incident
immediately. An administrator can run **Overdue sweep** at any time to
raise deduped incidents (`secret-overdue:<id>`) for everything overdue;
there is no background scheduler yet, so run the sweep on a cadence (or
watch the due-soon count).

## Rotation checklist

**Start rotation** opens the standard seven-step checklist: generate in
the issuing system, store in the vault, deploy to every consumer with a
dual-accept window, verify, revoke the old credential, confirm it is
rejected, and record an evidence reference (ticket/change id — never
the secret). Completion requires every step plus the evidence reference
and updates the last-rotated date.

For **critical production** secrets, completion instead goes to
**pending approval**: a different administrator must approve before the
date updates (the person who rotated cannot self-approve; rejection
needs a written reason and leaves the date unchanged). Every step is
audit-logged with per-secret history.

Metadata and policy can be edited at any time, but the last-rotated
date only moves through the checklist — or an administrator correction
with a written reason, which is audited with the old and new dates.
Archive/restore is administrator-only.

## Honest limits

- Virgo tracks and reminds; it cannot rotate anything itself, verify a
  credential was actually revoked, or discover secrets you have not
  registered. The checklist attestation is only as honest as the
  operator.
- Secret-material detection is heuristic: it blocks common key formats
  and long blobs, not every possible secret. The rule for operators is
  simple — never paste a value into any field.
- Overdue incidents are raised on registration and on the manual sweep,
  not by a background job yet.
