# Enterprise SSO & SCIM

Admin → Enterprise SSO (`#Admin/sso`) configures identity providers in
the database, next to the original environment-configured OIDC
(`OIDC_ISSUER`/`OIDC_CLIENT`/`OIDC_SECRET`, still supported).

## OIDC

- Save a provider with issuer + client ID. Virgo fetches
  `/.well-known/openid-configuration`, checks the issuer matches, the
  authorization-code grant and PKCE S256 are advertised, and stores the
  validated endpoints.
- Sign-in: `/api/sso/<slug>/start` redirects with state, nonce and a
  PKCE S256 challenge; `/api/sso/<slug>/callback` exchanges the code
  (with the client secret, if any), verifies the ID token against the
  IdP JWKS (RS256/ES256; issuer, audience, expiry, nonce and
  `email_verified` checked), then provisions the user.
- Register redirect URI `https://<your-origin>/api/sso/<slug>/callback`
  at the IdP. The login screen's organization sign-in link uses the
  first enabled provider when no environment OIDC is configured.
- Client secret: paste it once (sealed with AES-256-GCM under
  `SETTINGS_KEY`) or reference an environment variable by name, e.g.
  `env:SSO_CLIENT_SECRET_MAIN`. Secrets are never returned by the API.

## SAML 2.0

- Import IdP metadata XML (entity ID, SSO URL, signing certificate) or
  fill the fields directly. SP metadata is at
  `/api/sso/<slug>/metadata`; ACS is `/api/sso/<slug>/acs`
  (HTTP-POST). AuthnRequests are sent unsigned via HTTP-Redirect.
- The ACS refuses unsigned assertions and verifies the RSA-SHA256
  assertion signature and digest against the configured certificate,
  plus issuer, audience, recipient and the validity window. NameID
  must be an email address; `groups`-like attributes feed role mapping.
- Assertions are parsed as XML, never regex-extracted: exactly one
  Assertion and one direct-child Signature, the Reference URI must
  name that Assertion, unknown Signature children and duplicate
  claim elements are refused, and claims are read only from the
  signed subtree outside the Signature element. Signature-wrapping
  fixtures are covered by regression tests.
- Honest limit: signature canonicalization is an
  exclusive-canonicalization subset (attributes sorted,
  whitespace-only inter-tag text dropped), proven against a local
  fixture. An IdP whose exc-c14n output differs (for example
  namespace re-declaration on the assertion) will be rejected rather
  than accepted unverified; such IdPs need a full XML canonicalizer.
- Group mapping can grant workspace `admin`, never platform admin
  (see Security audit / migration `0122_security_batch1`).

## SCIM 2.0

- Create a SCIM token per provider in the UI; it is shown once and
  stored hashed. Base URL `/scim/v2` with `Users`, `Groups` and
  `ServiceProviderConfig`; bearer-token auth.
- Create/update users, PATCH `active:false`, or DELETE to deprovision:
  the account is disabled and its sessions revoked (people rows are
  kept for audit history). Group membership sync applies group-to-role
  mappings. Local password accounts are never SCIM-managed.

## Roles, JIT and break-glass

- Group → role mappings (admin/developer/analyst/builder/reviewer/
  member) apply at SSO sign-in and SCIM group sync; the strongest
  mapped role wins and a role change revokes existing sessions.
- JIT provisioning is per provider: off means an administrator must
  pre-create (or SCIM-provision) the account.
- Break-glass: designate an existing local password admin. With
  "Require SSO" on, password sign-in is refused for everyone except
  the break-glass admin, and SCIM cannot deprovision it. Keep its
  password (and MFA) in your password manager — it is the way back in
  when the IdP is down.
