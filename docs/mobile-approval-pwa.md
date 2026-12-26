# Mobile approval PWA

Respond → **Mobile approvals** (`#Respond/mobile`) turns Virgo into an
installable phone app for the decisions that wait on a human:
incident triage, remediation plans, pentest intents, computer
exact-calls and retention purges, in one inbox.

## Install and offline shell

- `manifest.webmanifest` (standalone, portrait, shortcuts to the
  inbox/incidents/overview) plus `sw.js` make Virgo installable from
  the browser menu or the in-app **Install Virgo** button
  (`beforeinstallprompt` where the browser offers it).
- The service worker caches only the static shell (network-first for
  navigations, cached shell as the offline fallback). `/api/`
  responses are **never cached** — approvals are always live, and
  deciding offline is not possible by design.

## Approval inbox

The inbox aggregates the existing queues; it does not create a new
approval system. Deciding here reuses each source's own guards:

| Source | Who can decide | Extra guards kept |
| --- | --- | --- |
| Incident triage | administrator | independent review, Duo confirm when configured, incident status update, review history |
| Remediation plan | administrator | independent review, 60-minute approval expiry, review history + journal |
| Pentest intent | Security access | active kinds need engagement opt-in + attestation, 60-minute active expiry; reject = dismiss |
| Computer exact-call | different operator | expiry, stale-observation invalidation, task pause/kill/takeover blocks |
| Retention purge | different administrator | 7-day run expiry; execution still re-checks legal holds |

Approval still does not execute anything by itself: a pentest intent
is approved-not-run, a computer call is approved for the isolated
executor, a retention purge still needs its execute step. Items you
cannot decide stay visible with the reason (for example independent
review), so the inbox is also a waiting-on-whom view. The sample
button registers labelled synthetic incident-triage and retention
items.

## Web Push (VAPID)

- **Enable on this device** subscribes through the service worker's
  `PushManager`; subscriptions are stored per account with endpoint,
  `p256dh` and `auth` keys. Endpoints must be credential-free public
  https push services.
- Payloads are encrypted with RFC 8291 `aes128gcm` (ECDH + HKDF +
  AES-128-GCM, implemented on `node:crypto`, no new dependency) and
  signed with a VAPID ES256 JWT. Dead subscriptions (404/410) are
  pruned; every send is logged (`pwa_push_log`).
- VAPID keys: set `VAPID_PUBLIC_KEY` (base64url uncompressed point),
  `VAPID_PRIVATE_KEY` (JWK JSON) and `VAPID_SUBJECT`, or let Virgo
  generate a pair and seal the private key under `SETTINGS_KEY`.
  With neither, keys are ephemeral and the UI says so — existing
  subscriptions break on restart, so set one of the two for real use.
- A decision pushes "Approval decided" to the workspace's other
  subscribed devices. Push can be turned off per workspace in Policy.
- iOS requires the installed PWA (Add to Home Screen) for Web Push;
  the push service itself is the browser vendor's, so notification
  delivery is best-effort and the inbox remains the source of truth.

## Passkey step-up (WebAuthn)

- **Register passkey** runs a `webauthn.create` ceremony
  (attestation `none`, ES256/RS256, resident key + user verification
  preferred). The server verifies challenge, origin, RP-ID hash,
  user presence and the COSE public key; only the public key is
  stored. Private keys never leave the device.
- Once an account has a passkey, every mobile decision first needs a
  `webauthn.get` assertion (biometric/PIN on the device). The server
  verifies the signature and sign counter (clone detection) and
  issues a 5-minute step-up token; decisions without it are refused.
- Administrators can require step-up for everyone in Policy; accounts
  without a passkey then cannot decide until they register one.
- Passkeys need a secure context and an RP ID that is a registrable
  domain: serve Virgo over https on its real hostname (`ORIGIN` must
  match). `127.0.0.1` previews cannot register passkeys; `localhost`
  can in most browsers.

## Limits

- Proven with unit tests (push encrypt/decrypt roundtrip, VAPID JWT,
  synthetic-authenticator WebAuthn register/assert, tamper and clone
  refusal) and a local preview; no live push service or physical
  phone is claimed.
- Attestation is `none` only — authenticator model/enterprise
  attestation policies are not verified.
- The inbox covers the five queues above; Studio/agent approvals
  stay on the Approvals page.
- Migration `0101_mobile_approval_pwa`.
