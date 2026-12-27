# ឯកសារយោង API

HTTP API របស់ Virgo ត្រូវបានបង្កើតពីប្រភព platform មិនមែនថែរក្សាដោយដៃទេ។ `docs-site/api-reference.mjs` ទាញយកដោយស្ថិតិគ្រប់ Express route ដែលបានចុះឈ្មោះក្នុង `platform/*.mjs` — method, path, ប្រភេទការផ្ទៀងផ្ទាត់, សិទ្ធិម៉ូឌុល, វាលសំណើដែល handler អាន (`req.body` / `req.query` / ប៉ារ៉ាម៉ែត្រ path) និងស្ថានភាពកំហុសដែលវាអាចបង្កើត — ហើយបង្ហាញ៖

- **កម្មវិធីរុករក API** ក្នុងគេហទំព័រឯកសារសាធារណៈ (`#/api`): ស្វែងរកបាន ច្រោះតាម method និងប្រភេទការផ្ទៀងផ្ទាត់ អង់គ្លេស/ខ្មែរ ជាមួយឧទាហរណ៍ `curl` សម្រាប់ route នីមួយៗ;
- **`openapi.json`** (OpenAPI 3.1) ក្នុងលទ្ធផល build គេហទំព័រឯកសារ សម្រាប់កម្មវិធីបង្កើត client និងឧបករណ៍ API;
- **`docs/api-routes.json`** រូបថត route ដែលបាន commit។ Test របស់ platform បង្កើតបញ្ជីឡើងវិញ ហើយបរាជ័យលើភាពខុសគ្នាណាមួយ ដូច្នេះ route ដែលបានបន្ថែម ឬលុបដោយមិនបង្កើតឡើងវិញ មិនអាចបញ្ចូលដោយមិនដឹងខ្លួនបានទេ៖

```sh
node docs-site/api-reference.mjs --write-snapshot
node docs-site/build.mjs        # explorer data + openapi.json
```

## ការផ្ទៀងផ្ទាត់

ប្រភេទការផ្ទៀងផ្ទាត់បី តាមលំដាប់ចុះឈ្មោះក្នុង `platform/api.mjs`៖

- **សាធារណៈ** — ការស្ទង់សុខភាព (`/health/live`, `/health/ready`), ការចូលប្រើ និងការរៀបចំលើកដំបូង, `/api/state` និងផ្ទៃចាប់ផ្តើម/ត្រឡប់របស់ SSO។ គ្មានព័ត៌មានសម្ងាត់; ដែនកំណត់អត្រា និងការប្រឈមម្តងនៅតែអនុវត្តនៅកន្លែងដែលមគ្គុទ្ទេសក៍ផ្ទៃនោះបញ្ជាក់។
- **Token / webhook** — ផ្ទៃដែលបានដំឡើងមុនច្រក session នីមួយៗមានការត្រួតពិនិត្យផ្ទាល់ខ្លួន៖ token SDK evaluate (prompt firewall, output guard, MCP gateway, agent identity, API shield, feature flags), secret ចុះហត្ថលេខា webhook (Alertmanager, Slack, Jira, connector hub), token ចុះឈ្មោះ LAN relay, SCIM bearer token, អន្ទាក់ honeypot និងទំព័រស្ថានភាពសាធារណៈ។ Header និងច្បាប់ចុះហត្ថលេខាជាក់លាក់នៅក្នុងមគ្គុទ្ទេសក៍ផ្ទៃនីមួយៗ; ឧទាហរណ៍ក្នុងកម្មវិធីរុករកបង្ហាញរាងទូទៅ `Authorization: Bearer <token>`។
- **Session** — អ្វីផ្សេងទៀតត្រូវការ cookie session របស់ browser (`virgo=…`, កំណត់ដោយ `POST /api/signin`)។ សំណើមិនមែន GET ក៏ត្រូវផ្ញើ header `Origin` ដែលត្រូវគ្នា និងប្រភេទមាតិកា `application/json` (ការផ្ទុកឡើងសំឡេងចម្លងជាករណីលើកលែងសំឡេងតែមួយ) ដែលជាព្រំដែន CSRF។ Route session ជាច្រើនក៏ត្រូវការសិទ្ធិម៉ូឌុល (`allow("Operations")`, `allow("Security")`, …) ឬម៉ូឌុល Admin សម្រាប់ `/api/admin/*`; កម្មវិធីរុករកបង្ហាញវាសម្រាប់ route នីមួយៗ។ MFA step-up អាចកំណត់សកម្មភាពរសើបបន្ថែមទៀត។

