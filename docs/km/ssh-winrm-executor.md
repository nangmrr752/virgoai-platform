# SSH/WinRM executor

Connect → Connectors។ Connector SSH ទូទៅ និង Windows Server (WinRM)
ដំណើរការ **profile អានតែប៉ុណ្ណោះថេរ** តាម sidecar ដាច់ដោយឡែក
`ssh-winrm-executor/`។ Host វេទិកាមិនដែលបើក SSH ឬ
WinRM ខ្លួនឯងទេ មិនដែលផ្ញើខ្សែពាក្យបញ្ជាទេ ហើយមិនដែលទទួល ឬ
រក្សាទុកតម្លៃព័ត៌មានសម្ងាត់គោលដៅទេ។

បើគ្មាន executor ដែលបានកំណត់ — ឬគ្មាន `credential_ref` របស់ connector
(និងសម្រាប់ SSH, host-key fingerprint ដែលបានកំណត់ជាប់) —
ការធ្វើសមកាលកម្ម (sync) នៅតែមានស្លាក `stub` ដោយស្មោះត្រង់ ហើយមិនប្រតិបត្តិអ្វីទេ។ ការអាន
executor ដែលជោគជ័យមាន `proof: live-read` នៅលើ connector, ទ្រព្យ និង
ព្រឹត្តិការណ៍ ជាមួយ excerpt លទ្ធផលដែលបានលាក់នៅក្នុងព័ត៌មានលម្អិតទ្រព្យ។

## Profile

- **SSH:** `linux-inventory`, `linux-services`, `linux-security`,
  `linux-network`, `docker-host`, `network-show`, `cisco-show`,
  `arista-show`, `mikrotik-read`, `pfsense-read`។
- **WinRM:** `windows-inventory`, `windows-security`,
  `windows-network`។

ខ្សែពាក្យបញ្ជារស់នៅតែក្នុង `ssh-winrm-executor/profiles.js` ប៉ុណ្ណោះ។
Field shell, argv, script និង PowerShell តាមអំពើចិត្តត្រូវបានបដិសេធដោយ
ទាំងវេទិកា និង executor។

## ការរៀបចំ

1. ដំណើរការ sidecar ដាច់ដោយឡែកនៅលើផ្នែកគ្រប់គ្រង (សូមមើល
   `ssh-winrm-executor/README.md`) ជាមួយ
   `SSH_WINRM_EXECUTOR_ENABLED=1`,
   `SSH_WINRM_EXECUTOR_TOKEN` វែងមួយ,
   `SSH_WINRM_ALLOWED_HOSTS` ដែលត្រូវការ (lab opt-out
   `SSH_WINRM_ALLOW_ANY_HOST=1`) និង env var មួយសម្រាប់
   ព័ត៌មានសម្ងាត់នីមួយៗដែលអ្នកនឹងយោង ឧ. `SSH_APP_SERVER_KEY` ឬ
   `WINRM_APP_PASSWORD`។
2. កំណត់ `SSH_WINRM_EXECUTOR_URL` និង `SSH_WINRM_EXECUTOR_TOKEN` នៅលើ
   វេទិកា។ ប្រើ loopback, បណ្តាញសេវាឯកជន ឬ HTTPS។
3. បង្កើត connector ជាមួយឈ្មោះអ្នកប្រើ, profile ថេរ និង
   `credential_ref` ដែលដាក់ឈ្មោះ env var របស់ executor។ សម្រាប់ SSH បិទភ្ជាប់
   host key fingerprint ផងដែរ (`SHA256:...`, ពី
   `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` នៅលើ host)។
   សម្រាប់ WinRM ជ្រើសរើស auth យ៉ាងច្បាស់៖ `ntlm` ឬ `basic`។
4. គោលដៅឯកជន/LAN នៅតែត្រូវការការជ្រើសរើសចូលបណ្តាញឯកជនយ៉ាងច្បាស់របស់
   connector។ អាសយដ្ឋាន metadata/link-local ត្រូវបានបដិសេធជានិច្ច ហើយ
   វេទិកាដោះស្រាយ + កំណត់ជាប់ IP គោលដៅមុន
   ការបញ្ជូន ដូច្នេះ DNS មិនអាច rebind រវាងការត្រួតពិនិត្យ និងការភ្ជាប់បានទេ។

## គំរូសុវត្ថិភាព

- **ការកំណត់ជាប់ SSH host-key:** executor ស្កេន key នៃ IP ដែលបានកំណត់ជាប់,
  ប្រៀបធៀប fingerprint SHA256 ជាមួយ pin របស់ connector, សរសេរ
  `known_hosts` បណ្តោះអាសន្ន ហើយដំណើរការ OpenSSH ដោយគ្មាន shell ជាមួយ
  `StrictHostKeyChecking=yes`។ SSH ដែលមិនបានកំណត់ជាប់ និងភាពមិនត្រូវគ្នាត្រូវបានបដិសេធ។
