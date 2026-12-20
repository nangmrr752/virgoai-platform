import React, { useState, useEffect } from "react";
import { MessagesSquare, SquareKanban, Copy } from "lucide-react";

// Slack app + Jira sync configuration cards (Operations → Monitoring).
// Secrets are write-only: blank keeps the saved value, and the API only
// reports whether one is saved.
export function SlackJiraCards({ api }) {
  const [status, setStatus] = useState(null),
    [slack, setSlack] = useState({}),
    [jira, setJira] = useState({}),
    [busy, lock] = useState(false),
    [note, setNote] = useState(""),
    [error, warn] = useState(""),
    [copied, setCopied] = useState("");

  function apply(next) {
    setStatus(next);
    setSlack({
      enabled: next.slack.enabled,
      channel_id: next.slack.channel_id,
      channel_name: next.slack.channel_name,
    });
    setJira({
      enabled: next.jira.enabled,
      base_url: next.jira.base_url,
      email: next.jira.email,
      project_key: next.jira.project_key,
      issue_type: next.jira.issue_type,
      cloud: next.jira.cloud,
      auto_create_critical: next.jira.auto_create_critical,
      sync_comments: next.jira.sync_comments,
    });
  }
  async function load() {
    try {
      apply(await api("operations/integrations"));
    } catch (e) {
      warn(e.message);
    }
  }
  useEffect(() => {
    load();
  }, []);

  const set = (form, setForm) => (name) => (e) =>
    setForm({
      ...form,
      [name]: e.target.type === "checkbox" ? e.target.checked : e.target.value,
    });
  const setS = set(slack, setSlack),
    setJ = set(jira, setJira);

  async function act(run, done) {
    lock(true);
    warn("");
    setNote("");
    try {
      const result = await run();
      setNote(done(result));
      await load();
    } catch (e) {
      warn(e.message);
    } finally {
      lock(false);
    }
  }
  const copy = (label, text) => {
    navigator.clipboard?.writeText(text);
    setCopied(label);
  };
  if (!status && !error) return null;
  const admin = status?.admin;
  const endpoint = (label, url) =>
    url && (
      <div className="row wrap">
        <small>
          {label}: <code className="integration-url">{url}</code>
        </small>
        <button onClick={() => copy(label, url)}>
          <Copy size={14} /> {copied === label ? "Copied" : "Copy"}
        </button>
      </div>
    );

  return (
    <>
      <section className="card stack monitor-webhook">
        <div className="row wrap">
          <h2>
            <MessagesSquare /> Slack app
          </h2>
          {status && (
            <small className="right">
              {status.slack.configured
                ? "Connected" +
                  (status.slack.channel_name
                    ? " · " + status.slack.channel_name
                    : " · " + status.slack.channel_id)
                : status.slack.bot_token
                  ? "Saved · not enabled"
                  : "Not configured"}
            </small>
          )}
        </div>
        <p>
          Incident messages with Acknowledge, Assign to me and Resolve buttons
          in your Slack channel; updates thread under the first message, and{" "}
          <code>/virgo status</code>, <code>/virgo incidents</code> and{" "}
          <code>/virgo oncall</code> answer in Slack. Create a Slack app with
          the <code>chat:write</code>, <code>commands</code> and{" "}
          <code>users:read.email</code> scopes, then paste its bot token and
          signing secret here. See <code>docs/slack-jira.md</code>.
        </p>
        {error && <span role="alert">{error}</span>}
        {note && <small role="status">{note}</small>}
        {status && !status.encryption && (
          <small>
            Set SETTINGS_KEY on the server before saving tokens; they are
            stored encrypted and never shown again.
          </small>
        )}
        {admin ? (
          <>
            <div className="monitor-notify-grid">
              <label>
                Bot token
                <input
                  type="password"
                  autoComplete="off"
                  placeholder={status.slack.bot_token ? "Saved — leave blank to keep" : "xoxb-…"}
                  value={slack.bot_token || ""}
                  onChange={setS("bot_token")}
                />
              </label>
              <label>
                Signing secret
                <input
                  type="password"
                  autoComplete="off"
                  placeholder={status.slack.signing_secret ? "Saved — leave blank to keep" : "From Slack app → Basic Information"}
                  value={slack.signing_secret || ""}
                  onChange={setS("signing_secret")}
                />
              </label>
              <label>
                Channel ID
                <input
                  placeholder="C0123456789"
                  value={slack.channel_id || ""}
                  onChange={setS("channel_id")}
                />
              </label>
              <label>
                Channel name (display only)
                <input
                  placeholder="#incidents"
                  value={slack.channel_name || ""}
                  onChange={setS("channel_name")}
                />
              </label>
            </div>
            <div className="row wrap">
              <label>
                <input type="checkbox" checked={!!slack.enabled} onChange={setS("enabled")} />{" "}
                Enable Slack incident messages
              </label>
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  act(
                    () => api("operations/integrations/slack", slack),
                    () => "Slack settings saved.",
                  )
                }
              >
                Save Slack
              </button>
              <button
                disabled={busy || !status.slack.bot_token}
                onClick={() =>
                  act(
                    () => api("operations/integrations/slack/test", {}),
                    (r) =>
                      "Test message sent" +
                      (r.team ? " to " + r.team : "") +
                      ". Invite the bot to the channel if it does not appear.",
                  )
                }
              >
                Send test message
              </button>
            </div>
            {endpoint("Interactivity URL", status.slack.interactions_url)}
            {endpoint("Slash command URL", status.slack.commands_url)}
            <small>
              Send a test message once after saving: it confirms the token and
              channel, and teaches Virgo your Slack workspace ID so button
              clicks and commands route to this workspace.
            </small>
          </>
        ) : (
          status && <small>A workspace administrator manages the Slack app.</small>
        )}
      </section>

      <section className="card stack monitor-webhook">
        <div className="row wrap">
          <h2>
            <SquareKanban /> Jira sync
          </h2>
          {status && (
            <small className="right">
              {status.jira.configured
                ? "Connected · project " + status.jira.project_key
                : status.jira.api_token
                  ? "Saved · not enabled"
                  : "Not configured"}
            </small>
          )}
        </div>
        <p>
          Create a Jira issue from an incident (or automatically for critical
          ones), keep status in sync both ways, and mirror comments. Done in
          Jira resolves the incident; in-progress acknowledges it; moving back
          to to-do reopens it. See <code>docs/slack-jira.md</code>.
        </p>
        {admin ? (
          <>
            <div className="monitor-notify-grid">
              <label>
                Jira base URL
                <input
                  placeholder="https://your-team.atlassian.net"
                  value={jira.base_url || ""}
                  onChange={setJ("base_url")}
                />
              </label>
              <label>
                Account email
                <input
                  placeholder="virgo@example.org"
                  value={jira.email || ""}
                  onChange={setJ("email")}
                />
              </label>
              <label>
                API token
                <input
                  type="password"
                  autoComplete="off"
                  placeholder={status.jira.api_token ? "Saved — leave blank to keep" : "From id.atlassian.com → API tokens"}
                  value={jira.api_token || ""}
                  onChange={setJ("api_token")}
                />
              </label>
              <label>
                Project key
                <input
                  placeholder="OPS"
                  value={jira.project_key || ""}
                  onChange={setJ("project_key")}
                />
              </label>
              <label>
                Issue type
                <input
                  placeholder="Task"
                  value={jira.issue_type || ""}
                  onChange={setJ("issue_type")}
                />
              </label>
              <label>
                Webhook secret (you choose it)
                <input
                  type="password"
                  autoComplete="off"
                  placeholder={status.jira.webhook_secret ? "Saved — leave blank to keep" : "Long random string, also in the Jira webhook URL"}
                  value={jira.webhook_secret || ""}
                  onChange={setJ("webhook_secret")}
                />
              </label>
            </div>
            <div className="row wrap">
              <label>
                <input type="checkbox" checked={!!jira.enabled} onChange={setJ("enabled")} />{" "}
                Enable Jira sync
              </label>
              <label>
                <input type="checkbox" checked={jira.cloud !== false} onChange={setJ("cloud")} />{" "}
                Jira Cloud (off = Server/Data Center)
              </label>
              <label>
                <input type="checkbox" checked={!!jira.auto_create_critical} onChange={setJ("auto_create_critical")} />{" "}
                Auto-create issue for critical incidents
              </label>
              <label>
                <input type="checkbox" checked={!!jira.sync_comments} onChange={setJ("sync_comments")} />{" "}
                Mirror incident notes to Jira comments
              </label>
            </div>
            <div className="row wrap">
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  act(
                    () => api("operations/integrations/jira", jira),
                    () => "Jira settings saved.",
                  )
                }
              >
                Save Jira
              </button>
              <button
                disabled={busy || !status.jira.api_token}
                onClick={() =>
                  act(
                    () => api("operations/integrations/jira/test", {}),
                    (r) =>
                      "Jira connection ok" +
                      (r.user ? " as " + r.user : "") +
                      (r.project ? " · project " + r.project : "") +
                      ".",
                  )
                }
              >
                Test connection
              </button>
            </div>
            {endpoint("Jira webhook URL", status.jira.webhook_url)}
            <small>
              In Jira, add a webhook for issue updated / comment created
              pointing at the URL above with{" "}
              <code>&amp;secret=&lt;your webhook secret&gt;</code> appended (or
              send it as an <code>x-virgo-secret</code> header where your Jira
              supports webhook headers). Without a webhook, use “Sync now” on
              an incident.
            </small>
          </>
        ) : (
          status && <small>A workspace administrator manages Jira sync.</small>
        )}
      </section>
    </>
  );
}