## កំហុស

គ្រប់ការបរាជ័យត្រឡប់ JSON ជាមួយវាលមួយ៖

```json
{ "error": "Access denied" }
```

- `400` សំណើមិនត្រឹមត្រូវ (ការផ្ទៀងផ្ទាត់, id ខូច);
- `401` ចូលប្រើម្តងទៀត (session បាត់/ផុតកំណត់);
- `403` បដិសេធការចូលប្រើ (សិទ្ធិម៉ូឌុល, ការត្រួតពិនិត្យ origin/content-type, គោលនយោបាយដាក់ឱ្យដំណើរការ);
- `404` / `409` នៅកន្លែង handler បង្កើតវា (បង្ហាញតាម route);
- `429` លើសអត្រាលើផ្ទៃ token ដែលអនុវត្តវា;
- `502` សំណើបរាជ័យ (upstream/model មិនអាចទៅដល់ ឬកំហុស server ដែលមិនរំពឹងទុក — ព័ត៌មានលម្អិតត្រូវបានកត់នៅ server មិនដែលត្រឡប់ទេ);
- `503` កំពុងបិទ / មូលដ្ឋានទិន្នន័យមិនអាចប្រើបានលើការស្ទង់សុខភាព។

## ឧទាហរណ៍

Route session (អាន)៖

```sh
curl https://virgo.example.org/api/state \
  -H "Cookie: virgo=<session>"
```

Route session (សរសេរ — កត់សម្គាល់ Origin + JSON)៖

```sh
curl -X POST https://virgo.example.org/api/account/locale \
  -H "Cookie: virgo=<session>" -H "Origin: https://virgo.example.org" \
  -H "Content-Type: application/json" \
  -d '{"locale":"km"}'
```

ផ្ទៃ token evaluate៖

```sh
curl -X POST https://virgo.example.org/api/flags/evaluate \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"key":"…"}'
```

កាត route នីមួយៗក្នុងកម្មវិធីរុករកមានឧទាហរណ៍ដែលបានបង្កើតផ្ទាល់ខ្លួន ជាមួយវាលដែល handler នោះអាន។

## ដែនកំណត់ស្មោះត្រង់

- ការទាញយកគឺ**ស្ថិតិ**៖ schema ត្រូវបានសន្និដ្ឋានពីវាលដែល handler អាន និងស្ថានភាពដែលវាបង្កើត ហើយវាយជា string។ វាជាផែនទី មិនមែនកិច្ចសន្យាដែលសរសេរដោយដៃទេ — ច្បាប់ផ្ទៀងផ្ទាត់ រាងជាប់គ្នា និងតួឆ្លើយតបស្ថិតនៅក្នុងមគ្គុទ្ទេសក៍ និងកូដមុខងារនីមួយៗ។
- ប្រភេទការផ្ទៀងផ្ទាត់តាមលំដាប់ចុះឈ្មោះ; route session នៅអាចធ្វើការត្រួតពិនិត្យល្អិតល្អន់ផ្ទាល់ខ្លួន (ការពិនិត្យឯករាជ្យ, ការអនុម័តអ្នកប្រតិបត្តិផ្សេង, Duo/passkey step-up) ដែលបញ្ជីមិនបានធ្វើគំរូ។
- Sidecar executor (coder, pentest, computer, SSH/WinRM, LAN relay agent) បង្ហាញផ្ទៃ HTTP ខាងក្នុងផ្ទាល់ខ្លួនដែលបានឯកសារក្នុងមគ្គុទ្ទេសក៍របស់វា; វាមិនមែនជាផ្នែកនៃបញ្ជីនេះទេ ហើយមិនត្រូវបង្ហាញជាសាធារណៈឡើយ។
- បញ្ជីត្រូវបានបង្កើតនៅពេល build ឯកសារពីប្រភពដែលបាន checkout; workspace ដែលបានដាក់ឱ្យដំណើរការនៅកំណែផ្សេងអាចខុសគ្នា។ Test snapshot រក្សា repository ឱ្យស្មោះត្រង់ មិនមែនការដាក់ឱ្យដំណើរការរបស់អ្នកទេ។
