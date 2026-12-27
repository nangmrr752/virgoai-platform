# Connector Hub

Connect → Connectors (`#Connect/connectors`) គឺជាបញ្ជីចុះឈ្មោះជាសកលរបស់ Virgo
សម្រាប់ឧបករណ៍ device, network, security, server, DevOps និង application។

## អ្វីដែល Phase 1 បង្ហាញ

- **Catalog + registry** នៅគ្រប់ប្រភេទទាំងប្រាំមួយ ជាមួយការប្រកាសសមត្ថភាព
  (read/write), ស្លាកភាពចាស់ទុំ, owner/environment, សុខភាព,
  ការធ្វើសមកាលកម្មចុងក្រោយ និងព្រឹត្តិការណ៍សវនកម្ម។
- **Generic REST** — ការធ្វើសមកាលកម្ម GET ដែល pinned-IP (ចម្លើយ DNS
  ត្រូវបានផ្ទៀងផ្ទាត់, ការតភ្ជាប់ត្រូវបាន pinned, ការបញ្ជូនបន្តមិនត្រូវបានតាម
  ដោយ sync client), ព័ត៌មានសម្ងាត់ bearer/API-key/basic ត្រូវបានបិទជិត
  ក្រោម `SETTINGS_KEY`, ផ្លូវ JSON បែប dotted សម្រាប់ assets/events,
  ការផ្ទុកដែលបានធ្វើឱ្យមានស្តង់ដារ។
- **Generic OpenAPI** — រកឃើញផ្លូវដែលបានចងក្រងជាឯកសារជា assets។
- **Generic SNMPv2c** — GET អានតែប៉ុណ្ណោះនៃ sysDescr, sysName, uptime
  និងចំនួន interface សម្រាប់ switches/routers/UPS/printers។
- **Generic SSH / Windows WinRM profiles** — profile អានតែប៉ុណ្ណោះថេរ
  ដែលបញ្ជូនតែទៅ sidecar ដាច់ដោយឡែក `ssh-winrm-executor/` ប៉ុណ្ណោះ
  (ការកំណត់ host-key fingerprint, WinRM HTTPS NTLM/Basic, មានតែ credential
  env refs ប៉ុណ្ណោះ; សូមមើល `docs/ssh-winrm-executor.md`)។ Shell/PowerShell
  តាមអំពើចិត្តត្រូវបានបដិសេធ។ ដោយគ្មាន executor ដែលបានកំណត់រចនាសម្ព័ន្ធ
  ការធ្វើសមកាលកម្មត្រូវបានដាក់ស្លាក `stub` ហើយមិនប្រតិបត្តិអ្វីទេ។
- **Generic webhook-in** — bearer token តាម connector នីមួយៗត្រូវបានបង្ហាញ
  ម្តង ហើយរក្សាទុកជា hashed; payloads `{assets:[...],events:[...]}` ធ្វើឱ្យ
  មានស្តង់ដារចូលក្នុងតារាង asset/event ដូចគ្នា។
- **Generic syslog** — ការវិភាគបែប RFC3164/5424 ចូលជាព្រឹត្តិការណ៍ដែលបានធ្វើឱ្យ
  មានស្តង់ដារ, ការទទួល paste ដែលបានផ្ទៀងផ្ទាត់អត្តសញ្ញាណ, និង UDP receiver
  ស្រេចចិត្ត (`CONNECTOR_SYSLOG_PORT` + `CONNECTOR_SYSLOG_INSTANCE_ID`)។
- **Scheduler** — connector REST/OpenAPI/SNMP ដែលដល់ពេល (បូក SSH/WinRM
  នៅពេល executor ត្រូវបានកំណត់រចនាសម្ព័ន្ធ) ទាមទារដោយ atomic
  (ការដំណើរការបន្ទាប់ត្រូវបានលើកទៅមុខនៅពេលទាមទារ) ដូច្នេះ replicas
  មិនធ្វើសមកាលកម្មទ្វេទេ។
