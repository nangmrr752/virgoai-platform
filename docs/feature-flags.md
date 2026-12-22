# Feature flags & kill switches

Operations → **Flags** controls feature rollout per workspace:
production / staging / development enablement, deterministic percentage
rollout, user and group targeting, and an emergency kill switch.

## Evaluation order

1. Archived flag → off.
2. **Kill switch pulled → off everywhere**, overriding allow-lists.
3. Deny-listed subject → off.
4. Environment disabled → off (targeting never bypasses a disabled
   environment or a pending production approval).
5. Allow-listed user or group member → on.
6. Rollout: a stable hash bucket of `flag-key:subject` (0–9999) is
   compared with the rollout percent. The same subject always lands in
   the same bucket, and raising the percent only ever adds subjects —
   nobody who had the feature loses it by raising rollout.

Use a stable subject id (user id, account id, device id). Anonymous
subjects share one bucket, so pass a real id for gradual rollouts.

## Approvals and the kill switch

- Increasing production exposure — enabling production, raising its
  rollout, adding allow targets, or un-killing — creates a pending
  change that a **different administrator** must approve. The requester
  cannot approve their own change. Rejection needs a written reason.
- Safe-direction changes apply instantly: disabling an environment,
  lowering rollout, adding deny targets.
- **Kill switch**: any administrator can kill a flag instantly with no
  approval queue — that is the point during an incident. Un-killing
  goes through approval.
- Every create/update/approve/reject/kill/archive is audit-logged and
  kept in the flag's history. Flags untouched past their stale window
  (default 90 days) are badged for cleanup.

## SDK evaluate API

Generate a token in Operations → Flags (administrator, shown once,
stored only as a SHA-256 hash; rotating invalidates the old token).
Evaluate server-side from your app:

```js
const res = await fetch("https://your-virgo.example.com/api/flags/evaluate", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: "Bearer " + process.env.VIRGO_FLAG_TOKEN,
  },
  body: JSON.stringify({
    environment: "production",
    subject: user.id,
    groups: user.groups,
    keys: ["new-checkout"], // omit to evaluate every active flag
  }),
});
const { flags } = await res.json();
if (flags["new-checkout"]?.value) { /* new path */ }
```

Each result carries `value`, `reason` (`rollout-25%`, `allow-list`,
`group:beta`, `kill-switch`, …) and the rollout `bucket`. Responses
are cacheable for 15 seconds (`Cache-Control: private, max-age=15`);
cache in your app and fail closed (treat fetch errors as off) for
kill-switch flags. The endpoint is rate-capped per deployment.

## Limits

- Boolean flags only (no multivariate/string/JSON variants yet).
- One SDK token per workspace; environment is chosen per request, so
  treat the token as production-grade secret material.
- No streaming updates — poll with the 15s cache, or evaluate per
  request for kill switches.
