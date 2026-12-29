# AI operations daily brief

**Operations → Observe → Daily brief** turns the records Virgo already
holds into one cited operations brief for the IT team — no new data
collection, no invented numbers. It extends the former weekly brief in
place: the API route, history and `[B1]` evidence refs stay stable.

## What it reads

For a window of 1, 7, 14 or 30 days (daily schedules default to 1), the
brief collects cross-module evidence, each item cited as `[B1]`, `[B2]`,
… and sorted worst-first:

- **Incidents** — opened/resolved in the window, still open by severity,
  worst open titles.
- **Changes** — deployed/failed/rolled back, upcoming changes and how
  many are gate-blocked or caution.
- **SLOs** — latest snapshot status per SLO, at-risk names.
- **Synthetics** — uptime + browser-journey checks, down count and
  success percentage.
- **Pentest findings** — new/resolved in the window, open by severity.
- **Supply chain & GitOps** — latest SBOM/GitOps snapshot gates and
  risk, vulnerability counts, drifted/degraded applications.
- **Secrets & certs** — overdue/due-soon rotations, urgently expiring
  certificates/domains.
- **Cloud cost** — latest import total and estimated waste.
- **Connectors** — vendor-validation targets by proof (live-verified,
  live-reachable, auth-failed, failed, expired, simulated, unvalidated)
  plus open connector-health alerts. Simulated proof is named as such
  and never counts as live.
- **AI security** — open AI-attacker actors by severity, prompt/tool
  calls blocked in the window, firewall calls awaiting approval.
- **AI spend** — this month's recorded requests/tokens, estimated cost
  from operator-entered model prices, month-end projection, token
  budget and spend alert. Unpriced usage makes the cost unknown rather
  than zero.

A module with no records says so in its evidence item instead of being
silently omitted. An operations **health score** (0–100) deducts by
evidence level (critical/high/medium/low), and each problem item
carries a recommended action.

## AI summary, citation-checked

Manual generation can use the workspace model (Operations model, else
Chat), in English or Khmer. The model sees only the evidence and must
cite every claim with refs like `[B1]`; invented citations are stripped
and output with no valid citation is discarded. Any model failure — no
model configured, timeout, uncitable output — falls back to the
deterministic template brief in the chosen language, and the brief is
labelled with its source (`ai`, `template` or `scheduled`), model,
cadence and language. Uncheck "Use workspace model" for a template-only
brief. Usage is reserved against the generating user's quota like other
AI summaries.

## Schedule and in-app delivery

An administrator can enable a **daily** or **weekly** schedule: local
hour/minute in an IANA timezone (for example `Asia/Phnom_Penh`),
weekday for weekly, window and language. A background loop claims due
schedules atomically — advancing the next run at claim so replicas
don't double-generate — and produces a **template** brief (there is no
user context for AI usage accounting in the background, so scheduled
briefs never call the model). The schedule records its last status
(`delivered #id` or `failed` with the error).

Every brief is delivered in-app on this page with per-person
unread/read state: new briefs arrive unread, and each person can mark
one brief or all briefs read without affecting anyone else.

## Delivery channels

Administrators can add **email, Slack, Telegram or webhook** channels
on the Daily brief page. A channel stores only a destination and a
`BRIEF_CREDENTIAL_*` server environment-variable reference — credential
values are refused and never stored, returned or logged. Editing a
channel resets it to pending, and a **different administrator** must
approve it before test, manual or scheduled delivery can use it.

- **Email** — destination is 1–10 recipient addresses. The reference
  names a prefix: set `<REF>_HOST`, `<REF>_FROM` and optionally
  `<REF>_PORT` (default 587), `<REF>_USER`, `<REF>_SECURITY`
  (`tls` or `starttls`; `none` sends in plaintext and is refused unless
  `<REF>_ALLOW_PLAINTEXT=1` explicitly allows it) and `<REF>` itself for
  the SMTP password.
- **Slack** — destination is `#channel` or a channel id; `<REF>` holds
  the bot token. Messages are truncated to Slack limits with a note that
  the full brief stays in Virgo.
