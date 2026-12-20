-- Slack app and Jira sync for incidents, per workspace. Non-secret choices
-- live in the config columns; the Slack bot token/signing secret and the
-- Jira API token/webhook secret are sealed with AES-256-GCM under
-- SETTINGS_KEY, the same scheme as workspace_notifications. Incident rows
-- remember their Slack thread (channel + message ts) and linked Jira issue
-- so updates thread, creation dedupes and status sync has a previous state.
create table workspace_integrations (
  team text primary key references teams(name),
  slack_config jsonb not null default '{}'::jsonb,
  slack_secrets text,
  slack_key_id text,
  jira_config jsonb not null default '{}'::jsonb,
  jira_secrets text,
  jira_key_id text,
  updated_by int references people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table security_incidents
  add column slack_channel text,
  add column slack_ts text,
  add column slack_permalink text,
  add column jira_key text,
  add column jira_url text,
  add column jira_status text,
  add column jira_status_category text,
  add column jira_synced_at timestamptz;
create unique index security_incidents_jira_key
  on security_incidents(team, jira_key)
  where jira_key is not null;

-- Jira comments already mirrored into the incident journal (including ones
-- Virgo pushed, so webhook/poll echoes dedupe instead of duplicating).
create table incident_jira_comments (
  incident_id bigint not null references security_incidents(id) on delete cascade,
  jira_comment_id text not null,
  created_at timestamptz not null default now(),
  primary key (incident_id, jira_comment_id)
);

-- External actors (an unmapped Slack user, a Jira commenter) have no Virgo
-- account; their journal entries carry a null author and name the actor in
-- the entry body. Readers left-join people accordingly.
alter table incident_journal alter column author drop not null;