- **តែ env ref សម្រាប់ព័ត៌មានសម្ងាត់ប៉ុណ្ណោះ:** SSH ទទួល private-key PEM,
  ផ្លូវឯកសារអត្តសញ្ញាណដែលបាន mount ដាច់ខាត ឬពាក្យសម្ងាត់ (askpass
  helper) ពី env var របស់ executor ដែលបានដាក់ឈ្មោះ។ WinRM អានពាក្យសម្ងាត់របស់វា
  ពី env var ដែលបានដាក់ឈ្មោះ។ តម្លៃព័ត៌មានសម្ងាត់ក្នុងទម្រង់ connector ឬ
  ការងារ executor ត្រូវបានបដិសេធ។
- **WinRM HTTPS តែប៉ុណ្ណោះ:** port 5985/HTTP ត្រូវបានបដិសេធ។ `ntlm` គឺ
  NTLMv2 លើ TLS (គ្មាន message sealing; TLS ផ្តល់សុវត្ថិភាព
  ដឹកជញ្ជូន); `basic` គឺច្បាស់លាស់ក្នុងមួយ connector។ TLS self-signed
  ត្រូវការការជ្រើសរើសចូលរបស់ connector ឬកំណត់ជាប់ CA ខាងក្នុងជាមួយ
  `SSH_WINRM_CA_FILE` ក្នុង executor។
- **ព្រំដែន:** ពេលអស់កំណត់ការបញ្ជូនរបស់វេទិកា 60s, ពេលអស់កំណត់ profile របស់ executor
  5–120s, កម្រិតលទ្ធផល 16 KiB ពីវេទិកា (executor
  ទទួល 1–64 KiB), កម្រិតភាពស្របគ្នា និងការលាក់ secret/email
  មុនពេលលទ្ធផលត្រឡប់មក Virgo។
- **កម្មវិធីកំណត់ពេល:** Connector SSH/WinRM ចូលរួមកម្មវិធីកំណត់ពេល sync
  ទាមទារអាតូមិកតែនៅពេល executor ត្រូវបានកំណត់ប៉ុណ្ណោះ។
- ការសរសេរ connector នៅតែជាការអនុម័តតែប៉ុណ្ណោះ ហើយមិនដែលត្រូវបានប្រតិបត្តិដោយ
  executor នេះទេ។

## ដែនកំណត់ស្មោះត្រង់

- បានបញ្ជាក់ក្នុង test ទល់នឹង fixture binary OpenSSH ដែលបានចាក់បញ្ចូល
  (argv, ការកំណត់ជាប់, env-ref key/password, ការលាក់) និង stub WS-Man HTTPS
  ក្នុងស្រុកសម្រាប់ WinRM Basic + NTLMv2 SOAP
  create/command/receive/delete។ គ្មាន host SSH អតិថិជនបន្តផ្ទាល់ ឬ
  ម៉ាស៊ីនមេ Windows ណាមួយត្រូវបានទាក់ទងក្នុងការសាកល្បងទេ; `sshd` មិនមាន
  ក្នុង sandbox សាងសង់ ដូច្នេះការចូល SSH ពិតមិនត្រូវបានអះអាងទេ។
- NTLM នៅទីនេះគឺការផ្ទៀងផ្ទាត់ NTLMv2 លើ TLS ដោយគ្មាន SPNEGO/Kerberos
  ឬការអ៊ិនគ្រីប/sealing សារ។ Domain ដែលតម្រូវ Kerberos,
  CredSSP ឬការអ៊ិនគ្រីបសារ WinRM ត្រូវការការដឹកជញ្ជូនផ្សេង។
- Auth ពាក្យសម្ងាត់ SSH ពឹងលើគោលដៅទទួល
  password/keyboard-interactive; auth key ត្រូវបានពេញចិត្តជាង។ Private key
  ដែលបានអ៊ិនគ្រីប (passphrase) មិនត្រូវបានគាំទ្រទេ។
- Excerpt លទ្ធផលគឺភស្តុតាង មិនមែនកម្មវិធីវិភាគសារពើភ័ណ្ឌពេញលេញទេ៖ ទ្រព្យ
  មានចំនួន profile/auth/command និង excerpt ដែលបានលាក់ ជាជាង
  ជួរដែលមានរចនាសម្ព័ន្ធតាមសេវា/តាមចំណុចប្រទាក់។
