# ជំនួយការដំឡើងកំណែ

Admin → Upgrade assistant (`#Admin/upgrade`) ត្រួតពិនិត្យការដាក់ឱ្យដំណើរការនេះ
ធៀបនឹងការផ្លាស់ប្តូរដែលបំបែករវាងការចេញផ្សាយពីរ **មុន** អ្នកដំឡើងកំណែ
ដើម្បីឱ្យការកំណត់ដែលនឹងឈប់ដំណើរការត្រូវបានដាក់ឈ្មោះ ខណៈកំណែចាស់នៅដំណើរការ។
វាអានតែប៉ុណ្ណោះ៖ មិនផ្លាស់ប្តូរអ្វី មិនសាកល្បងអ្វី មិនផ្ញើ credential
និងមិនបង្ហាញតម្លៃសម្ងាត់ឡើយ។ សម្រាប់អ្នកគ្រប់គ្រងតែប៉ុណ្ណោះ។

ជ្រើសកំណែបច្ចុប្បន្ន និងកំណែគោលដៅ (0.9.0-alpha ដល់ 0.13.0-alpha
ឬ `unreleased`)។ ការផ្លាស់ប្តូរដែលបំបែកនីមួយៗក្នុងជួរកំណែនោះក្លាយជាការត្រួតពិនិត្យ
ដែលមានស្ថានភាពមួយក្នុងចំណោមបួន៖

- **Ready** — អ្វីដែល Virgo មើលឃើញ បំពេញច្បាប់ថ្មីរួចហើយ។
- **Warning** — ដំឡើងកំណែបាន ប៉ុន្តែមានអ្វីត្រូវយកចិត្តទុកដាក់
  (ឧទាហរណ៍ vendor endpoint នៅរង់ចាំការអនុម័ត, `ORIGIN` http សាធារណៈ
  ឬគ្មានការសាកល្បងស្តារដែលបានជោគជ័យ)។
- **Blocked** — នេះនឹងបំបែក ឬ boot បរាជ័យ៖ secret ចាប់ផ្តើមជា placeholder/ស្មើគ្នា,
  `TRUST_PROXY`/`SESSION_IDLE_MINUTES` មិនត្រឹមត្រូវ, គ្មានអ្នកគ្រប់គ្រង platform,
  secret ref គ្មាន prefix, SSO slug ស្ទួន, model endpoint ឯកជនគ្មាន
  `OUTBOUND_ALLOW_PRIVATE_CIDRS`, brief webhook http សាធារណៈ,
  executor URL http មិនមែន loopback ឬ computer executor គ្មាន signing key 32+ តួ។
- **Manual check** — Virgo មើលមិនឃើញពី platform៖ គោលការណ៍ executor host
  (SSH/WinRM credential bindings, `RELAY_ALLOWED_PORTS`,
  coder registry allowlist និង base ដែល pin digest, Chromium user namespaces),
  អ្នកផ្ញើ webhook (Jira secret តាម header តែប៉ុណ្ណោះ, HMAC មាន timestamp,
  SMTP plaintext ត្រូវ opt-in) ឬតារាងដែលអានមិនបាន។
  Manual មិនដែលរាយការណ៍ថាជោគជ័យឡើយ។

ការត្រួតពិនិត្យនីមួយៗដាក់ឈ្មោះការចេញផ្សាយដែលនាំមកនូវការបំបែក
អ្វីដែលរកឃើញ (ចំនួន និងវត្តមានតែប៉ុណ្ណោះ — គ្មាន endpoint, destination
ឬ credential ref) សកម្មភាពបន្ទាប់ និងតំណទៅទំព័រដើម។
`GET /api/operations/upgrade-assistant?from=0.12.0-alpha&to=0.13.0-alpha`
ត្រឡប់ការត្រួតពិនិត្យដូចគ្នាសម្រាប់អ្នកគ្រប់គ្រងដែលមានសិទ្ធិ Operations។
គ្មាន migration ឡើយ។

## ដែនកំណត់ស្មោះត្រង់

ជំនួយការត្រួតពិនិត្យតែអ្វីដែល platform កំពុងដំណើរការមើលឃើញ៖
វត្តមាន environment, ជួរ workspace និង executor URL។
វាមិនត្រួតពិនិត្យ executor host, អ្នកផ្ញើ webhook, reverse proxy
ឬកំណែ database server ឡើយ ហើយរបាយការណ៍គ្មាន blocker
មិនមែនជាការធានាថាដំឡើងកំណែជោគជ័យឡើយ។ បម្រុងទុកជាមុន
និងដំណើរការសាកល្បងស្តារ — migration ទៅមុខតែប៉ុណ្ណោះ
ដូច្នេះការត្រឡប់វិញមានន័យថាស្តារពីការបម្រុងទុកមុនដំឡើងកំណែ។