- **Telegram** — destination is a chat id or `@channel`; `<REF>` holds
  the bot token. Messages are truncated to Telegram limits.
- **Webhook** — destination is a public HTTPS URL with no credentials,
  query or fragment; private/reserved destinations are refused.
  `<REF>` holds the HMAC signing secret and Virgo sends
  `x-virgo-timestamp: <unix seconds>` plus
  `x-virgo-signature: sha256=…`, the HMAC-SHA256 of
  `<timestamp>.<JSON body>` (`event`, `title`, `language`, `markdown`,
  `sent_at`), so receivers can reject replayed deliveries outside a
  freshness window.

Each channel has its own English/Khmer language. Approved enabled
channels receive scheduled briefs automatically; administrators can
also send a test message or the latest brief manually. Every attempt
is recorded in delivery history (trigger, status, attempts, response,
redacted error); failures retry automatically with 1/5/15/60/240-minute
backoff up to five attempts and can be retried manually.

## Export

Every brief exports as **Markdown** or **JSON**
(`GET /api/operations/weekly-brief?format=md|json&id=…`, the historic
route kept for compatibility), audit-logged. Markdown headings and the
deterministic summary follow the brief language; `language=en|km` on
the export overrides the heading language. Administrators can
archive/restore briefs; history keeps the last 20.

## Honest limits

- The brief only summarises records already in Virgo — modules you
  don't feed (no SBOM ingested, no monitors configured, no connector
  targets) contribute "no data" evidence, not insight.
- Health score, actions and the spend projection are deterministic
  heuristics for triage, not an SLA, audit verdict or bill. AI spend
  uses recorded usage and operator-entered prices; unpriced models make
  the cost unknown.
- Scheduled briefs are template briefs. External delivery goes only to
  approved enabled channels; a channel proves the destination accepted
  that message, not that a person read it. Times follow the schedule timezone;
  daylight-saving gaps resolve to the nearest valid instant.
- Evidence titles/details are generated in English; the deterministic
  summary, page and export headings are English/Khmer, and manual AI
  summaries are asked for in the chosen language. Names people typed
  are never translated.
- AI summaries are only as good as the configured model; citation
  checking stops invented refs, not every possible misreading of the
  evidence. The template brief is always available and exact.

Migration `0120_brief_delivery_channels` (extends `0119_ai_operations_daily_brief` and `0074_weekly_brief`).

## សេចក្តីសង្ខេបជាភាសាខ្មែរ

សេចក្តីសង្ខេបប្រតិបត្តិការប្រចាំថ្ងៃប្រមូលភស្តុតាងពីឧប្បត្តិហេតុ
ឧបករណ៍ភ្ជាប់ សុវត្ថិភាព AI, SLO, ការត្រួតពិនិត្យ ការរកឃើញ pentest
ចំណាយ cloud និងចំណាយ AI ដោយយោង `[B1]`, `[B2]`… អ្នកគ្រប់គ្រងអាច
កំណត់កាលវិភាគប្រចាំថ្ងៃ ឬប្រចាំសប្តាហ៍តាមតំបន់ម៉ោងរបស់ខ្លួន
សេចក្តីសង្ខេបតាមកាលវិភាគប្រើគំរូកំណត់ច្បាស់ (មិនហៅម៉ូដែល) ហើយមកដល់
ក្នុងកម្មវិធីជាសភាពមិនទាន់អានសម្រាប់មនុស្សម្នាក់ៗ។ ការនាំចេញជា
Markdown/JSON មានជាភាសាអង់គ្លេស និងខ្មែរ។ អ្នកគ្រប់គ្រងអាចបន្ថែមឆានែល
Email, Slack, Telegram ឬ Webhook ដោយប្រើតែឯកសារយោងសម្គាល់
`BRIEF_CREDENTIAL_*` លើម៉ាស៊ីនមេ; អ្នកគ្រប់គ្រងផ្សេងត្រូវអនុម័តមុនពេលផ្ញើ
ហើយប្រវត្តិដឹកជញ្ជូនកត់ត្រាការព្យាយាម និងការព្យាយាមម្តងទៀត។
