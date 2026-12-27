# ការបម្រុងទុក និងស្តារ DR

Admin → **Backup & DR** (`#Admin/backup`) គឺជាកុងសូលស្តារគ្រោះមហន្តរាយ
ក្នុងផលិតផល។ វាបំពេញ ហើយមិនជំនួសផ្លូវបម្រុងទុក PostgreSQL ជារូបវន្តទេ
(`platform/backup.sh`, `platform/restore.sh`, Helm backup
CronJob និងការផ្ទុកឡើង `age` ក្រៅទីតាំងក្នុង production runbook)។

## ការបម្រុងទុកគឺជាអ្វី

- **រូបថតឡូជីខលមានវិសាលភាព workspace**: ជួរនៃគ្រប់តារាងដែលផ្ទុក
  workspace បច្ចុប្បន្ន (`team`, បូក people/teams, ធនធានចំណេះដឹងសម្រាប់
  workspace, និង events/turns របស់ workspace នោះ)។ Workspace ផ្សេងទៀត
  មិនដែលត្រូវបានរួមបញ្ចូលទេ។
- Session, challenge, ការកក់ការប្រើប្រាស់ និង payload បម្រុងទុកខ្លួនឯង
  ត្រូវបានដកចេញ។ ជួរឈររាងព័ត៌មានសម្ងាត់ (password hashes, secrets,
  tokens, TOTP secrets, API keys) ត្រូវបានដកចេញមុនបិទជិត។
- រូបថតត្រូវបានបិទជិតក្នុង**ស្រោមសំបុត្រ AES-256-GCM**
  (`virgo-backup-v1`): scrypt (N=32768) ទាញសោពី passphrase អ្នកប្រតិបត្តិ
  12–256 តួអក្សរ។ Passphrase មិនដែលត្រូវបានរក្សាទុក, កត់ត្រា
  ឬត្រឡប់ទេ។ ស្រោមសំបុត្រផ្ទុក manifest និង SHA-256 នៃ
  plaintext; ការកែបន្លំ ឬ passphrase ខុសធ្វើឱ្យការឌិគ្រីបបរាជ័យ។
- ការបម្រុងទុកឡូជីខលកំណត់នៅ **8 MB plaintext / 12 MB envelope**។ មូលដ្ឋាន
  ទិន្នន័យធំជាងត្រូវប្រើស្គ្រីប `pg_dump` ឬ Helm CronJob; កុងសូល
  បដិសេធជំនួសឱ្យកាត់ខ្លី។

## នាំចេញ, នាំចូល, គោលដៅ S3

- **Create + download** រក្សាទុក artifact ដែលបានអ៊ិនគ្រីបក្នុង Virgo ហើយ
  ទាញយក bundle។ **Import** ឌិគ្រីប និងផ្ទៀងផ្ទាត់ bundle មុន
  រក្សាទុកវា។ **Download** នាំចេញស្រោមសំបុត្រដែលបានរក្សាទុកឡើងវិញ។
- **គោលដៅដែលត្រូវគ្នានឹង S3** រក្សាទុកតែឯកសារយោងប៉ុណ្ណោះ: endpoint (https),
  bucket, prefix, region, base-backup ref, WAL-archive ref និង
  `credential_ref` ដូចជា `env:BACKUP_S3_MAIN`។ ការផ្ទុកឡើងគឺជា PUT ដែលចុះ
  ហត្ថលេខា SigV4 ដោយប្រើ `BACKUP_S3_MAIN_ACCESS_KEY_ID` /
  `BACKUP_S3_MAIN_SECRET_ACCESS_KEY` ពីបរិស្ថាន server; សោ
  មិនដែលចូលមូលដ្ឋានទិន្នន័យ ឬ UI ទេ។

## កាលវិភាគ

គោលការណ៍តាម workspace នីមួយៗ (ចន្លោះពេល 1–720h, ចំនួនរក្សាទុក, គោលដៅ RPO/RTO,
គោលដៅ S3 ស្រេចចិត្ត) ដំណើរការពីកម្មវិធីកំណត់ពេលមួយនាទីជាមួយការទាមទារ
ការដំណើរការបន្ទាប់ដោយ atomic ដូច្នេះ replicas មិនដំណើរការទ្វេទេ។ Passphrase
មកពី `passphrase_ref` (ឧទាហរណ៍ `env:BACKUP_PASSPHRASE`)។ Artifact ដែលបាន
កំណត់ពេលលើសចំនួនរក្សាទុកត្រូវបានកាត់ចោល។ កំណត់
`BACKUP_SCHEDULER_ENABLED=false` ដើម្បីបិទកម្មវិធីកំណត់ពេល។

## ម៉ែតាទិន្នន័យ PITR

Manifest នីមួយៗកត់ត្រាពេលចាប់យក (គោលដៅស្តារ), WAL LSN
និងលេខសម្គាល់ប្រតិបត្តិការនៅពេល PostgreSQL បង្ហាញពួកវា, migration ចុងក្រោយ,
និងឯកសារយោង base-backup / WAL-archive របស់គោលដៅ។ នេះគឺជាម៉ែតាទិន្នន័យ
សម្រាប់ផែនការស្តារតាមចំណុចពេលវេលា: ការចាក់ WAL ឡើងវិញលើសពេលរូបថត
នៅតែត្រូវការការរក្សាទុក WAL កម្រិតមូលដ្ឋានទិន្នន័យ (ឧទាហរណ៍
pgBackRest/WAL-G) ដែលដំណើរការនៅខាងក្រៅ Virgo។

## ការសាកល្បងស្តារដាច់ដោយឡែក

**Restore dry-run** ឌិគ្រីប artifact ហើយបញ្ចូលជួររបស់គ្រប់តារាង
ទៅក្នុងតារាង TEMP ដែលបានចម្លងពី schema បច្ចុប្បន្ន ក្នុងប្រតិបត្តិការមួយ
ដែលតែងតែត្រូវបានត្រឡប់ក្រោយ។ តារាងដែលមានប្រភេទជួរឈរ custom/array ឬ
បាត់ពី schema បច្ចុប្បន្នត្រូវបានរាយការណ៍ថារំលង។ ការដំណើរការកត់ត្រា
រយៈពេល, តារាង/ជួរដែលបានផ្ទៀងផ្ទាត់, អាយុ RPO ទល់នឹងគោលដៅ, RTO ដែលបានវាស់
ទល់នឹងគោលដៅ និង digest ភស្តុតាង។ **Production មិនដែលត្រូវបាន
សរសេរជាន់ទេ** — ការស្តារពិតទៅមូលដ្ឋានទិន្នន័យដាច់ដោយឡែកជាមុន
(`platform/restore.sh`), ត្រូវបានផ្ទៀងផ្ទាត់ ហើយបន្ទាប់មកទើបទទួលចរាចរណ៍។

## ភស្តុតាង

**Export evidence** ទាញយកកញ្ចប់ Markdown (សេចក្តីសង្ខេប RPO/RTO, កាលវិភាគ,
artifact ជាមួយ checksums និង object keys, លទ្ធផល dry-run) សម្រាប់សវនកម្ម។

Migration `0103_backup_restore_dr`។
