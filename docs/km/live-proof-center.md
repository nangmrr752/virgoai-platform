# មជ្ឈមណ្ឌលភស្តុតាងផ្ទាល់

Connect → Live-proof center (`#Connect/live-proof`) គឺជារូបភាពស្មោះត្រង់តែមួយ
អំពីអ្វីដែលបានបញ្ជាក់ផ្ទាល់ពិតប្រាកដក្នុង workspace។ វាជាការសង្ខេបអានតែប៉ុណ្ណោះ
នៃកំណត់ត្រាភស្តុតាងដែល Virgo មានរួចហើយ; ទំព័រនេះមិនសាកល្បងអ្វីទាំងអស់
មិនផ្ញើ credential និងមិនបង្ហាញ endpoint ឬ credential ref ឡើយ។

## ប្រភព

- **Vendor validation** — គោលដៅ និងស្លាកភស្តុតាង រួមទាំងការផុតកំណត់
  និងស្ថានភាពរង់ចាំការអនុម័ត endpoint។
- **Connector instances** — ស្ថានភាព sync ចុងក្រោយ; stub/sample នៅតែជា
  simulated, ការឆ្លើយពិតគឺ live-reachable តែប៉ុណ្ណោះ។
- **LAN relay** — heartbeat របស់ agent និងភស្តុតាងការងារចុងក្រោយ
  (`live-read` ពី agent ពិតគឺ live-verified)។
- **Computer agents** — ភស្តុតាងការហៅដែលបានប្រតិបត្តិចុងក្រោយ
  (`live-browser`/`live-desktop`/`live-terminal`)។
- **Executor provenance** — manifest ដែលបានចុះហត្ថលេខាគឺ **attested**:
  ផ្ទៀងផ្ទាត់ manifest ដែលបានចុះឈ្មោះ មិនមែន image ដែលកំពុងដំណើរការឡើយ។
- **Uptime** — ការត្រួតពិនិត្យចុងក្រោយ; លទ្ធផលបញ្ចូលដោយដៃគឺ simulated។
- **Backup & DR** — ការសាកល្បងស្តារចុងក្រោយ; artifact គំរូគឺ simulated។

## ថ្នាក់

- **Live-verified** — ការអានថេរ ការអាន relay ពិត ភស្តុតាង executor
  ឬការសាកល្បងស្តារដែលបានដាក់ឈ្មោះ បានជោគជ័យពិតប្រាកដ។
- **Live-reachable** — មានអ្វីមួយឆ្លើយ ដោយគ្មានការបញ្ជាក់រូបរាង។
- **Attested (manifest)** — manifest ប្រភពដែលបានចុះហត្ថលេខាត្រូវបានផ្ទៀងផ្ទាត់។
- **Simulated / fixture** — ភស្តុតាង stub, sample, simulated ឬដោយដៃ។
  មិនដែលរាប់ជាភស្តុតាងផ្ទាល់ឡើយ។
- **Unvalidated** — បានកំណត់រចនាសម្ព័ន្ធ ប៉ុន្តែមិនទាន់បញ្ជាក់។
- **Needs attention** — បរាជ័យ auth បរាជ័យ ផុតកំណត់ down ឬ revoked។

ធាតុនីមួយៗបង្ហាញភាពស្រស់ (fresh ≤7 ថ្ងៃ, aging ≤30, stale >30),
ពេលវេលាភស្តុតាង សកម្មភាពបន្ទាប់ និងតំណទៅទំព័រដើម។
`GET /api/operations/live-proof` ត្រឡប់ការសង្ខេបដូចគ្នា
សម្រាប់ workspace របស់អ្នកហៅ (សិទ្ធិ Operations)។

## ដែនកំណត់ស្មោះត្រង់

Live-verified បញ្ជាក់តែការអានថេរ ឬការសាកល្បងដែលបានដាក់ឈ្មោះ
នៅពេលនោះប៉ុណ្ណោះ — មិនមែនការគ្របដណ្តប់ connector ទាំងមូល
សិទ្ធិសរសេរ ឬ vendor tenant ផ្ទាល់លើសពីការសាកល្បងនោះឡើយ។
មជ្ឈមណ្ឌលនេះមិនបន្ថែមភស្តុតាងថ្មីទេ; វាគ្រាន់តែបញ្ឈប់ភស្តុតាងដែលមានស្រាប់
ពីការលាយបញ្ចូលគ្នា។ គ្មាន migration ឡើយ។
