# Live validation

Virgo's integrations are proven at three levels. Do not claim a higher level than you ran.

| Level | What it proves | How |
|---|---|---|
| Contract tests | Parsers/payloads match recorded public API shapes (`scripts/fixtures/api-shapes.json`) | `cd platform && npm test` |
| Local live stubs | Real HTTP through the real code path (e.g. model-pool failover primary 500 → secondary 200) | `node scripts/validate-integrations.mjs --failover` |
| Live service | Your real Slack/Jira/ServiceNow/Splunk tenant accepts Virgo's requests | env vars below + the harness |

## Run against your own tenant

Credentials come from environment variables only and are never printed. Set just the ones you own:

```sh
VENDOR_CREDENTIAL_SLACK=xoxb-... SLACK_CHANNEL=C0123456789 \
JIRA_BASE_URL=https://you.atlassian.net JIRA_EMAIL=you@example.org JIRA_API_TOKEN=... JIRA_PROJECT=OPS \
SERVICENOW_ARTICLE_URL=https://you.service-now.com/api/now/table/kb_knowledge/<sys_id> SERVICENOW_TOKEN=... \
SPLUNK_BASE_URL=https://splunk.example.org:8089 SPLUNK_TOKEN=... SPLUNK_INDEX=main \
node scripts/validate-integrations.mjs
```

Add `--post` to also send one Slack test message. The harness never creates Jira issues or writes to ServiceNow/Splunk. Exit code 0 means every configured check passed.

## Honest limits (2026-12-22)

- Slack/Jira: end-to-end proven against local stubs; **not yet** against a live workspace/tenant — run the harness with your credentials to close this.
- ServiceNow/Splunk: contract-tested against recorded shapes; live tenant unproven.
- Model-pool failover: proven live against two local stub model servers (primary HTTP 500 → secondary HTTP 200, both attempts audited). Real provider failover depends on that provider's error behaviour.
- Prometheus/Alertmanager and Kubernetes (k3s) were validated live earlier; see the release notes.
