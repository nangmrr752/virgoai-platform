# Slack app and Jira sync

Virgo can run incidents from Slack and keep them in sync with Jira, per
workspace. Both integrations live in **Operations → Monitoring** (below
Incident notifications) and are managed by workspace administrators. Bot
tokens, signing secrets and API tokens are encrypted at rest under
`SETTINGS_KEY`, are never shown again after saving, and never appear in logs
or audit entries. Leave a secret field blank to keep the saved value.

These complement the existing notification channels (Telegram, generic
webhook, email): those only send messages, while the Slack app also accepts
actions back, and Jira sync is two-way.

## Slack app

### Setup

1. Create an app at <https://api.slack.com/apps> ("From scratch") in your
   Slack workspace.
2. Under **OAuth & Permissions**, add the bot token scopes `chat:write`,
   `commands` and `users:read.email`, then install the app to the workspace
   and copy the **Bot User OAuth Token** (`xoxb-…`).
3. Under **Basic Information**, copy the **Signing Secret**.
4. Invite the bot to your incident channel (`/invite @your-app`) and note the
   channel ID (channel name → About → Channel ID, e.g. `C0123456789`).
5. In Virgo, open **Operations → Monitoring → Slack app**, paste the bot
   token, signing secret and channel ID, enable it, and save.
6. Choose **Send test message**. This confirms the token and channel, and
   teaches Virgo your Slack workspace ID so button clicks and slash commands
   route to the right Virgo workspace. (With a single configured workspace,
   callbacks route even before this; with several, the test message is what
   tells them apart.)
7. Back in the Slack app settings:
   - **Interactivity & Shortcuts**: turn Interactivity on and set the
     Request URL to the *Interactivity URL* shown on the Virgo card
     (`https://your-virgo.example.org/api/webhooks/slack/interactions`).
   - **Slash Commands**: create `/virgo` with the Request URL shown on the
     card (`…/api/webhooks/slack/commands`) and a short description such as
     "Virgo incident status".

Slack must be able to reach your Virgo origin over HTTPS. Every callback is
verified with Slack's `v0` HMAC-SHA256 signature over the raw body, and
timestamps older than five minutes are rejected, so captured requests cannot
be replayed.

### Behaviour

- When an incident is created (Alertmanager or SLO alerting), escalated,
  acknowledged, assigned, resolved or reopened, Virgo posts a Block Kit
  message to the channel: severity, title, workspace, source, on-call holder
  when a rotation is active, and a link back to Virgo. Updates after the
  first message arrive as thread replies under it.
- **Acknowledge**, **Assign to me** and **Resolve** buttons act on the
  incident through the same rules as the Virgo UI, and the original message
  is updated in place. Virgo maps the Slack user to a workspace member by
  profile email (`users:read.email`):
  - Acknowledge works for anyone in the channel; if the email does not match
    a member, the journal records the Slack user instead.
  - Assign to me needs a matched member (it assigns that member).
  - Resolve needs a matched workspace administrator, and is refused while
    remediation tasks are outstanding — the same guard as the UI.
- `/virgo status` reports open incident counts by severity and the current
  on-call holder; `/virgo incidents` lists the five most severe open
  incidents; `/virgo oncall` names the rotation holder. Replies are
  ephemeral (only you see them).
- Delivery failures are audit-logged and never block incident creation.
  Calls time out after 8 seconds.

## Jira sync

### Setup

1. Create an API token for the Jira account Virgo should act as
   (<https://id.atlassian.com/manage-profile/security/api-tokens> for Jira
   Cloud; a personal access token for Server/Data Center). Use a dedicated
   service account where possible — issues and comments appear under it.
2. In Virgo, open **Operations → Monitoring → Jira sync** and fill in the
   base URL (e.g. `https://your-team.atlassian.net`), the account email, the
   API token, the project key (e.g. `OPS`) and the issue type to create
   (default `Task`). Turn **Jira Cloud** off for Server/Data Center (REST
   API v2, plain-text descriptions instead of ADF).
3. Choose a long random **webhook secret** of your own, save, and choose
   **Test connection** — it verifies the account and that the project
   exists.
4. Optional but recommended: in Jira, add a webhook (**Settings → System →
   WebHooks** on Cloud) for *Issue updated* and *Comment created*, pointing
   at the *Jira webhook URL* shown on the card with your secret appended:
   `https://your-virgo.example.org/api/webhooks/jira?team=General&secret=<your secret>`.
   Where your Jira supports custom webhook headers, sending the secret as an
   `x-virgo-secret` header instead keeps it out of the URL. Deliveries with
   a wrong secret are rejected. Without a webhook, use **Sync now** on an
   incident to pull the latest Jira state manually.

The base URL must be HTTPS (plain HTTP only to loopback, for local
development), must not contain credentials, and literal private/reserved IP
addresses are refused. Redirects are not followed.

### Behaviour

- **Create issue**: every incident detail shows a Slack & Jira section with
  **Create Jira issue** when Jira is configured. The issue summary is
  `[Virgo #<id>] <title>`, the description carries severity, source, a
  redacted summary and evidence excerpt, and a link back to Virgo. Labels
  are `virgo`, `incident` and `severity-<level>`; priority maps from
  severity (critical → Highest … info → Lowest; if your project does not
  expose priority on the create screen, Virgo retries without it).
  Creation is deduped: an incident never gets two Jira issues, even under
  concurrent clicks or auto-create racing a manual create.
- **Auto-create** (off by default): when enabled, critical incidents get a
  Jira issue automatically at creation time.
- **Status sync, Jira → Virgo**: a done-category Jira status resolves the
  incident (unless remediation tasks are outstanding), an in-progress status
  acknowledges it, and moving an issue back to to-do reopens the incident
  only if the issue was previously done — a brand-new issue is to-do and
  must not reopen an incident someone already resolved in Virgo. Webhook
  deliveries and **Sync now** run through exactly the same mapping.
- **Status sync, Virgo → Jira**: acknowledging or resolving in Virgo (or
  from Slack) pushes the matching Jira transition when the project's
  workflow offers one. If it does not, nothing breaks; the next webhook or
  sync reconciles from Jira's side.
- **Comments**: Jira comments are mirrored into the incident journal on
  webhook delivery and on sync, deduped by comment ID. With **Mirror
  incident notes to Jira comments** on (off by default), investigation notes
  added in Virgo are posted to the linked issue; Virgo recognises its own
  comments when they echo back, so they are not duplicated in the journal.

## Honest limits

- Slack messages fire for incidents created through Alertmanager and SLO
  alerting (the same events as the other notification channels). Incidents
  created by the Security feed ingest do not post to Slack yet.
- One Slack channel and one Jira project per workspace.
- Slack user mapping is by email only; there is no account-linking flow.
- Jira status mapping uses status *categories* (to-do / in-progress / done),
  not individual workflow statuses, and transitions with required fields
  (e.g. a mandatory resolution screen) cannot be pushed from Virgo.
- Webhook secrets in a URL can end up in proxy logs; prefer the header form
  where your Jira supports it, and rotate the secret if it leaks.
