# Virgo AI Platform

[![CI](https://github.com/nangmrr752/virgoai-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/nangmrr752/virgoai-platform/actions/workflows/ci.yml) [![License: AGPL v3 or later](https://img.shields.io/badge/License-AGPL_v3_or_later-blue.svg)](../../LICENSE)

**វេទិកា AI ដែលដាក់លើម៉ាស៊ីនខ្លួនឯងសម្រាប់ក្រុម IT។** Virgo ភ្ជាប់ទៅហេដ្ឋារចនាសម្ព័ន្ធដែលអ្នកដំណើរការរួចហើយ — Kubernetes, Prometheus, Grafana, Jenkins, GitLab និងកន្លែងផ្ទុក log របស់អ្នក — បម្លែងការជូនដំណឹងដែលកំពុងឆេះទៅជាឧប្បត្តិហេតុដែលតាមដានបាន ជូនដំណឹងក្រុមរបស់អ្នក និងជួយអ្នកស៊ើបអង្កេត និងឆ្លើយតបដោយ AI ក្រោមការគ្រប់គ្រងនៃការអនុម័ត និងសវនកម្ម។ ហេដ្ឋារចនាសម្ព័ន្ធរបស់អ្នក model server របស់អ្នក ទិន្នន័យរបស់អ្នក៖ គ្មានអ្វីចេញពីបណ្តាញរបស់អ្នកទេ លុះត្រាតែអ្នកកំណត់វា។

**ការចេញផ្សាយ alpha។** ប្រើទិន្នន័យសាកល្បងពេលវាយតម្លៃវេទិកា។ អ្នកផ្តល់ inference server និងទម្ងន់ model។ ការរួមបញ្ចូលភាគច្រើនអានតែប៉ុណ្ណោះតាមការរចនា; ផ្លូវជូនដំណឹង Prometheus + Alertmanager ត្រូវបានផ្ទៀងផ្ទាត់បន្តផ្ទាល់ពីដើមដល់ចប់ ការរួមបញ្ចូលផ្សេងទៀតមកដល់ពេលនេះទល់នឹង test ក្លែងធ្វើ — សូមមើល [ដែនកំណត់ស្មោះត្រង់](#ដែនកំណត់ស្មោះត្រង់)។
![Virgo anomaly detection and attack correlation](../operations.png) *ការរកឃើញភាពមិនប្រក្រតី និងការទាក់ទងការវាយប្រហារនៅទូទាំងប្រព័ន្ធរបស់អ្នក — ចាត់ថ្នាក់តាមហានិភ័យ ជាមួយផែនការឧប្បត្តិហេតុដែល AI ព្រាង។*

## អ្វីដែលវាធ្វើ

### ប្រតិបត្តិការ
- ផ្ទាំងគ្រប់គ្រងមួយសម្រាប់បន្ទុកការងារ Kubernetes, ម៉ែត្រ Prometheus និងការជូនដំណឹង, ផ្ទាំង Grafana, build Jenkins, pipeline GitLab CI និងការស្វែងរក log នៅទូទាំង Elasticsearch, OpenSearch និង Loki។
- ការភ្ជាប់មានវិសាលភាព workspace ប្រើ token អានតែប៉ុណ្ណោះដាច់ដោយឡែក និងផ្ទុក secret ដែលបានអ៊ិនគ្រីប (AES-256-GCM)។ ការអានមានព្រំដែន ផុតពេលស្អាត និងលាក់មាតិកា log។
- សកម្មភាពសរសេរតែមួយ — ការសាកល្បង pipeline GitLab ដែលបរាជ័យឡើងវិញ — ត្រូវការ token ដាច់ដោយឡែក ការអនុម័ត Duo និងពិនិត្យឡើងវិញថា pipeline នៅតែបរាជ័យនៅ commit ដូចគ្នាមុនវាដំណើរការ។

### ឧប្បត្តិហេតុ និងការជូនដំណឹង
- **Alertmanager webhook:** ការជូនដំណឹង Prometheus ដែលកំពុងឆេះបើកឧប្បត្តិហេតុដោយស្វ័យប្រវត្តិ លុបស្ទួនតាម fingerprint; ការជូនដំណឹងដែលបានដោះស្រាយដោះស្រាយដោយស្វ័យប្រវត្តិនូវឧប្បត្តិហេតុដែលនៅមិនទាន់ចាត់តាំង។ មិនចាំបាច់បើកផ្ទាំងគ្រប់គ្រងដើម្បីឱ្យឧប្បត្តិហេតុមានទេ។ ការរៀបចំ៖ [docs/alertmanager.md](../alertmanager.md)។
- **ទំព័រស្ថានភាពសាធារណៈ:** ទំព័រ `/status/<slug>` ដែលជ្រើសរើសចូល មិនផ្ទៀងផ្ទាត់ ជាមួយសេវាដែលបានជ្រើស ស្ថានភាពភ្ជាប់ SLO និងទាញពីឧប្បត្តិហេតុ និងបង្អួចថែទាំ — ចំណងជើង និងពេលវេលាតែប៉ុណ្ណោះ មិនដែលមានភស្តុតាងខាងក្នុងទេ។ ការរៀបចំ៖ [docs/status-page.md](../status-page.md)។
- **SLO និងថវិកាកំហុស:** គោលបំណងតាម workspace គណនាពី Prometheus (SLI, ថវិកានៅសល់, អត្រាឆេះ) ជាមួយការជូនដំណឹងឧប្បត្តិហេតុស្រេចចិត្តនៅពេលថវិកាទាប ឬឆេះលឿនពេក។ ការរៀបចំ៖ [docs/slo.md](../slo.md)។
- **ការជូនដំណឹង:** ឧប្បត្តិហេតុថ្មី និងដែលដោះស្រាយដោយស្វ័យប្រវត្តិជូនដំណឹងក្រុមរបស់អ្នកតាម Telegram, webhook JSON ទូទៅ (ត្រូវគ្នា Slack, ចុះហត្ថលេខា HMAC ស្រេចចិត្ត) ឬអ៊ីមែលតាម SMTP server របស់អ្នក — ជាមួយការផ្ញើសាកល្បងតាម channel។
- **Slack app & Jira sync:** សារ Block Kit ឧប្បត្តិហេតុជាមួយប៊ូតុង Acknowledge / Assign to me / Resolve និងពាក្យបញ្ជា `/virgo`; ការបង្កើត issue Jira ពីឧប្បត្តិហេតុជាមួយ sync ស្ថានភាព និងមតិពីរផ្លូវ។ ការរៀបចំ៖ [docs/slack-jira.md](../slack-jira.md)។
- ឧប្បត្តិហេតុមានម្ចាស់ គោលដៅដោះស្រាយ បន្ទាត់ពេលវេលាភស្តុតាង ការណែនាំចាត់ថ្នាក់ AI និងកំណត់ត្រាអនុម័តអ្នកគ្រប់គ្រង។

### Runbook និងការអនុម័ត
- Runbook ឧប្បត្តិហេតុដែលបានពិនិត្យផ្សាយទៅចំណេះដឹង workspace, agent និងលំហូរការងារ Studio។
- ការប្រតិបត្តិ runbook ដែលបានអនុម័តត្រូវបានណែនាំដោយចំណុចត្រួតពិនិត្យមានវិសាលភាពជាមួយការផ្ទៀងផ្ទាត់ដែលបានកត់ — Virgo មិនដែលដំណើរការពាក្យបញ្ជាឆៅទេ។
- **My work:** Overview រាយសំបុត្របើក ការអនុម័តកំពុងរង់ចាំ និងឧប្បត្តិហេតុដែលបានចាត់តាំងរបស់អ្នក ជាមួយធាតុហួសកំណត់សម្គាល់។
- **ការជូនដំណឹង:** កណ្តឹងក្នុងបឋមកថាបង្ហាញការឆ្លើយសំបុត្រ និងការចាត់តាំង ការអនុម័តកំពុងរង់ចាំអ្នក និងឧប្បត្តិហេតុ នៅគ្រប់ទំព័រ។ ព័ត៌មានលម្អិត៖ [docs/notifications.md](../notifications.md)
- **ការស្វែងរក workspace:** ប្រអប់ស្វែងរកមួយសម្រាប់ការសន្ទនារបស់អ្នក និងសំបុត្រ ឧប្បត្តិហេតុ ឯកសារ និង bot ដែលអ្នកអាចបើក។ ព័ត៌មានលម្អិត៖ [docs/search.md](../search.md)
- **តុសេវា:** សំបុត្រ workspace ជាមួយកំណត់ពេលអាទិភាព ការចាត់តាំង ការកើនឡើង និងការពិនិត្យផែនការអ្នកប្រតិបត្តិទីពីរ បូកការណែនាំចាត់ថ្នាក់ AI និងការនាំចូល Jira/ServiceNow អានតែប៉ុណ្ណោះ។ ការរៀបចំ៖ [docs/service-desk.md](../service-desk.md)។
- **ភាពឆ្លាតវៃនៃការផ្លាស់ប្តូរ:** Operations → Changes ដាក់ពិន្ទុគ្រប់ការផ្លាស់ប្តូរដែលបានគ្រោង ឬ sync (GitLab/Jenkins) 0–100 ពីទំហំ diff ភាពសំខាន់ ឧប្បត្តិហេតុ ថវិកា SLO អ្នកប្រចាំការ បង្អួចពេលវេលា ផែនការត្រឡប់ក្រោយ និង test ជាមួយច្រក proceed/caution/block បង្អួចបង្កក ការលុបចោលអ្នកគ្រប់គ្រងដែលបានសវនកម្ម និងការទាក់ទងការផ្លាស់ប្តូរមុនឧប្បត្តិហេតុ។ ការរៀបចំ៖ [docs/change-intelligence.md](../change-intelligence.md)។
- **Runbook ជួសជុល AI:** ពីតម្រុយមូលហេតុដើម Virgo ស្នើផែនការសកម្មភាពបញ្ជីសុវត្ថិភាពតែប៉ុណ្ណោះ (ចាប់ផ្តើម deployment ឡើងវិញ, scale មានព្រំដែន, សាកល្បង pipeline ឡើងវិញ, webhook សម្អាត cache ដែលបានចុះហត្ថលេខា, បញ្ជីត្រួតពិនិត្យ, ជូនដំណឹង, ផ្ទៀងផ្ទាត់) ដោយដកស្រង់ភស្តុតាង; មនុស្សអនុម័ត (ការអនុម័តផុតកំណត់) dry-run មើលជាមុន ការប្រតិបត្តិឈប់នៅការបរាជ័យដំបូងជាមួយផ្លូវសវនកម្មតាមជំហាន។ ការសរសេរ Kubernetes ប្រើ token សរសេរស្រេចចិត្តដាច់ដោយឡែក មិនដែលប្រើ token អានតែប៉ុណ្ណោះទេ។ ការរៀបចំ៖ [docs/remediation.md](../remediation.md)។
- ការហៅឧបករណ៍ agent ការចាត់ថ្នាក់ AI និងការដំណើរការ Studio អាចត្រូវការការអនុម័តមនុស្ស ស្រេចចិត្តបញ្ជាក់ដោយ Duo Push។

### សុវត្ថិភាព និងអភិបាលកិច្ច
- តួនាទី workspace និងការផ្តល់ក្រុម គោលនយោបាយអនុម័តឯករាជ្យ និងវិសាលភាពតាម workspace លើគ្រប់ route។
- OIDC ចូលប្រើតែមួយជាមួយការគូសក្រុមទៅតួនាទី ការគ្រប់គ្រង session និង MFA តាមតួនាទី (កម្មវិធីផ្ទៀងផ្ទាត់ TOTP, Duo Universal Prompt)។
- គោលនយោបាយ inference កូតាតាមអ្នកប្រើ របាយការណ៍ថ្លៃ AI និងប្រវត្តិសវនកម្មដែលស្វែងរកបាន បែងចែកទំព័រ ជាមួយការនាំចេញ CSV ដែលបានច្រោះ។

### និងវេទិកាក្រុមដែលនៅសល់
ជជែកជាមួយ model ផ្ទាល់ខ្លួន ចំណេះដឹងមានវិសាលភាពតួនាទីជាមួយការទាញយក កន្លែងការងារ Coder ស្វ័យប្រវត្តិកម្មលំហូរការងារ Studio, Bot និង Agent ជាមួយឧបករណ៍ MCP ដែលបានអនុម័ត និងកុងសូល Admin ជ្រៅ — ជាមួយចំណុចប្រទាក់បំផុសគំនិតខ្មែរ និងអង់គ្លេស/ខ្មែរ (EN | ខ្មែរ) ទាំងអស់ — លំហូរការងារ ការរុករក ការស្វែងរក គ្រប់ការពិពណ៌នាមុខងារ និងចំណងជើង/សកម្មភាព/ទម្រង់/ស្ថានភាពទំព័រមុខងារដែលបានបកប្រែ កាលបរិច្ឆេទ/លេខខ្មែរ ជម្រើសភាសា sync គណនីនៅទូទាំងឧបករណ៍ (fallback browser នៅពេលចេញ) ([docs/khmer-localization.md](../khmer-localization.md))។ Wizard រៀបចំដំបូងដែលណែនាំដើរអ្នកគ្រប់គ្រងថ្មីតាមអង្គការ model connector សុវត្ថិភាព ក្រុម និងការរៀបចំ demo ជាមួយវឌ្ឍនភាពដែលបានរក្សាទុក រំលង និងបន្ត ([docs/onboarding-wizard.md](../onboarding-wizard.md)) ហើយស្ទូឌីយោទិន្នន័យសាកល្បងបង្កើតសេណារីយ៉ូសំយោគដែលមានស្លាក (ប្រតិបត្តិការ IT, សាកល្បងសុវត្ថិភាព, ការអនុម័ត) ជាមួយការតាមដានសុវត្ថិភាពសម្អាត ([docs/demo-data-studio.md](../demo-data-studio.md))។

| លំហូរការងារ | អ្វីដែលអ្នកអាចធ្វើ |
| --- | --- |
| Overview | សុខភាពមួយក្រឡេក, My work, សេចក្តីសង្ខេបប្រតិបត្តិការប្រចាំសប្តាហ៍ |
| Connect | Connector Hub សម្រាប់ឧបករណ៍ បណ្តាញ សុវត្ថិភាព ម៉ាស៊ីនមេ DevOps និងកម្មវិធី; ទីផ្សារ plugin SDK ដែលបានចុះហត្ថលេខា; ការផ្ទៀងផ្ទាត់អ្នកលក់បន្តផ្ទាល់ជាមួយការស្ទង់ credential-ref និងភស្តុតាងផុតកំណត់; ការភ្ជាប់ Kubernetes, Prometheus, Grafana, Jenkins, GitLab និងកន្លែងផ្ទុក log |
| Observe | Uptime, ដំណើរ browser, SLO, សមត្ថភាព, សំឡេងរំខានការជូនដំណឹង និងការទាក់ទងភាពមិនប្រក្រតី log/ការវាយប្រហារដែលបានកំណត់ពេល |
| Respond | ឧប្បត្តិហេតុជាមួយភស្តុតាង អ្នកបញ្ជា AI/មូលហេតុដើម ការអនុម័តជួសជុល អ្នកប្រចាំការ និង runbook; ការជូនដំណឹង Alertmanager បើកឧប្បត្តិហេតុដោយស្វ័យប្រវត្តិ |
| Deliver | ភាពឆ្លាតវៃនៃការផ្លាស់ប្តូរ ការរសាត់ GitOps ការរសាត់ IaC និង feature flag |
| Govern | SBOM, ទ្រព្យ cloud, ព័ត៌មានគំរាមកំហែង, ការបង្វិល secret, ការអនុលោម និងថ្លៃ cloud |
| Security | លំហូរការងារ pentest រចនាបថ ARTEX ការទាក់ទងការវាយប្រហារ log និងការរកឃើញអ្នកវាយប្រហារ AI, prompt/tool firewall និងអត្តសញ្ញាណ agent សិទ្ធិតិចបំផុត៖ រង្វិលជុំបិទ ភស្តុតាង ឧបករណ៍ sandbox ខ្សែសង្វាក់វាយប្រហារ និង SLA ការរកឃើញ |
| AI Workspace | Chat, Knowledge, Coder, Studio, Bot និង Agent ជាមួយ model ផ្ទាល់ខ្លួន និងឧបករណ៍ MCP ដែលបានអនុម័ត |
| Admin | គណនី តួនាទី OIDC/MFA ការកំណត់ផ្លូវ model កូតា ការប្រើប្រាស់ ថ្លៃ និងសវនកម្ម |

![Virgo dashboard with activity and workspace shortcuts](../overview.png)

*Overview: សុខភាព workspace, my work និងផ្លូវកាត់មួយក្រឡេក។ Workspace ដែលមានពឹងលើគណនីដែលបានចូលប្រើ។*

![Virgo pentest workspace in Security Operations](../pentest.png)

*កន្លែងការងារសុវត្ថិភាព៖ ការដំណើរការ pentest ARTEX ជាមួយការពិនិត្យក្លែងធ្វើក្នុងស្រុក ក្រាហ្វទ្រព្យ និងចេតនាស្វែងរក។*

![Virgo integration Marketplace in Admin](../marketplace.png)

*ទីផ្សាររួមបញ្ចូល៖ បញ្ជីដែលភ្ជាប់មកជាមួយជាមួយស្ថានភាពបានកំណត់/បានសាកល្បង; គ្មានអ្វីភាគីទីបីត្រូវបានដំឡើងទេ។*

![Virgo Connector Hub in Connect](../connectors.png)

*Connector Hub ជាមួយការភ្ជាប់ដែលបានកំណត់ និងសុខភាពមួយក្រឡេក។* ![Virgo computer agents in AI Workspace](../computer-agent.png) *Agent កុំព្យូទ័រ៖ agent browser និង desktop ជាមួយប្រវត្តិកិច្ចការ ការអនុម័ត និងកាលវិភាគ។* ![Virgo v0.9 full QA pass summary](../qa-preview.png) *ការមើលជាមុន QA v0.9៖ មុខងារ 83 នៅទូទាំងលំហូរការងារ 9 ការឆ្លងកាត់ desktop/mobile/ងងឹត test platform 98 គ្មានការរកឃើញសំខាន់។*

## ដែនកំណត់ស្មោះត្រង់

- **Alpha:** ចំណុចប្រទាក់ ការកំណត់ និង schema មូលដ្ឋានទិន្នន័យអាចផ្លាស់ប្តូររវាងការចេញផ្សាយ។ វាយតម្លៃជាមួយទិន្នន័យសាកល្បងលើបណ្តាញដាច់ដោយឡែក។
- ការរួមបញ្ចូល**ភាគច្រើនអានតែប៉ុណ្ណោះ**៖ Virgo សង្កេត និងណែនាំ; ការជួសជុលនៅតែអនុម័តដោយមនុស្ស និងដោយដៃ។
- ផ្លូវ Prometheus + Alertmanager (ការជូនដំណឹងឆេះ → ឧប្បត្តិហេតុ → ការជូនដំណឹង → ការកើនឡើងអ្នកប្រចាំការ → ដោះស្រាយដោយស្វ័យប្រវត្តិ) ត្រូវបានផ្ទៀងផ្ទាត់បន្តផ្ទាល់ពីដើមដល់ចប់ទល់នឹង Prometheus 3.17 និង Alertmanager 0.35.1 ពិត។ ការរួមបញ្ចូលផ្សេងទៀត (Kubernetes, Jenkins, GitLab, Grafana, កន្លែងផ្ទុក log) ត្រូវបានបញ្ជាក់ទល់នឹង test ក្លែងធ្វើ និងបរិស្ថាន CI ដែលអាចបោះចោល មិនទាន់ទល់នឹង cluster ផលិតកម្មពិតជាច្រើននៅឡើយ។
- Kubernetes គាំទ្រក្រុមដែលមានឈ្មោះច្រើនក្នុងមួយ workspace ជាមួយបញ្ជីអនុញ្ញាត namespace និងទិដ្ឋភាពសរុប All-clusters (ផ្ទៀងផ្ទាត់ទល់នឹង apiserver k3s ពិត; សូមមើល [docs/kubernetes.md](../kubernetes.md))។ ការភ្ជាប់ផ្សេងទៀតនៅតែគ្របដណ្តប់គម្រោង ឬ instance តែមួយនីមួយៗ។
- ការជូនដំណឹងគ្របដណ្តប់ការទទួល Alertmanager និងការជូនដំណឹង; ឧប្បត្តិហេតុដែលមិនទទួលស្គាល់កើនឡើងទៅ channel ដូចគ្នា ហើយ workspace នីមួយៗអាចរក្សាបញ្ជីអ្នកប្រចាំការមួយ (បញ្ជីប្រចាំថ្ងៃ/ប្រចាំសប្តាហ៍ ការលុបចោលកាលបរិច្ឆេទ ការចាត់តាំងដោយស្វ័យប្រវត្តិស្រេចចិត្ត) ដែលអ្នកកាន់ត្រូវបានដាក់ឈ្មោះក្នុងការជូនដំណឹង — ប៉ុន្តែគ្មានការហៅតាមមនុស្ស (ទូរស័ព្ទ/SMS/push) ឬបញ្ជីតាមសេវានៅឡើយ។ សូមមើល [docs/oncall.md](../oncall.md)។
- ម៉ូឌុលអភិបាលកិច្ច/ការសង្កេតជាច្រើន**ផ្អែកលើ snapshot**៖ SBOM, GitOps, ទ្រព្យ cloud, ព័ត៌មានគំរាមកំហែង និងសំឡេងរំខានការជូនដំណឹងដាក់ពិន្ទុការនាំចេញដែលអ្នកទទួល — Virgo មិនស្ទង់អ្នកផ្តល់ទាំងនោះបន្តផ្ទាល់ទេ ហើយការនាំចេញមួយផ្នែកមើលទៅដូចប្រព័ន្ធតូចជាង។ ពិន្ទុជាការចាត់ថ្នាក់ heuristic ជាមួយហេតុផលដែលមានឈ្មោះ មិនមែនភស្តុតាងទេ។ សូមមើលឯកសារតាមមុខងារដែលភ្ជាប់ខាងក្រោម។
- **Connector Hub** adapter បណ្តាញ ម៉ាស៊ីនមេ និងសុវត្ថិភាព (MikroTik, UniFi, Cisco IOS-XE, Arista, pfSense, OPNsense, Proxmox, VMware, TrueNAS, Redfish, Docker, Podman, Wazuh, CrowdSec, Suricata, Zeek, Falco, Trivy, Grype, Vault metadata, Cloudflare WAF, GitHub Actions, GitLab, Jenkins, Argo CD, Flux, Terraform Cloud, AWX, Harbor/OCI registry, SonarQube, Teams, PagerDuty, Opsgenie, Statuspage, ម៉ែតាទិន្នន័យសុខភាព PostgreSQL/MySQL/Redis/RabbitMQ/Kafka) ត្រូវបានបញ្ជាក់ទល់នឹង stub រាងអ្នកលក់ក្នុងស្រុក មិនមែនប្រព័ន្ធបន្តផ្ទាល់ទេ; ការដើរ SNMP ត្រូវបានបញ្ជាក់ដោយ unit, ការដឹកជញ្ជូន NETCONF គឺ stub/មិនប្រតិបត្តិ ហើយ profile អានថេរ SSH/WinRM ដំណើរការតែតាម sidecar `ssh-winrm-executor/` ដាច់ដោយឡែក (ការកំណត់ host-key, WinRM HTTPS NTLM/Basic, credential env ref; បញ្ជាក់ដោយ fixture, មានស្លាក stub រហូតដល់កំណត់)។ ការសរសេរ Connector គឺអនុម័តតែប៉ុណ្ណោះ ហើយមិនដែលប្រតិបត្តិក្នុងការចេញផ្សាយនេះទេ។ សូមមើល [docs/connector-network.md](../connector-network.md), [docs/connector-server-security.md](../connector-server-security.md) និង [docs/connector-devops-apps.md](../connector-devops-apps.md)។
- **Pentest** សម្រាប់ប្រព័ន្ធដែលអ្នកជាម្ចាស់ ឬត្រូវបានអនុញ្ញាតយ៉ាងច្បាស់ឱ្យសាកល្បង។ ការត្រួតពិនិត្យសកម្ម/ឧបករណ៍ត្រូវបានកំណត់ដោយការអនុម័ត ហើយដំណើរការតែក្នុង executor ដាច់ដោយឡែក; proxy កត់ត្រាចាប់យកមាតិកា HTTP ធម្មតា និងម៉ែតាទិន្នន័យ HTTPS តែប៉ុណ្ណោះ (TLS មិនដែលត្រូវបានឌិគ្រីបទេ) ហើយការចេញ nmap ពឹងលើច្បាប់ firewall អ្នកប្រតិបត្តិ។ សូមមើល [docs/pentest.md](../pentest.md)។
- **Agent កុំព្យូទ័រ** (រចនាបថ NOCA) បញ្ជូនការហៅជាក់លាក់ដែលភ្ជាប់ការអនុម័តតែទៅ executor ដាច់ដោយឡែកខាងក្រៅ; `computer-executor/` ដែលភ្ជាប់មកជាមួយដំណើរការ Chromium ដាច់ដោយឡែកពិតសម្រាប់ឧបករណ៍ browser (ភស្តុតាង `live-browser`) desktop Xvnc ដាច់ដោយឡែក (`live-desktop`) និង profile terminal ថេរ (`live-terminal`, របៀប stub ច្បាស់/ក្លែងធ្វើ) ខណៈគោលដៅ NVIDIA NOCA/OpenShell នៅខាងក្រៅ/ដំឡើងដោយអ្នកប្រតិបត្តិ ស្ថានភាពហត្ថលេខាប្រភពត្រូវបានប្រកាសដោយអ្នកប្រតិបត្តិ ហើយ agent ទទួលមរតកសិទ្ធិគណនីគោលដៅ ដូច្នេះ VM ដាច់ដោយឡែកជាមួយគណនីសិទ្ធិតិចបំផុតគឺចាំបាច់។ សូមមើល [docs/computer-agent.md](../computer-agent.md)។
- **ការរកឃើញអ្នកវាយប្រហារ AI** គឺជាការចាត់ថ្នាក់អាកប្បកិរិយា៖ ពិន្ទុខ្ពស់មានន័យថាតួអង្គប្រព្រឹត្តដូចអ្នកវាយប្រហារស្វ័យប្រវត្តិ/AI agent មិនមែនភស្តុតាងអត្តសញ្ញាណ ឬការសម្របសម្រួលទេ; កម្មវិធីស្កេនដែលបានអនុញ្ញាត និង agent ផ្ទាល់ខ្លួនរបស់អ្នកអាចទទួលពិន្ទុ ហើយ Virgo មិនដែលទប់ស្កាត់ដោយស្វ័យប្រវត្តិទេ។ សូមមើល [docs/ai-defense.md](../ai-defense.md)។
- **ភាពមិនប្រក្រតី log និងការទាក់ទងការវាយប្រហារ** គឺជាការចាត់ថ្នាក់ហត្ថលេខា/មូលដ្ឋាន មិនមែនភស្តុតាងសម្របសម្រួលទេ; ភាពពេញលេញពឹងលើចំណី log connector សញ្ញា geo/ក្រៅម៉ោងពឹងលើវាល log ហើយសកម្មភាពឆ្លើយតបគឺអនុម័តតែប៉ុណ្ណោះ ហើយមិនដែលប្រតិបត្តិដោយស្វ័យប្រវត្តិទេ។ សូមមើល [docs/log-anomaly.md](../log-anomaly.md)។
- Slack/Jira ត្រូវបានបញ្ជាក់ពីដើមដល់ចប់ទល់នឹង stub ក្នុងស្រុក; tenant Slack/Jira/ServiceNow/Splunk បន្តផ្ទាល់មិនទាន់បញ្ជាក់ដោយគ្មានព័ត៌មានសម្ងាត់អ្នកប្រតិបត្តិ (មាន [live-validation harness](../live-validation.md))។ សេចក្តីសង្ខេប AI ជាច្រើនត្រូវបានបញ្ជាក់ដោយគំរូតែប៉ុណ្ណោះនៅកន្លែងគ្មាន model server ក្នុងពេលសាកល្បង ហើយមានស្លាកដូច្នេះក្នុង UI។

## ចាប់ផ្តើមរហ័ស

ដំឡើង Docker Compose និង OpenSSL។ អ្នកក៏ត្រូវការ model server ជាមួយ model ជជែកដែលមាន — ទាំងមួយដែលអ្នកដំណើរការរួចហើយ ឬ profile Ollama ដែលភ្ជាប់មកជាមួយ៖

- **Server ផ្ទាល់ខ្លួន (លំនាំដើម):** ចាប់ផ្តើម model server ដូច Ollama នៅលើ Docker host។ Endpoint លំនាំដើមគឺ `http://host.docker.internal:11434/v1`។ សម្រាប់ការដាក់ឱ្យដំណើរការផ្សេងទៀត បន្ថែម `MODEL_URL` ទៅឯកសារបរិស្ថានឯកជនមុនចាប់ផ្តើម។
- **Ollama ដែលភ្ជាប់មកជាមួយ:** កំណត់ `MODEL_URL=http://ollama:11434/v1` ក្នុង `platform/.env` ចាប់ផ្តើមជាមួយ `docker compose --profile ollama up -d --build` បន្ទាប់មកទាញ model ម្តងជាមួយ `docker compose exec ollama ollama pull llama3.1:8b`។

សូមមើល [`platform/.env.example`](../../platform/.env.example) សម្រាប់គ្រប់ការកំណត់; ចម្លងវាទៅ `platform/.env` ហើយជំនួសគ្រប់ placeholder ឬបង្កើត secret ចាំបាច់ពីរដូចបង្ហាញខាងក្រោម។

```sh
git clone https://github.com/nangmrr752/virgoai-platform.git
cd virgoai-platform/platform
umask 077
test -e .env || printf 'DB_PASSWORD=%s\nSETUP_KEY=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env
docker compose up -d --build
```

បើក [localhost:3080](http://localhost:3080) នៅលើ Docker host។ បញ្ចូល setup key ពី `platform/.env` ឈ្មោះអង្គការ និងព័ត៌មានសម្ងាត់អ្នកគ្រប់គ្រង។ ប្រើ **Check model server** នៅលើអេក្រង់រៀបចំដើម្បីបញ្ជាក់ model endpoint អាចទៅដល់ពី application container ហើយជ្រើសរើស model ID ពីបញ្ជីដែលវាត្រឡប់; ប្រសិនបើវាមិនអាចភ្ជាប់បាន អេក្រង់ពន្យល់របៀបកែ ហើយអ្នកនៅអាចបង្កើតអង្គការ និងកែ model ក្រោយក្នុង Admin → Models។ រក្សា setup key ឱ្យឯកជន។

នៅពេលអ្នកចូលហើយ ភ្ជាប់ហេដ្ឋារចនាសម្ព័ន្ធរបស់អ្នកក្នុង **Connect → Infrastructure** បន្ទាប់មកចង្អុល Alertmanager ទៅ Virgo ដូច្នេះការជូនដំណឹងបើកឧប្បត្តិហេតុ និងជូនដំណឹងក្រុមរបស់អ្នក៖ [docs/alertmanager.md](../alertmanager.md)។

## ឯកសារ

- [គេហទំព័រឯកសារសាធារណៈ](../public-docs-site.md) — គេហទំព័រឋិតិអង់គ្លេស/ខ្មែរដែលបង្កើតពីមគ្គុទ្ទេសក៍ទាំងនេះ (`node docs-site/build.mjs`)
- [ភាពងាយស្រួលប្រើ](../accessibility.md) — សវនកម្ម WCAG 2.2 AA: ក្តារចុច ចំណុចសម្គាល់ កម្រិតពណ៌ ទំហំគោលដៅ ចលនា (EN/KM)
- [ឯកសារយោង API](../api-reference.md) — គ្រប់ route platform ដែលបង្កើតពីប្រភព៖ កម្មវិធីរុករក OpenAPI 3.1 អនុសញ្ញាផ្ទៀងផ្ទាត់/កំហុស
- [កញ្ចប់ដាក់ឱ្យដំណើរការ GitHub Pages](../github-pages-deploy.md) — workflow ម្ចាស់ ការផ្ទៀងផ្ទាត់ artifact ដែនផ្ទាល់ខ្លួន និងត្រឡប់ក្រោយសម្រាប់ផ្សាយគេហទំព័រឯកសារ (បានរៀបចំ មិនទាន់ដាក់ឱ្យដំណើរការ)
- [កញ្ចប់ workflow ម្ចាស់](../owner-workflow-pack.md) — workflow executor/Pages/CodeQL/draft-release ដែលបានរៀបចំនៅក្រៅ `.github/workflows/` បញ្ជីផ្ទៀងផ្ទាត់ និងត្រឡប់ក្រោយ (EN/KM គ្មានមួយណាបើក)
- [ការដំឡើង ការកំណត់ ការសាកល្បង និងដែនកំណត់មុខងារ](../../platform/README.md)
- [Alertmanager webhook: ការជូនដំណឹងបើកឧប្បត្តិហេតុ និងជូនដំណឹងក្រុមរបស់អ្នក](../alertmanager.md)
- [SLO និងថវិកាកំហុសពី Prometheus](../slo.md)
- [Slack app និង Jira sync សម្រាប់ឧប្បត្តិហេតុ](../slack-jira.md)
- [ភាពឆ្លាតវៃនៃការផ្លាស់ប្តូរ និងហានិភ័យដាក់ឱ្យដំណើរការ](../change-intelligence.md)
- [Runbook ជួសជុល AI ជាមួយច្រកអនុម័ត](../remediation.md)
- [ដំណើរការលើ Cloudflare (Workers + Containers)](../cloudflare-containers.md)
- [Coder executor ដាច់ដោយឡែកស្រេចចិត្ត](../../coder-executor/README.md)
- [តារាង Kubernetes Helm](../../platform/helm)
- [ការត្រួតពិនិត្យ uptime សំយោគ](../uptime.md), [ដំណើរ browser សំយោគ](../browser-journeys.md), [SBOM និងហានិភ័យអាស្រ័យ](../sbom-risk.md), [កម្មវិធីតាមដាន GitOps](../gitops-tracker.md), [សេចក្តីសង្ខេបប្រតិបត្តិការ AI ប្រចាំសប្តាហ៍](../weekly-brief.md), [សារពើភ័ណ្ឌទ្រព្យ cloud](../cloud-assets.md), [ការមើល CVE ព័ត៌មានគំរាមកំហែង](../threat-intel.md), [កម្មវិធីកាត់បន្ថយសំឡេងរំខានការជូនដំណឹង AI](../alert-noise.md), [ភាពមិនប្រក្រតី log AI និងការទាក់ទងការវាយប្រហារ](../log-anomaly.md), [ការរកឃើញអ្នកវាយប្រហារ AI](../ai-defense.md), [prompt និង tool firewall](../prompt-firewall.md), [អត្តសញ្ញាណ agent និងសិទ្ធិតិចបំផុត](../agent-identity.md), [អន្ទាក់ទឹកឃ្មុំ AI និងការបោកបញ្ឆោត](../ai-honeypot.md), [ក្រុមក្រហម AI បន្ត](../ai-red-team.md), [ការឆ្លើយតប AI ស្វ័យប្រវត្តិ](../ai-response.md), [ច្រកសុវត្ថិភាពឧបករណ៍ MCP](../mcp-gateway.md), [កម្មវិធីការពារលេចធ្លាយទិន្នន័យលទ្ធផល AI](../ai-output-guard.md), [LAN connector relay agent](../lan-relay-agent.md), [ប្រភព executor ដែលបានចុះហត្ថលេខា](../executor-provenance.md), [កុងសូល MSP ច្រើន tenant](../msp-console.md), [កញ្ចប់ air-gap ក្រៅបណ្តាញ](../airgap-bundle.md), [SSO សហគ្រាស និង SCIM](../enterprise-sso.md), [ការរក្សាទុក និងការកាន់ផ្លូវច្បាប់](../retention-legal-hold.md), [PWA អនុម័តចល័ត](../mobile-approval-pwa.md), [worker ពង្រីក HA](../ha-scale-workers.md), [backup និងស្តារ DR](../backup-restore-dr.md), [ទីផ្សារ plugin SDK](../plugin-sdk-marketplace.md), [ការផ្ទៀងផ្ទាត់អ្នកលក់បន្តផ្ទាល់](../vendor-validation.md), [ស្ទូឌីយោទិន្នន័យសាកល្បង](../demo-data-studio.md), [ស្វ័យប្រវត្តិកម្មការចេញផ្សាយ](../release-automation.md), [SSH/WinRM executor](../ssh-winrm-executor.md), [Connector Hub](../connector-hub.md), [connector ឧបករណ៍បណ្តាញ](../connector-network.md), [connector ម៉ាស៊ីនមេ និងសុវត្ថិភាព](../connector-server-security.md), [connector DevOps និងកម្មវិធី](../connector-devops-apps.md), [ការរុករកលំហូរការងារ](../navigation.md), [agent កុំព្យូទ័រ (សកម្មភាពមានការការពាររចនាបថ NOCA)](../computer-agent.md), [របាំងដែនកំណត់អត្រា API និងការរំលោភ](../api-shield.md) និង [កម្មវិធីតាមដានការបង្វិល secret](../secrets-rotation.md)
- [Feature flag និង kill switch](../feature-flags.md), [សុខភាពមូលដ្ឋានទិន្នន័យ](../db-health.md) និង [កម្មវិធីមើលវិញ្ញាបនបត្រ](../cert-watch.md)
- [ហានិភ័យអ្នកលក់ និងឥណទាន SLA](../vendor-risk.md), [ថ្ងៃហ្គេម chaos](../chaos.md), [ការព្យាករណ៍សមត្ថភាព](../capacity.md)
- [ភស្តុតាងអនុលោម](../compliance.md), [backup និងសមយុទ្ធ DR](../dr-drills.md), [ថ្លៃ cloud](../cloud-cost.md) និង [ការរសាត់ IaC](../iac-drift.md)
- [អ្នកបញ្ជាឧប្បត្តិហេតុ AI](../incident-commander.md) និង [live-validation harness](../live-validation.md)
- [Pentest (លំហូរការងាររចនាបថ ARTEX)](../pentest.md), [អ្នកបើកបរជំនួយមូលហេតុដើម](../root-cause.md), [postmortem](../postmortem.md) និង [ការស្តារឧប្បត្តិហេតុ](../incident-recovery.md)
- [ការកំណត់ផ្លូវ model និងក្រុម](../model-routing.md), [ការការពារទិន្នន័យ / DLP](../data-protection.md), [របាយការណ៍អភិបាលកិច្ច](../governance-reporting.md) និង [ប្រតិបត្តិការ AI](../ai-operations.md)
- [ចំណេះដឹង](../knowledge.md), [គំរូ agent](../agent-templates.md), [ការពិនិត្យ Studio](../studio-reviews.md), [ទីផ្សារ](../marketplace.md) និង [runbook ផលិតកម្ម](../production-runbook.md)
- [ផែនទីបង្ហាញផ្លូវ](../../ROADMAP.md) និង [changelog](../../CHANGELOG.md)
- [ការរួមចំណែក](../../CONTRIBUTING.md), [ក្រមសីលធម៌](../../CODE_OF_CONDUCT.md) និង [ការរាយការណ៍សុវត្ថិភាព](../../SECURITY.md)

## អាជ្ញាប័ណ្ណ

[GNU AGPL v3 ឬក្រោយ](../../LICENSE)។ ពុម្ពអក្សរខ្មែរដែលភ្ជាប់មកជាមួយរួមបញ្ចូល [អាជ្ញាប័ណ្ណពុម្ពអក្សរបើក SIL](../../platform/public/OFL-NotoSansKhmer.txt) របស់វា។