- **ទិន្នន័យគំរូ** — connector stub មួយក្នុងមួយប្រភេទ ត្រូវបានដាក់ស្លាកច្បាស់។

## គំរូសុវត្ថិភាព

- អានតែប៉ុណ្ណោះតាមលំនាំដើម។ សមត្ថភាពសរសេរបង្កើតតែសំណើអនុម័តជាមួយហេតុផល
  ជាលាយលក្ខណ៍អក្សរ និងការមើលជាមុន dry-run ប៉ុណ្ណោះ; អ្នកគ្រប់គ្រងផ្សេងត្រូវ
  អនុម័ត ហើយ Phase 1 កត់ត្រា `approved_not_executed` — វាមិនដែលប្រតិបត្តិ
  ការសរសេរទេ។
- ព័ត៌មានសម្ងាត់ត្រូវបានបិទជិត AES-256-GCM ក្រោម `SETTINGS_KEY` ហើយមិនដែល
  ត្រូវបានត្រឡប់ដោយ API ទេ។ ដោយគ្មាន `SETTINGS_KEY` connector ដែលមាន
  ព័ត៌មានសម្ងាត់មិនអាចបង្កើតបានទេ។
- អាសយដ្ឋាន Private/LAN ត្រូវបានបដិសេធ លុះត្រាតែអ្នកគ្រប់គ្រងបើកការជ្រើសរើស
  ចូលបណ្តាញឯកជនច្បាស់លាស់តាម connector នីមួយៗ។ អាសយដ្ឋាន link-local និង
  cloud-metadata ត្រូវបានបដិសេធជានិច្ច។
- ធាតុ catalog អ្នកលក់ (Cisco, MikroTik, Fortinet, EDR, Proxmox,
  GitHub Actions, PagerDuty, databases, …) ត្រូវបានដាក់ស្លាក
  `planned-generic-rest`: សព្វថ្ងៃពួកវាភ្ជាប់តាមពិធីការទូទៅនៅកន្លែងដែលឧបករណ៍
  គាំទ្រពួកវា។ ការធ្វើសមកាលកម្មបន្តផ្ទាល់បែប vendor-native មិនត្រូវបានអះអាង
  រហូតដល់បានសាងសង់ និងបង្ហាញក្នុង PR ផ្ទាល់របស់វា។

## ការភ្ជាប់សុវត្ថិភាពបែប ARTEX

Asset ដែលរកឃើញដោយ connector អាចបន្ថែមទៅ pentest engagement បានតែដោយ
សកម្មភាពច្បាស់លាស់របស់អ្នកប្រតិបត្តិ ហើយតែនៅពេល host របស់ asset ស្ថិតនៅ
ក្នុងវិសាលភាពរបស់ engagement នោះរួចហើយប៉ុណ្ណោះ — Connector Hub មិនដែល
ពង្រីកវិសាលភាពទេ។ ព្រឹត្តិការណ៍សុវត្ថិភាពអាចនាំចូលទៅ findings របស់
engagement ដែលលំហូរការងារ SLA/dedupe/trend នៃ findings អនុវត្ត។ វិសាលភាព,
របៀបអនុម័ត, ថវិកា, kill switch និងច្បាប់ SSRF មិនផ្លាស់ប្តូរទេ។

## ផែនការផ្លូវ

ការបម្រុងទុក/ប្រៀបធៀប network config + NetFlow/SNMPv3, ការដឹកជញ្ជូន NETCONF,
connector បន្តផ្ទាល់ security EDR/WAF/scanner/Vault,
DevOps live APIs និង connector សុខភាព application — អានតែប៉ុណ្ណោះជាមុន,
បង្ហាញដោយ stub បន្ទាប់មកបង្ហាញបន្តផ្ទាល់ នីមួយៗត្រូវបានដាក់ស្លាកដោយស្មោះត្រង់។

Migration `0078_connector_hub`។
