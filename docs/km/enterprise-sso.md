# SSO សហគ្រាស និង SCIM

Admin → Enterprise SSO (`#Admin/sso`) កំណត់រចនាសម្ព័ន្ធអ្នកផ្តល់អត្តសញ្ញាណ
ក្នុងមូលដ្ឋានទិន្នន័យ នៅជាប់ OIDC ដែលកំណត់រចនាសម្ព័ន្ធដោយបរិស្ថានដើម
(`OIDC_ISSUER`/`OIDC_CLIENT`/`OIDC_SECRET`, នៅតែគាំទ្រ)។

## OIDC

- រក្សាទុកអ្នកផ្តល់ជាមួយ issuer + client ID។ Virgo ទាញយក
  `/.well-known/openid-configuration`, ត្រួតពិនិត្យថា issuer ត្រូវគ្នា,
  authorization-code grant និង PKCE S256 ត្រូវបានប្រកាស ហើយរក្សាទុក
  endpoint ដែលបានផ្ទៀងផ្ទាត់។
- ការចូល: `/api/sso/<slug>/start` បញ្ជូនបន្តជាមួយ state, nonce និង
  PKCE S256 challenge; `/api/sso/<slug>/callback` ប្តូរ code
  (ជាមួយ client secret ប្រសិនបើមាន), ផ្ទៀងផ្ទាត់ ID token ទល់នឹង
  IdP JWKS (RS256/ES256; issuer, audience, expiry, nonce និង
  `email_verified` ត្រូវបានត្រួតពិនិត្យ) បន្ទាប់មកផ្តល់អ្នកប្រើ។
- ចុះឈ្មោះ redirect URI `https://<your-origin>/api/sso/<slug>/callback`
  នៅ IdP។ តំណចូលអង្គការនៃអេក្រង់ចូលប្រើអ្នកផ្តល់ដែលបានបើកដំបូង
  នៅពេលគ្មាន OIDC បរិស្ថានដែលបានកំណត់រចនាសម្ព័ន្ធ។
- Client secret: បិទភ្ជាប់វាម្តង (បិទជិត AES-256-GCM ក្រោម
  `SETTINGS_KEY`) ឬយោងអថេរបរិស្ថានតាមឈ្មោះ ឧ.
  `env:SSO_CLIENT_SECRET_MAIN`។ Secret មិនដែលត្រូវបានត្រឡប់ដោយ API ទេ។

## SAML 2.0

- នាំចូល IdP metadata XML (entity ID, SSO URL, វិញ្ញាបនបត្រចុះហត្ថលេខា) ឬ
  បំពេញវាលដោយផ្ទាល់។ SP metadata ស្ថិតនៅ
  `/api/sso/<slug>/metadata`; ACS គឺ `/api/sso/<slug>/acs`
  (HTTP-POST)។ AuthnRequests ត្រូវបានបញ្ជូនដោយមិនចុះហត្ថលេខាតាម HTTP-Redirect។
- ACS បដិសេធ assertion ដែលមិនចុះហត្ថលេខា ហើយផ្ទៀងផ្ទាត់ហត្ថលេខា assertion
  RSA-SHA256 និង digest ទល់នឹងវិញ្ញាបនបត្រដែលបានកំណត់រចនាសម្ព័ន្ធ
  បូក issuer, audience, recipient និងបង្អួចសុពលភាព។ NameID
  ត្រូវតែជាអាសយដ្ឋានអ៊ីមែល; គុណលក្ខណៈបែប `groups` ផ្តល់ការផ្គូផ្គងតួនាទី។
- ដែនកំណត់ស្មោះត្រង់: ការធ្វើ canonicalization ហត្ថលេខាគឺជាសំណុំរង
  exclusive-canonicalization (ធាតុហត្ថលេខាត្រូវបានដកចេញ,
  គុណលក្ខណៈត្រូវបានតម្រៀប, ចន្លោះរវាង tag ត្រូវបានបង្រួម) ដែលបង្ហាញទល់នឹង
  fixture ក្នុងស្រុក។ IdP ដែលលទ្ធផល exc-c14n របស់វាខុសគ្នា (ឧទាហរណ៍
  ការប្រកាស namespace ឡើងវិញលើ assertion) នឹងត្រូវបានបដិសេធជំនួសឱ្យ
  ទទួលយកដោយមិនផ្ទៀងផ្ទាត់; IdP បែបនោះត្រូវការ XML canonicalizer ពេញលេញ។

## SCIM 2.0

- បង្កើត SCIM token តាមអ្នកផ្តល់នីមួយៗក្នុង UI; វាត្រូវបានបង្ហាញម្តង ហើយ
  រក្សាទុកជា hashed។ Base URL `/scim/v2` ជាមួយ `Users`, `Groups` និង
  `ServiceProviderConfig`; bearer-token auth។
- បង្កើត/ធ្វើបច្ចុប្បន្នភាពអ្នកប្រើ, PATCH `active:false`, ឬ DELETE ដើម្បី
  ដកការផ្តល់: គណនីត្រូវបានបិទ ហើយ session របស់វាត្រូវបានដកហូត (ជួរ people
  ត្រូវបានរក្សាទុកសម្រាប់ប្រវត្តិសវនកម្ម)។ ការធ្វើសមកាលកម្មសមាជិកភាពក្រុម
  អនុវត្តការផ្គូផ្គងក្រុមទៅតួនាទី។ គណនីពាក្យសម្ងាត់ក្នុងស្រុកមិនដែលត្រូវបាន
  គ្រប់គ្រងដោយ SCIM ទេ។

## តួនាទី, JIT និង break-glass

- ការផ្គូផ្គងក្រុម → តួនាទី (admin/developer/analyst/builder/reviewer/
  member) អនុវត្តនៅការចូល SSO និងការធ្វើសមកាលកម្មក្រុម SCIM; តួនាទីដែល
  ផ្គូផ្គងខ្លាំងបំផុតឈ្នះ ហើយការផ្លាស់ប្តូរតួនាទីដកហូត session ដែលមានស្រាប់។
- ការផ្តល់ JIT គឺតាមអ្នកផ្តល់នីមួយៗ: បិទមានន័យថាអ្នកគ្រប់គ្រងត្រូវ
  បង្កើតគណនីជាមុន (ឬផ្តល់តាម SCIM)។
- Break-glass: កំណត់អ្នកគ្រប់គ្រងពាក្យសម្ងាត់ក្នុងស្រុកដែលមានស្រាប់។ ជាមួយ
  "Require SSO" បើក ការចូលដោយពាក្យសម្ងាត់ត្រូវបានបដិសេធសម្រាប់គ្រប់គ្នា
  លើកលែងតែអ្នកគ្រប់គ្រង break-glass ហើយ SCIM មិនអាចដកការផ្តល់វាបានទេ។
  រក្សាពាក្យសម្ងាត់របស់វា (និង MFA) ក្នុងកម្មវិធីគ្រប់គ្រងពាក្យសម្ងាត់របស់អ្នក —
  វាគឺជាផ្លូវត្រឡប់ចូលនៅពេល IdP មិនដំណើរការ។
