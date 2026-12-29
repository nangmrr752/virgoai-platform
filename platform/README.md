# Virgo AI v2 · Self-hosted alpha

Each installation serves one organization per PostgreSQL database. Use a fresh database and test data for evaluation.

## Start with Docker Compose

Run from this directory with Docker Compose v2+, OpenSSL and an existing OpenAI-compatible inference server. Ollama and vLLM expose compatible endpoints when configured appropriately. Install a chat model there first.

```sh
umask 077
test -e .env || printf 'DB_PASSWORD=%s\nSETUP_KEY=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env
docker compose up -d --build
```

1. Open http://localhost:3080 on the Docker host. Use the exact origin, including port.
2. Enter SETUP_KEY from your private .env, organization name, exact model ID and owner credentials. Only the first setup succeeds.
3. Under Admin, discover models and assign optional module overrides. Empty overrides use the Chat route. Add a separate member account to verify permissions.
4. Stop with `docker compose down`. The PostgreSQL volume persists. Back up the database before updates.

The app calls MODEL_URL (default http://host.docker.internal:11434/v1) from **inside** the container. Host loopback may be unreachable on Linux. Use a private inference endpoint reachable from the Docker network. Set MODEL_KEY if required. Only use a trusted endpoint. Prompts, selected documents and six prior turns can be sent there. No automatic provider fallback. Enforce offline operation with network egress policies. The initial image build needs network access.

Use an HTTPS reverse proxy for remote access. Set ORIGIN to the exact external URL without a trailing slash and forward the Origin header. Set TRUST_PROXY=true only when the app is reachable exclusively through a trusted reverse proxy that sanitizes forwarded headers; otherwise leave it false. Sign-in requests are rate-limited independently by source IP and account. PORT changes the host port only. Recreate containers after configuration changes. Never expose PostgreSQL or the model API publicly.

## Access

- Members have Chat, shared Knowledge, Bots and published Agents. Published instructions and documents are readable by their author and the selected audience. Existing content defaults to everyone in General. Never include credentials.
- Builders add Studio, private sequential workflows, agent creation and publishing. Developers also have Coder. Analysts add Security to member permissions.
- Admins have all modules and organization-wide activity counts. Other dashboards are personal. Conversations remain scoped to each user. Role changes revoke sessions. Disabled accounts cannot sign in.
- For optional OIDC, set OIDC_ISSUER (HTTPS), OIDC_CLIENT and OIDC_SECRET. Register ORIGIN/api/callback and include a verified email claim in the ID token. Create the corresponding account without a password. The first login binds issuer and subject. LDAP/AD requires a separately managed identity broker such as Keycloak. Keep the local administrator for recovery.

## Feature boundaries

Chat streams Markdown, saves threads and retrieves up to five passages from selected or accessible documents. Coder reviews submitted code. Security provides scheduled read-only Kubernetes and Elasticsearch ingestion, deduplicated events, severity-based incident grouping, evidence timelines, AI-generated triage and administrator approval records, alongside the original manual log-analysis workflow. Coder also provides a local JavaScript scratchpad. Studio chains up to five conditional prompts. Legacy workflows separated by a line containing three hyphens still run. Each stage receives the original input and previous output. Bots run a single shared instruction. Agents provide workspace-scoped specialist instructions, bounded tool calls, private per-user memory, run history and optional one-level delegation. Tool permissions are checked again for each user at execution time. The dashboard counts seven days of recorded actions including failures. The admin activity view is a recent change list.

Before production, validate SSO with the target identity provider, provision least-privilege database credentials, manage secrets, implement backup and restore drills, abuse controls, retention, external audit forwarding and operational monitoring. Stored prompts and documents are plaintext in PostgreSQL. The audit table rejects normal application UPDATE and DELETE operations through a database trigger, but a database owner or superuser can still alter or remove it; forward audit events to a separately controlled system for tamper resistance. Startup applies a checksum-verified baseline and ordered transactional SQL migrations under a PostgreSQL advisory lock. There is no shared tenancy. Use forward-only schema changes and tested database restores rather than assuming automatic rollback.

## Usage budgets and audit

Administrators can open **Admin → Usage** to review the current database-calendar-month token totals by workspace and model, and set a monthly workspace budget. A budget of `0` means unlimited. New model requests reserve a conservative token estimate under a PostgreSQL transaction and per-workspace advisory lock before inference; active reservations prevent concurrent requests from overspending the configured estimate. Reservations expire after ten minutes and are released when a request finishes.

The platform sends `MAX_RESPONSE_TOKENS` (default `2048`, capped at `16384`) to the OpenAI-compatible chat endpoint as `max_tokens`. Token counts are marked estimated by default. Set `MODEL_USAGE_STREAM=true` only when your inference server supports OpenAI-compatible streaming usage metadata (`stream_options.include_usage`). When valid provider usage fields are returned, Virgo records those values; otherwise it records a conservative byte-based estimate. This estimate is not the model tokenizer and is particularly approximate for multilingual text, including Khmer. A token budget is therefore an admission-control estimate, not a guaranteed billing ceiling.

The **Admin → Audit** view lists recent activity and exports up to 5,000 events for 7, 30 or 90 days as CSV. Audit events intentionally omit prompts, responses and credentials. The PostgreSQL trigger rejects normal row updates and deletes, but does not protect against a privileged database owner; export or forward audit events to a separately administered system for stronger retention.

For Docker Compose, the optional settings are:

```dotenv
MAX_RESPONSE_TOKENS=2048
MODEL_USAGE_STREAM=false
```

For Kubernetes, add the same variables to the `virgo-config` Secret when needed. If usage streaming is enabled, validate that your chosen model server actually returns a usage frame before relying on provider-reported totals.

## Knowledge review and evaluation

Use **Knowledge → Library** to organize documents by collection, such as IT support or DevOps. Collections are filters. Workspace membership, audience and expiry determine access.

For optional independent publication review, start with a private document or edit a published one. Under **Manage**, choose a shared audience and select **Submit for review**. Workspace administrators can read the proposal. A different administrator approves or rejects it under **Reviews**. The author can withdraw it. The current version remains in use while review is pending. Re-index approved changes for semantic search. Direct publishing remains available outside this flow. Connected documents are managed through their sync source.

**Test retrieval** runs Chat’s search without generating an answer. It ranks up to five passages from accessible sources, with optional embedding search. The term count measures keyword overlap, not factual confidence. **My answers** lets each user rate their last 20 cited Chat answers. Ratings stay with the original turns and are deleted with the conversation.

## AI agents

Open **Agents** to run published workspace specialists. Members can run agents visible to their workspace and audience. Users with Studio access can create and manage agents. Agent definitions select an administrator-configured chat model, instructions, audience, a maximum of four tool rounds, and a bounded list of tools.

**Agents → Workforce** shows up to 60 active and recent tasks, with active runs first. Expand a task to see its delegation timeline. Leave the shared title blank for a private run. Adding a title makes it visible to workspace members who can access that agent, along with run identifiers, status, dates and the delegation steps they can access. Keep sensitive details out of titles. The board excludes prompts, answers and tool arguments. Authorized approvers can separately review tool arguments.

To create a team, first publish specialists in the agent library. Choose a Workforce template, select named specialists and save the supervisor. Templates request approval for each tool call by default. Delegation is one level deep and depends on model tool calling.

Agent budgets apply separately to each run, including each specialist. Zero disables a limit. The output limit reduces the remaining generation allowance across tool rounds and approval pauses. USD budgets require configured workspace rates. Virgo estimates the next input before calling the model and checks actual or estimated usage afterward. This is a spending guardrail, not a billing guarantee. Tool fees and delegate costs are outside the supervisor's own limit.

The first tool set is read-only except for personal agent memory:
- `knowledge.search` retrieves only documents visible to the requesting user in the same workspace.
- `security.kubernetes_events` and `security.elasticsearch_logs` read the configured General-workspace feeds and require Security access.
- `coder.repository_read` reads only paths configured for the requesting user's Coder project.
- `memory.search` and `memory.remember` operate on personal memory for that agent and user. Passwords, tokens and common credential patterns are rejected. Users can inspect or clear their own memory.
- `agents.delegate` may be enabled per agent. It can invoke one other active agent visible to the same user; the child run cannot delegate again.

Runs are queued in PostgreSQL and worked on in the background by the API process (`AGENT_WORKERS` parallel runs, 4 by default, at most one active run per user). The worker saves progress after every model reply and tool result, so a run interrupted by a restart continues afterwards. A run interrupted during a tool call fails instead, so the call is never repeated. The run panel waits up to 30 seconds for an answer, then keeps following the run, and users can cancel their own unfinished runs. See the [design](../docs/design/agent-queues.md).

Some tool calls need a person's approval before they run: calls to MCP tools that can change data, unless an administrator selected **Allow without human review**, and every tool call of an agent with **Require approval for every tool call**. The run pauses and shows the tool and its arguments; the person who started the run approves or denies it in the run panel or in the list on the Agents page. Administrators can also decide MCP tool calls in their workspace. A denied call is reported to the model as an error. Pending approvals expire after 24 hours, which fails the run. Delegated child runs can't wait, so their calls that need approval are not made.

Each execution creates a persistent run record with status, model, input/output token counts, estimate flag and tool trace. Users can only view their own runs and personal memories, including when the agent is shared with the workspace. Agent tool outputs are treated as untrusted data. The platform does not give agents shell execution, arbitrary HTTP access, repository writes or Kubernetes mutation through this tool set.

Agent instructions, prompts, answers, run traces and personal memories are stored in PostgreSQL in plaintext, just like other platform content. Restrict database access and backups, avoid secrets and sensitive personal information, and use synthetic data while evaluating. A tool failure is returned to the model as a bounded error result; verify important conclusions and actions independently.

## DevOps security operations

The Security workspace now includes an incident operations dashboard in addition to the original manual analysis interface. When `KUBE_EVENTS_URL` and/or `ELASTIC_LOGS_URL` are configured, the API performs an initial synchronization shortly after startup and polls every 60 seconds. A General-workspace administrator can also request a manual synchronization. PostgreSQL advisory locking prevents overlapping pollers when more than one API instance is running.

The feeds must be private HTTPS endpoints with read-only access. Redirects are rejected, responses are limited to 2 MB, and at most 100 records per source are processed on each poll. The structured importer stores a bounded set of fields and masks common credential patterns before persistence. Redaction is heuristic, not a guarantee; keep upstream permissions narrow and do not send sensitive logs during alpha evaluation.

Events are fingerprinted to suppress duplicate records. High- and critical-severity events are grouped into active incidents using normalized source and message signatures. Severity classification uses deterministic keyword rules and should be reviewed against your own log conventions. Incident events and records are retained in PostgreSQL until your administrators implement a retention policy.

An authorized Security user can ask the configured Security model (or the Chat model fallback) to generate an evidence-based triage recommendation. The request includes a bounded set of incident events and is counted against the workspace token budget. Triage stores its summary, likely cause, recommendation, confidence and validated evidence event IDs. Administrators can approve or reject the recommendation, and can resolve or reopen an incident. **Approval is a governance record only: this workflow does not run commands, change Kubernetes resources, modify deployments or execute remediation.**

This is an early incident workflow, not a full SIEM or durable event pipeline. It does not yet provide alert routing, external SIEM export, retention automation, incident assignment/SLA management, or remediation execution. Security events, incident details and AI triage are stored in PostgreSQL; protect the database and backups accordingly. The feed poller runs in the API process. The current Helm chart remains a single-replica deployment, although the advisory lock avoids duplicate polling if temporarily scaled.

## Tests

With Node 22.23+ or 24, run `npm ci` and `npm run build`. Set TEST_DATABASE_URL to a dedicated disposable PostgreSQL database and run `npm test`. The suite creates and drops a random schema and uses a simulated streaming model. Without this variable the integration test is skipped.

For a fresh disposable Compose stack with Python Playwright and Chromium, export ORIGIN and SETUP_KEY and run `python3 smoke.py`. Optionally set CHROME to the Chromium executable. This creates a test administrator using the setup key as its password. Never run on a real installation.

## Remaining work

- Multi-workspace membership, groups, granular resource policies, SCIM provisioning and direct LDAP.
- Per-user quotas, GPU management and verified local Khmer speech services.
- Indexed multilingual retrieval, citations, OCR and source synchronization.
- Isolated repository runners, multi-file transactions, pull requests and merge.
- Parallel model branches and external bot channels.
- Alert routing, SIEM export, retention automation, incident assignment/SLA management and approved remediation execution.
- Cluster acceptance tests, external audit forwarding, full accessibility and device testing.

## Optional speech

Configure VOICE_URL with a private OpenAI-compatible base URL ending in /v1. Set VOICE_KEY separately if required. STT_MODEL enables microphone dictation via /audio/transcriptions. TTS_MODEL enables /audio/speech for responses up to 4,096 characters. TTS_VOICE defaults to alloy. Use a supported voice ID for your service. The browser needs HTTPS or localhost, microphone permission and a supported MediaRecorder audio type (WebM, MP4 or Ogg). Recordings stop after 30 seconds. The app sends audio to the configured service and places the transcript in the draft for review. Audio is not written to PostgreSQL. Set STT_LANGUAGE=km when your transcription server supports Khmer. With both speech models enabled, Start voice chat records and sends each spoken turn automatically after a pause, then queues speech in segments as text arrives, up to 4,096 response characters. Stop ends the session. The microphone is muted during responses. Test on the intended browser before use.

## Roadmap preview

This alpha covers the features below. See the [roadmap](../ROADMAP.md) for outstanding work and the [changelog](../CHANGELOG.md) for release notes.

| Area | Available in this build | Still outstanding |
| --- | --- | --- |
| Chat and models | Recent title search, rename, favorites, folders, prompt reuse, Markdown, model selector, admin probe | Comparison, queue, GPU management |
| Knowledge | Browser extraction for text PDFs and DOCX, lexical ranking, optional pgvector search, source section labels | OCR, synchronization |
| Access | Role audience for documents and bots, optional OIDC group mapping and first-login provisioning | Multi-workspace membership, SCIM, direct LDAP |
| Coder | Local JavaScript tests, scoped file edits, executor builds and static screenshots | Multi-file transactions, PRs and merge |
| Security | Scheduled read-only Kubernetes/Elasticsearch ingestion, deduplicated events, incident grouping, evidence timelines, AI triage and administrator approval records | Alert routing, SIEM export, retention automation, SLA management and approved remediation execution |
| Studio, Bots and Agents | Conditional prompt workflows, published assistants, specialist agent definitions, bounded tools, personal memory, run history and one-level delegation, durable agent queue, tool-call approval | Branching canvas, external channels |
| Voice | Silence-triggered turn taking, configurable transcription language | Duplex streaming, verified Khmer model quality |
| Analytics | 7/30/90-day activity reports, module filters, monthly workspace token budgets, model usage and audit CSV export | Exact tokenization without provider usage metadata, external audit forwarding |
| Operations | Checksummed migrations, scheduled Kubernetes backups, encrypted S3 exports, restore drills, hardened Docker/Compose runtime, configurable Helm probes and TLS ingress, desktop/mobile browser CI | External audit forwarding |

### Data and access

- In Admin, test the default chat model and configure additional comma-separated IDs. Model selection applies to the next turn. The history panel lists the most recent 250 threads, plus every thread filed in a personal folder, with favorites first.
- Select **Search shared knowledge** in Chat for keyword-based retrieval from the latest 100 visible documents. A specific selection restricts retrieval to one document. Labels identify supplied excerpts, not verified model claims. Restrict access before publishing. Removing access cannot remove information already quoted in saved conversations.
- File extraction runs in the browser. Attachments become editable text and are stored with submitted messages. Only process trusted files up to 5 MB and 100 PDF pages. Review before sending or publishing.
- The role audience is an exact match plus the author. Administrator status does not implicitly grant access to another role's documents. Use OIDC_GROUP to require an exact value in the ID token's groups array at sign-in. OIDC_SCOPE can add a broker-specific group scope to openid email. Configure LDAP at the identity broker. The group check does not revoke already active sessions.
- Static Coder previews strip unsupported markup, scripts and network resources. They are approximations of layout and do not execute applications.

### Optional fixed integrations

Set the following in the private Compose environment. Use a private HTTPS endpoint and optional read-only bearer token for each. Redeploy after changes.

| URL variable | Token variable | Expected GET response |
| --- | --- | --- |
| REPO_FILE_URL | REPO_FILE_TOKEN | Raw source text for a single approved file |
| KUBE_EVENTS_URL | KUBE_EVENTS_TOKEN | Namespaced event list with an items array |
| ELASTIC_LOGS_URL | ELASTIC_LOGS_TOKEN | Limited search results with hits.hits containing _source.message |

The configured data is visible to all users of the corresponding module. Restrict the upstream account to approved data. No custom client queries or redirects. Responses are limited to two million characters, then up to 100 log records and 30,000 draft characters. Simple credential masking is incomplete. Inspect and redact the imported draft before sending it to a model.

### MCP servers (preview)

In **Admin → Integrations**, administrators can register remote [Model Context Protocol](https://modelcontextprotocol.io) servers that use the Streamable HTTP transport, and list the tools each one offers. Use HTTPS, or HTTP only on `localhost`. For a bearer token, set a private environment variable whose name starts with `MCP_TOKEN_`, such as `MCP_TOKEN_TICKETS`, and enter only that name in Admin. Discovered tools are stored unapproved and pinned by hash. Approve a tool and mark it read only or able to change data; agent builders can then select it under **Allowed tools**. Agents call tools that change data only after a person approves each call, unless you also select **Allow without human review**. A tool whose description or inputs change on the server loses its approval at the next discovery. Each agent call to an MCP tool is audited without its arguments or result. In **Chat**, users can turn on approved tools under Chat settings; Chat offers only tools that need no per-call review, and shows which tools each answer used. You can set a **daily limit per workspace** for each tool, see its calls, failures and average time over the last 24 hours, and run a **test call** with your own arguments; a test call really runs the tool, is audited, and does not count toward limits. See the [design](../docs/design/mcp-tools.md).

### Kubernetes and recovery

Build and publish the platform Dockerfile to your own registry. Provision an external PostgreSQL database and a Kubernetes Secret named virgo-config containing DATABASE_URL, SETUP_KEY, SETTINGS_KEY, ORIGIN and MODEL_URL, plus optional environment variables above. Leave PORT unset. Use a dedicated namespace.

```sh
helm lint helm
helm template virgo helm --set-string image="$IMAGE"
helm upgrade --install virgo helm --set-string image="$IMAGE" --wait
```

Set IMAGE to a pinned image reference. The chart exposes an internal Service on port 80. Provide HTTPS ingress and egress policy separately. The chart defaults to one replica and supports rolling updates. Probes use /health/live and /health/ready. Readiness checks PostgreSQL, not model availability.

For Compose, run `./backup.sh /path/to/private-backups` from this directory. The helper excludes active sessions and login challenges. Encrypt and protect archives, copy them off-host, and test restoration with `RESTORE_DATABASE_URL` and `CONFIRM_EMPTY_DATABASE=YES ./restore.sh /path/to/archive.dump` against a newly created empty test database. The restore helper uses a single transaction and does not drop existing objects.

For Kubernetes, the chart includes an opt-in PostgreSQL backup CronJob. Set `backup.enabled=true`, configure a persistent volume size and schedule, and ensure the `virgo-config` Secret contains `DATABASE_URL`. By default dumps stay on the PVC. For encrypted S3 copies and recovery tests, configure the optional tools image and separate upload and recovery Secrets. See the [production runbook](../docs/production-runbook.md).

### Production runtime settings

The application image includes the Chat API, agent runtime, DevOps Security runtime and checksummed database migration runner. It runs as the non-root `node` user, has a read-only root filesystem, and exposes Docker health checks. The Compose application also uses a read-only filesystem, dropped Linux capabilities, no-new-privileges, a bounded `/tmp` filesystem, bounded logs and a 190-second stop grace period. PostgreSQL connection pooling defaults to 20 clients; set `PG_POOL_MAX` in the private environment to tune it for the database connection limit. The API exposes `/health/live` and `/health/ready`; readiness checks PostgreSQL but intentionally does not depend on model server availability.

The Helm chart supports `imagePullSecrets`, pod annotations, node selectors, tolerations and affinity. Optional ingress can be enabled with `ingress.enabled=true`, and configured with `ingress.className`, `ingress.hosts`, `ingress.annotations` and `ingress.tls`. The TLS Secret must already exist in the release namespace. For example:

```yaml
ingress:
  enabled: true
  className: nginx
  hosts:
    - host: ai.example.org
      paths:
        - path: /
          pathType: Prefix
  tls:
    - hosts:
        - ai.example.org
      secretName: virgo-ai-tls
```

Set `replicas` to the desired API count. Use the same PostgreSQL primary and settings across replicas. Each user can stream one chat request at a time. `INFERENCE_CAPACITY` is the global chat limit (positive integer, default 8). Leases renew every 20 seconds and expire after 60 seconds. Sign-in windows allow 10 attempts per account and 60 per IP in 60 seconds. Successful login clears the account counter. PostgreSQL crash recovery or failover can clear both unlogged tables.

`AGENT_WORKERS` and `PG_POOL_MAX` apply per replica. Read the rollout instructions before scaling. Use the scheduled backup CronJob, off-cluster encrypted backup replication and the restore steps in [the production runbook](../docs/production-runbook.md).

### Two-step sign-in

People turn on two-step sign-in from their account (click your email in the sidebar) with any TOTP authenticator app (SHA-1, 6 digits, 30 seconds) and receive ten one-time recovery codes; only their SHA-256 hashes are stored. After a correct password, sign-in asks for a code: a ticket lasts five minutes and allows five tries, sign-in rate limits still apply, and each code works once. TOTP secrets are encrypted under `SETTINGS_KEY`, which must be set. Admin › Two-step › Authenticator app sets the policy: `off`, `admins`, `everyone` or `selected roles`. When required, a password account without two-step sign-in can only set it up, and cannot turn it off. Administrators can reset it for another person from Admin › People, which signs that person out. SSO accounts are not affected: configure MFA in your identity provider. Turning it on signs out your other sessions.

### Email (SMTP)

Admin › Notifications › Email (SMTP) takes a host, port, security (`starttls` for port 587, `tls` for 465, `none` only for a trusted internal relay), optional username and password (encrypted under `SETTINGS_KEY`), a From address and notification recipients. **Test** emails the administrator who clicks it. Recipients get the notifications ticked for email; whoever owns a Studio automation is emailed when one of its runs awaits approval, and that email goes to nobody else. Messages have a plain-text and an escaped HTML part with an "Open in Virgo" link, and deliveries appear under Recent deliveries.

### Duo Security

In Duo Admin, create a **Web SDK** application for sign-in and an **Auth API** application for approvals, then enter their keys in Admin › Two-step › Duo Security. With "Require Duo at sign-in", password accounts are sent to the Duo Universal Prompt after their password and return to `ORIGIN/api/signin/duo/callback`; people who also use an authenticator app can choose either. Virgo checks Duo's health first and verifies the signed result, nonce, user and one-time state; if Duo cannot be reached, sign-in stops. With "Confirm approvals with Duo Push", approving an agent tool call, AI triage or Studio run sends a push to the approver's phone and is only recorded when Duo answers allow. Rejecting needs no push. The Duo username is the email address or its local part. `DUO_TEST_BASE` exists only for automated tests; never set it in production. SSO accounts are not affected.

### Admin settings and secret storage

Admin › Providers, Sign-in, Two-step, Notifications, Source control and Connectors store integration settings in PostgreSQL. Secret fields (passwords, tokens, API keys, Teams webhook URLs) are encrypted with AES-256-GCM, bound to their entry, under `SETTINGS_KEY`: 32 bytes as 64 hex characters or base64, for example `openssl rand -hex 32`. Keep the key outside the database and its backups, and back it up separately: without it, saved secrets cannot be read and must be entered again. Without `SETTINGS_KEY`, settings without secrets still save. Secrets are write-only: the API reports only that a value is saved, and the audit log records which fields changed, never their values. Webhook test messages carry `X-Virgo-Signature: sha256=<HMAC of the body>` when a signing secret is set. Webhook, Teams and Telegram destinations receive agent tool approvals, new high and critical incidents and AI triage awaiting approval; choose which per destination. A dispatcher checks every `NOTIFY_INTERVAL_MS` (default 15000) and claims each item once in `notification_log`, so replicas never send duplicates. Items older than an hour are not announced. Messages contain the title, workspace and a link, never tool arguments or raw log text. Webhook bodies are JSON with `event` (`approval.requested`, `incident.created`, `triage.awaiting_approval`, `ticket.created`, `ticket.updated`, `ticket.overdue` or `virgo.test`), `title`, `text`, `url`, `data` and `sent`. Entries marked Stored are validated and kept for upcoming runtime support; entries marked Live are used now.

## Optional capabilities

### Semantic retrieval

The default deployment continues to use keyword search. For a **fresh** PostgreSQL 17 installation with pgvector, add EMBEDDING_MODEL to the private .env file. Use the exact embedding model ID available at MODEL_URL. The service calls its OpenAI-compatible /embeddings endpoint with MODEL_KEY. Both the document passages and search query go to this configured endpoint. Use a trusted local endpoint for private content.

```sh
docker compose -f compose.yaml -f compose.vector.yaml up -d --build
```

Keep using both files for that installation, including for backups via COMPOSE_FILE. For an existing database, back up first and enable the vector extension on a compatible server before setting EMBEDDING_MODEL. Avoid switching a running database between Alpine and Debian images on an existing volume. Use a tested logical restore into a fresh volume. The database must have the vector extension or permission to create it.

1. Publish a document in Knowledge and expand it. The author with Studio access or an administrator with access to the document can choose **Index for semantic search**.
2. In Chat select **Semantic search · indexed documents**. Only indexed passages for the configured model and the current account's audience qualify. The top five cosine matches with similarity above 0.2 are supplied. Empty results do not fall back to unrelated text.
3. Reindex after changing the embedding model. Use unique model IDs for distinct versions. Deleting a document cascades to its vectors. The current implementation uses exact cosine search, suitable for smaller collections.

Run the integration suite against a disposable pgvector database using TEST_DATABASE_URL and TEST_VECTOR=1. The suite uses deterministic embedding fixtures to check plumbing and authorization, not retrieval quality.

### Directory-managed roles

Leave OIDC_ROLE_RULES empty to keep manual SSO provisioning. For a trusted issuer returning a verified email and a groups array in the ID token, configure ordered rules in .env. Configure the identity broker to send only administrator-controlled groups.

```dotenv
OIDC_ROLE_RULES='[{"group":"Engineering","role":"developer"},{"group":"Staff","role":"member"}]'
OIDC_JIT=false
```

At sign-in the first exact group match sets the role of an eligible passwordless account. Valid mapped roles are member, analyst, builder and developer. Unmatched users cannot sign in when rules are configured. Any existing OIDC_GROUP requirement also applies. Local and disabled accounts cannot be claimed. Administrators cannot be assigned through mapping and passwordless administrators cannot sign in through mapped mode. Keep a local administrator. Set OIDC_JIT=true only when mapped users should be created automatically after organization setup. Removing group membership does not terminate existing sessions. Disable an account in Admin for immediate session revocation.

### Conditional prompts

In Studio open Manage and add steps. A blank condition always uses the primary instruction. A condition compares text case-insensitively against the user input for step one and the previous model response for later steps. Fill in both the matching and Otherwise instructions. Each step executes one instruction. Only the final response is saved.

### Coder scratchpad

Open JavaScript test runner. Enter synchronous JavaScript and assertions such as `test("sum", add(2,3) === 5)`. Run tests starts a fresh QuickJS WebAssembly context inside a dedicated browser worker. There are no browser APIs, imports or filesystem bindings in that context. The engine limits its heap to 16 MiB and interrupts long-running code after roughly 1.5 seconds. A separate eight-second watchdog covers initialization. Prepare review copies a bounded draft into the composer for inspection before sending. Scratchpad edits are temporary. These results are intended for interactive debugging, not as trusted CI evidence.

## Workspace and project configuration

### Team boundaries

Admin → People & access can create named workspaces and choose one when creating an account. Each account belongs to one team. Existing accounts and automatically provisioned OIDC accounts join General. Pre-create passwordless SSO accounts for other teams. Team membership is fixed to preserve the ownership boundary for existing documents. Documents, search results, bots and dashboard activity are scoped to the team. Role audiences further narrow visibility. Personal threads and Studio workflows remain private.

Account administration, admin change history, model routing, the inference server and voice settings remain organization-wide. Only grant admin to trusted organization administrators. Legacy raw file and log feeds are limited to General. Deploy separate installations for mutually untrusted organizations.

### Coder project

Set these optional variables in the private environment file. Configure an existing feature branch, the team allowed to use it and a comma-separated list of existing text files.

```dotenv
PROJECT_TEAM=Engineering
PROJECT_PROVIDER=github
PROJECT_NAME=example/project
PROJECT_BRANCH=virgo/review
PROJECT_FILES=src/app.js,index.html
PROJECT_WRITE=false
```

Set PROJECT_TOKEN privately, with minimal repository access. The executor additionally requires a provider-qualified exact allowlist entry such as `github:example/project` in `CODER_ALLOWED_REPOS`, plus the branch prefix `virgo/` by default. GitLab uses PROJECT_PROVIDER=gitlab. Default API roots are GitHub and GitLab cloud. PROJECT_API can point to a trusted HTTPS API root. The separate executor must clone the same project from the same provider. Its GitHub backend uses github.com. For self-hosted GitLab, configure CODER_GITLAB_URL on the executor.

Developers and administrators in the assigned team can open one configured UTF-8 file at a time, edit up to 100 KB and prepare a review draft. Edits are temporary. Commit requires PROJECT_WRITE=true and a message. The server accepts only configured paths on a fixed virgo/ branch and includes the provider's original revision with the update. Changes can trigger provider CI. Enforce branch protections and CI policy at the provider. Tests and previews are optional and do not gate writes.

For test, build and screenshot actions, set CODER_EXECUTOR_URL and CODER_EXECUTOR_TOKEN to the private executor service and its shared secret. See [executor setup](../coder-executor/README.md). Never mount the Docker socket in the platform service. Builds use the repository Dockerfile with the proposed file overlaid and do not push images (publishing needs `CODER_DOCKER_PUSH_ENABLED=1` on the executor). Build jobs also require `CODER_ALLOWED_REGISTRIES` on the executor (include `docker.io` for this flow), a digest-pinned Dockerfile base image, and that image pre-pulled on the executor daemon — the executor never pulls. Only enable for trusted teams and projects on dedicated workers. Static screenshots use the selected HTML text alone, without adjacent assets or application JavaScript.

### Runtime and voice

- OLLAMA_URL is the native server root without /v1. OLLAMA_KEY is optional. Admin → Models → Refresh runtime lists installed models, loaded state and reported GPU memory. Loading requests ten minutes of residency. Unloading may affect other users.
- Set OLLAMA_MANAGE=true only for a trusted server where administrators may install and remove models. Management is off by default. Pulls use registry names such as gemma3:4b, respect the deployment allowlist and may require several GB. Removal checks the installed digest, loaded state, organization model choices, embedding model, active agents and configured provider routes. Check independent clients before deleting. These checks cannot lock other clients on a shared server.
- Benchmark sends a fixed counting task to the private Ollama server, with a 64-token output limit. It applies workspace model policy and records token usage. Generation speed uses output tokens divided by generation time. Total time includes model loading and the network round trip.
- In Admin → Models, scan an enabled provider to compare its model IDs against assignments. P50 and P95 summarize actual workspace requests across providers over the last 24 hours. Scanning does not activate a route. For vLLM, change the served models on the inference server.
- GPU_METRICS_URL accepts a private HTTPS DCGM exporter metrics endpoint. The dashboard shows GPU utilization, framebuffer usage and temperature when exported. Refresh manually.
- Chat voice language supports the configured server default, automatic detection, English and Khmer. Set TTS_VOICE_EN and TTS_VOICE_KM to valid IDs on your speech service. Both fall back to TTS_VOICE. Khmer quality depends on your speech models. Playback starts when enough text has arrived. Recording pauses during replies.
- In Studio drag a step by its header to reorder it, or use the up and down controls for touch or keyboard input. Conditions still execute in the displayed order.

### Studio canvas

In Studio choose **Manage → New workflow**. Select a model card to edit its
instruction, add another step, or duplicate the selected one. Drag cards to
change execution order or use the arrow buttons on touch screens. Scroll the
board horizontally and zoom out for an overview. Each condition matches
case-insensitive text in the input or previous output. Yes and No select
different instructions and both continue to the next step. A workflow has up
to five steps. Save it privately, expand its entry and choose **Use workflow**
to supply an input. **Edit a copy** preserves the original.

### Prometheus

The API listens separately on `METRICS_PORT` (9464 by default, 0 disables
the listener outside Helm). Restrict network access to trusted scrapers.
See [monitoring](../docs/production-runbook.md#monitoring) before enabling
Prometheus Operator resources.

### Advanced Studio workflows

Open **Studio → Manage → Advanced canvas** to start with a branching review
or select a blank canvas, knowledge lookup or iterative refinement template.
The simple editor remains available under **New workflow**.

Drag nodes and connect an output to a target. On small screens use **Add node**
and the inspector's destination selectors. The blue condition port is Yes,
orange is No. Output paths can merge. All nodes must be reachable from one
input and every path must finish at a model. A run follows one path. Graphs
allow up to 16 nodes and eight model calls per path. Use the repeat control
for one to three model passes. Cycles are rejected.

- **Input** starts with the message. **Condition** checks the latest value for
  a case-insensitive substring.
- **Variable** stores a named string. Reference it with `{{name}}`.
  `{{input}}` is the original message, `{{last}}` is the latest model,
  knowledge or HTTP result, and `{{iteration}}` is the model pass number.
  Interpolated values are limited to 4,000 characters each and expanded
  instructions to 12,000. Define variables on each path that needs them.
- **Knowledge** searches the current user's readable team documents by
  keyword. Use `{{last}}` in the next model instruction to include matches.
- **HTTP GET** reads one fixed HTTPS URL. Administrators can set
  `STUDIO_HTTP_SOURCES='{"status":"https://status.example.org/summary.json"}'`
  on every API replica. Leave it unset to disable HTTP nodes. All Studio
  users can read these sources. Only configure data suitable for that audience
  and the configured model provider. No prompt, credentials or dynamic URL
  parameters are added. Redirects are refused. Responses are limited to
  16 KiB and eight seconds.

Save the workflow, expand its entry and choose **Use workflow** to run it.
The execution strip shows visited nodes and decisions as they run. Only the
terminal model reply is streamed to the conversation. Reopen the canvas to
edit or load an older version. Saving a restored version creates a new
revision. A conflicting save is rejected. Deleting a workflow also deletes
its revisions. Migration 0009 adds the revision counter and private history.

### Studio automations

In **Studio → Manage → Automations**, choose a saved private workflow, a
default input and optionally a second saved workflow. The second workflow
receives the first answer as its input (up to 32,000 characters). With
approval enabled, open a pending run to review its input and approve or
reject it. For two stages the checkpoint occurs between them. Approval
belongs to the workflow owner unless independent Studio review is enabled.

Choose manual, hourly, six-hour, daily or weekly runs. The first scheduled
run occurs one interval after configuration. One run per automation can
be active, including pending reviews. Overlapping ticks are skipped.
Pause prevents new starts. A running stage can finish. Replacing a
configuration revokes its webhook. After changing a workflow, replace
the automation to bind the new revision. Deleting a referenced workflow
removes the automation and run history. Conversation turns are separate.

#### Pause, cancellation and recovery

Pause stops new starts: workers skip queued runs of a paused automation and
schedules stop firing. A run that a worker already claimed keeps running
until its stage finishes. Pausing never interrupts it.

**Cancel run** withdraws a queued run or a pending review, even while the
automation is paused, so you can recover without resuming execution. Cancelled
is a terminal state. Neither stage of a cancelled run can start or resume, and
it no longer counts as the automation's active run, so you can replace the
configuration afterwards. Cancel is not the same as **Reject**: reject records
a review decision on a pending run, while cancel withdraws a run whether or
not it reached review.

Cancellation races safely with workers and reviewers on any number of API
replicas. The owner and status check is one atomic PostgreSQL update. If a
worker claims the run first, the dashboard shows it as running and explains
that the stage will finish; it is never reported as cancelled. If you approve
a pending run and then cancel it before a worker claims it, the run ends
cancelled and its next stage never runs. Each cancellation records an
`Automation cancel` audit event without run input, output or secrets.
Migration 0011 adds the state; earlier migrations are unchanged.

To recover a paused automation with a stuck queued run: cancel the run,
replace the configuration if needed, then resume.

#### Run history

The dashboard lists runs newest first, 20 per page, filtered by status and
workflow. Filters, the open review and the current page are kept while the
view refreshes every five seconds, and an open run reloads when it changes.
The **In review** and **Failed** totals count across all pages, so every
pending review stays reachable however many runs exist. The owner-scoped API is
`GET /api/studio-automation/runs?status=&workflow=&before=&limit=` (limit up to 50).
It returns `{runs, next, totals}`; pass `next` as `before` for the following
page. List responses never include run input or output; open a run to read them.

Enable a webhook to obtain a one-time token. Send a POST to
`/api/studio-hook` with `Authorization: Bearer <token>`, content type
`application/json` and body `{"input":"Review the latest release"}`.
A successful request returns 202 without disclosing output. Rotate or revoke
tokens from the dashboard. Use TLS and ingress rate limits for remote access.
The default Compose installation binds only to localhost.

The Parallel node reads two to four distinct approved HTTPS sources concurrently
and combines up to 950 characters per source in selection order. Set
`STUDIO_HTTP_SOURCES` to enable those sources. Model calls remain sequential.
Migration 0010 stores schedules and runs in PostgreSQL. Workers recheck the
owner's role and workflow revision and apply normal inference and usage limits.
Runs interrupted for five minutes are marked failed. Check failed runs before
manually retrying. Run inputs and outputs are private data included in backups.

### Restrict chat model IDs

Set `CHAT_MODEL_ALLOWLIST` in the deployment environment to a comma-separated
list of exact, case-sensitive IDs, for example `local-chat,local-coder`.
Check existing routes and agent definitions before enabling it. Recreate the
app container and review **Admin → Models** to confirm the effective list.
Unset or empty keeps all IDs available under the existing application permissions.

The list filters discovery during setup and in Admin, validates route changes,
blocks unapproved runtime loads, and checks every request to the shared
chat-completions endpoint before sending data. Existing routes are preserved
and blocked IDs fail without fallback. Unloading remains available.

This controls model IDs only. It does not establish that a provider is local,
restrict network destinations, or cover speech, embeddings or external tools.

### Approval center

Open **Approvals** to review pending requests, expand the details, and approve
or reject. Refresh to check for new work. Existing confirmation rules, including
Duo Push when configured, apply to approvals from either screen.

| Request | Default decision access |
| --- | --- |
| Agent tool call | Run owner |
| Agent MCP call | Run owner, same-workspace admin, or same-workspace reviewer for active non-admin owners |
| Studio stage | Automation owner with Studio access |
| Security triage | Same-workspace admin. A decision records the review without running remediation. |

Assign the **reviewer** role under **Admin → People**. It gives member access
plus the MCP review permission, replacing the previous role. Reviewers can see
requester email, agent name, tool name, reason and arguments for eligible calls.
Arguments may contain sensitive data. Reviewers do not receive other users'
original prompts. By default owners can decide their own requests.

**My decisions** shows the latest 50 decisions made by the signed-in user since
the review history migration, including decisions in the original workspaces.
Optional notes are stored in PostgreSQL and visible through the application
only to their author. Keep secrets out of notes. Audit events omit the notes.

### Workspace permissions and independent review

In **Admin → Roles & groups**, select a workspace, add custom roles, and
check the permissions each role should grant. Expand **Direct assignments**
to select users. Alternatively, create a group, check its roles and expand
**Group members**. Review the access preview and save. A stale revision
is rejected to avoid overwriting another administrator's changes.

Custom roles supplement the base role. A user keeps a permission until every
grant is removed, including grants from the base role. Custom roles can add
Coder, Studio, Security, MCP review, Studio review and an MFA requirement. They cannot grant
Admin, change the base role used for document audiences or MFA policies, or
enable a disabled account. Membership can be manual or inherited from OIDC groups. Session permissions
refresh on the next API request. Refresh an open page to update its menu.

Independent review is off by default. Enabling it excludes the requester
from both approval and rejection of pending checkpoints for that channel.
It does not force previously ungated operations to request approval.

- **MCP** covers agent MCP approvals. Other tool approvals remain owner-only.
  Administrators and MCP reviewers may decide eligible calls.
- **Studio** covers pending workflow stages. Reviewers must have Studio access
  and the Studio review permission, or be administrators. Reviewers can see
  the stage input, including output from the previous stage.
- **Security** excludes the person who generated the triage recommendation.
  Only another administrator may decide it.

All reviewers must belong to the same workspace. Only an administrator can
review another administrator's requests. Saving an independent policy requires
two active admins in that workspace. Keep that coverage when changing accounts.
If reviewer coverage is lost, restore it or disable the affected policy.

### Directory groups, MFA and sessions

For Microsoft Entra ID or Active Directory through an OIDC broker, configure
the trusted HTTPS issuer, client ID, secret and callback as described above.
Virgo requires a verified email (`email_verified: true`), issuer and subject.
Use a broker if the directory does not provide those claims. The ID token must
carry the exact group IDs or names in a `groups` array. Virgo does not fetch
additional groups from Graph or accept a direct LDAP password.

1. Map an administrator-controlled group value in **Admin → Roles & groups**
   under the relevant workspace group. Select the custom roles to inherit.
2. Sign in through the provider. The first matching `OIDC_ROLE_RULES` rule
   continues to select the base role. All matching workspace groups contribute
   additional grants. Manual assignments remain separate.
3. Check **Access preview** for the last sync and assigned roles. Virgo stores
   only matched group values. An absent or incomplete groups claim cannot grant
   additional membership. Check the provider for group overage if access is missing.
4. Test removal with another sign-in. Changed matches or a changed base role
   revoke previous Virgo sessions. Failure of the configured group gate revokes
   sessions for the bound identity. Directory changes are not polled. To remove
   access immediately, disable the account in Virgo.

For password accounts, configure a stable `SETTINGS_KEY` on all replicas.
In **Admin → Two-step**, choose **selected roles** and tick the base roles
that require MFA. A custom role's **Require MFA** also enforces enrollment,
even when the base policy is off. Enforce SSO MFA at the identity provider.

**Admin → Sessions** lists active Virgo sessions across workspaces. Use
the email or workspace filter to find and end a session. The account panel
allows users to end other sessions of their own. Existing sessions created
before migration 0019 have no sign-in time or method. Revocation takes effect
on the next request and does not terminate the identity provider session.

### AI governance

Open **Admin → Governance** and choose a workspace. Existing deployments
start with no additional workspace restrictions. The deployment-wide
`CHAT_MODEL_ALLOWLIST` still applies. A nonempty workspace list further
limits chat completions, including those issued by agents, workflows and
security triage. Model IDs must also be available on the configured server.
Check discovery measures the time to list deployment models without sending
a prompt. Use the Models tab to test an actual completion.

**Local inference only** checks the configured destination before sending
chat completions, embeddings or voice requests. It permits HTTP(S) loopback,
RFC 1918 IPv4 literals, `localhost`, `host.docker.internal` and `ollama`.
Other destinations are blocked without fallback. This assumes trusted DNS,
Docker networking and local model servers. A permitted service could still
proxy to a remote provider. Enforce network egress restrictions separately.
The policy does not cover model listing, model management, connectors,
notifications or tool traffic.

**Block likely credentials** checks text in inference payloads for common
bearer tokens, API keys, password assignments and private-key headers.
It blocks raw audio uploads because the filter cannot inspect speech.
The audit event records a reason without the matching value. This is a
heuristic with false positives and missed secrets. It does not sanitize
stored documents, prompts, tool arguments or third-party integration data.

**Personal token budget** adds a per-account limit to the existing workspace
budget. Zero removes that limit. Both apply to usage reservations, including
in-flight runs. The reporting period follows the database calendar month.
For recorded runs the dashboard shows token totals, estimated-token counts
and the 95th percentile of run duration. Rates are USD per million input and
output tokens. Current rates recalculate estimates for the entire month.
Models without rates stay unpriced. Estimates exclude unmetered operations
such as embedding, voice, discovery and administrative probes.

**Admin → AI secrets** uses the existing encrypted settings store and
requires a stable `SETTINGS_KEY`. Enabled model and voice credentials override
`MODEL_KEY` and `VOICE_KEY` respectively, including model discovery. Missing
or disabled keys use the deployment defaults. The endpoints themselves
remain deployment-controlled. Protect the settings key separately from
database backups. Test credentials against the intended endpoints before
rolling out a policy.

## IT operations

Open **Operations** and use Refresh for a new snapshot. Platform health and pasted log analysis work without Kubernetes. Admins have access. For a custom role grant Operations and add PodLogs only for people allowed to fetch container logs.

### Infrastructure connections

In **Connect → Infrastructure**, add a named Kubernetes namespace or Jenkins job. Choose its workspace, enter the HTTPS destination and a dedicated read-only token, then save. Use distinct names such as Payments staging and Payments production. Each name is unique within its connection type across the organization. Endpoint URLs, account names and connection names are visible to administrators. Keep credentials in the token field. Set a persistent `SETTINGS_KEY` before saving connections and back it up separately from the database. Re-enter the token if you change the workspace, destination, namespace or account.

**Test** checks the saved configuration, including disabled entries. It reads Jenkins history or Kubernetes list endpoints. Partial access means some Kubernetes data is unavailable. A successful test does not verify console or pod log access. Results show the latest manual test time and duration. Saving changes clears that result. Tests, changes and log reads appear in the audit log.

Reopen **Operations** after configuration changes. Choose a cluster in Health or a job in Builds. Users see enabled entries assigned to their workspace. Disabling or removing an entry blocks subsequent reads through that entry. Existing environment connections remain available independently under Server default.

To provision a Kubernetes default through Compose instead, configure these variables and recreate the app container.

| Setting | Value |
| --- | --- |
| OPS_TEAM | Exact workspace name, default General |
| OPS_KUBE_URL | HTTPS API origin such as https://cluster.example.org:6443 |
| OPS_NAMESPACE | Namespace to read |
| OPS_KUBE_TOKEN | Bearer token for a dedicated service account, supplied privately |

For a private issuer, mount the CA bundle read-only and set NODE_EXTRA_CA_CERTS to its container path. Rotate the token before expiry and recreate the app with the new value. Keep credentials out of version control.

Bind a namespaced Role to that service account with only the required rules. Omit the last rule to disable log access at the cluster.

```yaml
rules:
  - apiGroups: [""]
    resources: ["pods"]
    verbs: ["list"]
  - apiGroups: ["apps"]
    resources: ["deployments"]
    verbs: ["list"]
  - apiGroups: ["metrics.k8s.io"]
    resources: ["pods"]
    verbs: ["list"]
  - apiGroups: [""]
    resources: ["pods/log"]
    verbs: ["get"]
```

CPU and memory depend on the [resource metrics API](https://kubernetes.io/docs/tasks/debug/debug-cluster/resource-metrics-pipeline/). Missing readings appear as dashes. Virgo requests up to 100 lines from the [current or previous container](https://kubernetes.io/docs/reference/kubernetes-api/workload-resources/pod-v1/) and keeps up to 16,000 characters for review. Remove sensitive information manually because automatic filtering can miss secrets. Only Analyze with AI sends the excerpt to the configured model. Model provider retention policies apply. The analyst cannot run tools or change workloads.

### Jenkins build history

Open **Operations → Builds** to inspect up to 20 recent builds for one job. To provision a server default, configure OPS_TEAM and these variables privately on the server, then recreate the app container.

- JENKINS_JOB_URL is the full HTTPS job URL, including any folder and branch, such as https://ci.example.org/job/platform/job/main/
- JENKINS_USER and JENKINS_API_TOKEN belong to a dedicated read-only account with access to that job. See [Jenkins scripted client authentication](https://www.jenkins.io/doc/book/system-administration/authenticating-scripted-clients/) and the [remote API](https://www.jenkins.io/doc/book/using/remote-access-api/).

Operations grants history access. Also grant BuildLogs for console reads. Administrators have both permissions. The server accepts positive build numbers for the configured job, including older builds. It rejects redirects and consoles over four million characters. Review log records the read in the audit trail and opens up to the last 16,000 filtered characters for editing. Check for remaining secrets before selecting Analyze with AI. Refresh builds manually for updates. This integration cannot trigger or retry jobs.

### GitLab CI/CD

In **Connect → Infrastructure → GitLab CI/CD**, choose a workspace and enter a unique connection name, the HTTPS origin (for example https://gitlab.com), numeric project ID and a dedicated read-only API token. This connection is independent of Coder. GitLab installations under a URL subpath are unsupported. Test checks pipeline listing only.

Reopen **Operations → GitLab** and select a project. Each view shows up to 20 recent records. Filters search those records locally. Merge request summaries show open requests, source and target branches, draft status and update time. Deployment filters accept an environment or Git ref. Unavailable sections can indicate missing access or disabled features.

- Operations grants project metadata and failed job summaries. GitLabLogs separately grants access to project job traces. Traces over four million characters are rejected. Review the filtered excerpt (up to 16,000 characters) for remaining secrets before sending it to the configured model.
- Leave the optional retry token empty for read-only use. To allow retries, supply a separate project-scoped token authorized to retry pipelines, enable Duo approvals under Admin → Two-step, and grant PipelineRetry alongside Operations. Administrators have both grants. Every retry requires the requesting user's Duo Push confirmation. This is single-user confirmation, not a second reviewer.
- Retrying a failed pipeline can repeat deployment actions. Virgo checks the pipeline status and commit before and after approval, checks that the connection has not changed, and records requests and outcomes in the audit log. Verify an uncertain result in GitLab before repeating the request.

See GitLab's [pipeline retry API](https://docs.gitlab.com/api/pipelines/#retry-jobs-in-a-pipeline) and [job trace API](https://docs.gitlab.com/api/jobs/#retrieve-a-log-file-for-a-job).

### Monitoring

Under **Connect → Infrastructure**, configure Prometheus, Grafana or both. Give each connection a name, workspace, HTTPS origin without a path, and dedicated read-only bearer token. A proxy can provide bearer authentication for Prometheus. Use a source scoped to the intended workspace. All users with Operations access in that workspace can see aggregates, alert names and instances, or dashboard titles visible to the token. Virgo does not apply additional namespace or tenant filters within a source.

**Test** checks a simple Prometheus query or Grafana dashboard search. Reopen **Operations → Monitoring** after changes. Select a source and manually refresh to update readings. Virgo queries the [Prometheus HTTP API](https://prometheus.io/docs/prometheus/latest/querying/api/) for 61 sample times across 1, 6 or 24 hours.

- Host charts use node_exporter metrics for average CPU busy time, memory used across hosts, the fullest filesystem and aggregate receive plus transmit throughput excluding loopback. CPU and network use five-minute rates. Network totals can include virtual interfaces.
- Kubernetes charts use cAdvisor metrics for aggregate CPU cores and working set memory across named containers with a namespace. Missing samples appear as gaps. Check exporter coverage and duplicate scrapes before using totals for sizing.
- Orange highlights current percentage readings of at least 85%. Capacity suggestions use the same threshold on the average of available samples. This is a review heuristic. Alert counts come from Prometheus rules independently.
- Up to 50 active alerts appear, firing first. **Investigate with AI** prepares an editable summary with up to 20 alerts. Review and remove sensitive information before submitting to the workspace chat model.
- Virgo lists up to 100 dashboards through [Grafana dashboard search](https://grafana.com/docs/grafana/latest/developers/http_api/folder_dashboard_search/). Search filters the loaded titles. Links open Grafana with the viewer's own browser session.

### From a Prometheus alert to a Security incident

Users with both Operations and Security access can choose **Create incident** on a firing alert with a valid start time. Confirm the severity and destination before creating it. High and critical incidents follow the existing notification settings. The action does not invoke a model.

Virgo rechecks the current alert list. Only firing alerts still in the displayed set are eligible. The incident stores filtered alert details and one linked evidence event. A digest of the Prometheus origin, complete labels and start time identifies the episode within the workspace. Concurrent requests return the same incident. A new start time creates a distinct episode. Repeated requests for an already closed episode leave it closed.

Use the incident number to open **Security → Evidence**. Refresh Monitoring to see updated incident status. Resolving an incident in Virgo leaves Prometheus unchanged. A cleared alert does not automatically resolve its incident.

### Centralized log search

In **Connect → Infrastructure → Log Search**, add one connection per provider and workspace. Use an HTTPS origin without a path. Choose Bearer, ApiKey or Basic according to the upstream service and enter only the credential after the scheme. For Basic, supply the base64 encoding of username and password joined with a colon. Restrict the account to read-only access to the selected logs. Existing Elasticsearch entries under Connectors stay inactive.

- For [Elasticsearch](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-search) or [OpenSearch](https://docs.opensearch.org/latest/api-reference/search-apis/search/), specify an index or pattern with one optional trailing wildcard, such as `logs-app-*`. Searches require an indexed `@timestamp` date and a string `message` in the document source. The optional search phrase uses match_phrase.
- For [Loki](https://grafana.com/docs/loki/latest/reference/loki-http-api/), specify one exact stream label such as `namespace=payments`. The optional phrase is a case-sensitive line filter. Use a gateway if tenant routing requires extra headers. Search terms are sent to the backend and may appear in upstream request logs. Never enter credentials as search terms.

Grant Operations and LogSearch. Administrators already have both. **Operations → Log search** can query up to three connections at once over 15 minutes, 1 hour, 6 hours or 24 hours. Each source returns at most 100 entries and messages are limited to 2,000 characters. Error counts, repeated messages and correlation filters describe the loaded sample. Matching trace IDs, pipeline IDs and pod names help compare indexed events across sources. They do not fetch extra CI or Kubernetes data.

Review for AI opens an editable excerpt of up to 20 entries and 16,000 characters. Automatic filters can miss sensitive content. Check before sharing with a model or saving evidence. Additional Security access enables creating a medium severity incident. Virgo rechecks the selected record against the same search window within 15 minutes and reuses an incident for the same evidence. Saved evidence is visible to Security users in the workspace. Search audit entries include the connection and result count.

### Incident response

Open **Security → Incidents**, choose an incident and select **Response**. An administrator can assign an active workspace Security user, set a priority from P1 (highest) to P4, and choose an optional resolution deadline in local time. The deadline is a per-incident target. Virgo records resolution time and compares it against that target. Reopening starts a new active period with the same deadline until an administrator changes it. Prior resolution notes remain in the timeline. **Mine** filters the loaded queue, which contains up to 100 incidents for the selected status.

Security responders can add investigation notes, reference related workspace incident IDs and propose manual remediation. Link a log or alert by first creating its incident in Operations. Users with Operations access can also attach a verified deployment from a configured GitLab project's 20 recent deployments. The deployment summary becomes visible to Security users in the workspace. Avoid secrets in all notes and reports.

A different administrator reviews each proposal in **Approvals**. Approving a plan uses the configured Duo approval policy. Private decision notes stay in the reviewer's history. Approval authorizes manual work and never runs a command. The owner or an administrator records the outcome after approval, or cancels the task with a reason. Refresh Security after an external review. Complete or cancel pending and approved tasks before resolving the incident.

Use **Update → Resolve with notes** to record recovery. **Download report** creates a local text file with assignment, target, resolution, timeline, remediation history, up to 100 recent evidence events and the latest 10 AI assessments. AI root cause assessments are advisory. Check the file for sensitive information before sharing it.

### Incident runbooks

From **Security → Incidents → Response**, open **Find similar incidents and runbooks** on active incidents or **Runbook and history** on resolved and closed incidents. Search ranks keyword matches in approved procedures and the titles and resolutions of prior incidents within the workspace.

1. Start with the resolution, completed manual actions and any approved triage recommendation. Remove identifying information, credentials and internal details that should stay in Security. Use **Draft with AI** optionally. Confirming sends the visible procedure to the configured Chat model using the workspace's model controls and usage accounting. Review the output for correctness.
2. **Save draft** records a version visible only to Security users. **Submit for review** records a new version in Approvals. A pending version prevents another submission. Rejected versions remain in history.
3. A different workspace administrator reviews the exact submitted version in **Approvals**. Approval publishes its title and procedure to the whole workspace. Private review notes remain in the reviewer's history. The previous publication remains available until its replacement is approved or it is retired.
4. **Knowledge → Runbooks** searches up to 100 published results. Chat automatic keyword search, agent knowledge.search and Studio Knowledge nodes (including scheduled runs) retrieve current publications. Vector-only search continues to use indexed documents. Retrieving a runbook never grants permission to execute it.
5. Administrators can retire a publication from Knowledge. Future searches exclude it and do not restore older versions. Earlier conversations and completed runs retain their original content.

### Guided runbook execution

Open Knowledge → Runbooks → Create workflow. Operators need Studio and the matching RunbookStaging or RunbookProduction workspace grant. Administrators have both. Blank lines separate checkpoints, so review the order before requesting approval. Drafts and dry runs stay in the open page. Preview checks the published text and displays the operator’s verification and rollback plans. It does not probe infrastructure.

A different administrator reviews each frozen request in Approvals. The requester records each manual result, including final verification, in Run history. A failed step stops progress and allows rollback evidence. Replacing or retiring a publication blocks approval and advancement. Operators can still cancel pending requests or record failure and recovery. History shows up to 100 runs with outstanding work first. Administrators see workspace runs. Other operators see their own. Keep evidence free of secrets. The application records results and never executes commands or performs rollback.

### Optional read-only runbook checks

In Admin, set **Runbook checks** on a named infrastructure connection to Staging or Production. Existing connections default to Disabled. Re-enter connection tokens when changing the scope. Choose a dedicated, least-privilege account and a target appropriate for that environment. The setting controls runbook use only. Operations access is separate.

Operators with Operations access can attach one matching connection before requesting approval. The reviewer sees the connection name and type. An approved run requires a reading within five minutes of completing the first step and again at final verification. Changed or disabled connections block progress. Start a new request after a configuration change. Administrators can stop active runs to allow rollback documentation. Stopping a run cannot undo external work.

The operator initiates each read and judges the results. Kubernetes reports deployment replica counts for a namespace. GitLab reports the latest project pipeline across branches. Prometheus counts active alerts. Grafana counts returned dashboards, which only tests visibility. Run history stores summaries without upstream payloads. A successful read does not certify service health.

### Incident recovery evidence

In Security → Incidents → Response, choose **Find similar incidents and runbooks**. Expand an approved match and select **Plan recovery** to attach a new request to the open incident. Operators need Security, Studio and the corresponding environment permission. Connector reads also require Operations. The reviewer sees the target incident number. Resolving or closing the incident blocks approval and advancement. Failure, cancellation and rollback documentation remain available in Knowledge → Runbooks → Run history.

Response shows the latest 20 explicitly linked runs. Select a run to compare its latest initial and final readings. Manual runs have no readings. The timeline, downloadable report, root-cause evidence and postmortem drafts can include these summaries. Operator-entered execution notes stay in Run history. Earlier runs without a target remain there because the incident that inspired a procedure may be unrelated to its later use.

### Governance reporting

**Admin → Governance → Dashboard** shows current policy checks alongside period activity. Monthly token and priced usage warnings appear from 80% of their thresholds. Set the optional USD alert under **Policy and budgets → Model rates**. Zero disables it. The USD threshold is informational and token limits remain independently enforced.

**Model access by role** restricts the selected workspace’s built-in base role. Choose configured model IDs and request a change. A different administrator must approve it before enforcement. To remove a rule, request restoration of workspace inheritance. Rules apply to the final model used for chat completions, including routed and agent calls. Deployment and workspace restrictions still apply. Check the intersection before approval, since a role can lose all completion access. Custom permission groups do not replace the base role.

**Agent permission reviews** records the reviewing account and time against the current agent revision. Edits invalidate that review. Recording a review leaves tool permissions and approval requirements unchanged. JSON exports include review metadata, pending requests, the latest approved rule for each role, and decisions in the selected period.

Administrators can open Admin → Governance → Dashboard and choose a workspace and 7, 30 or 90 UTC calendar days including today. The chart supports arrow keys. Usage covers recorded model requests. Costs apply current USD prices to recorded tokens, including estimates. Missing prices are excluded. Earlier requests have unknown endpoint type. New records use the configured model address and the existing private endpoint rules. External addresses do not establish cloud hosting.

Studio runs use the current owner's workspace. The success rate divides completed runs by completed plus failed runs. Agent permissions reflect active configuration. Approval and recovery counts reflect current status for requests created during the period. Median resolution time uses incidents resolved in the period. Policy blocks count recorded enforcement events, including suspected credential matches.

The executive text summary omits individual accounts and agent names. The detailed JSON includes emails and configured agent permissions. Restrict distribution of this file. Neither export includes prompts, model responses, approval arguments or operator notes.

### Workspace model gateway

1. In **Admin → Providers**, add an OpenAI-compatible, OpenAI, Ollama or vLLM server. Enter its compatible base URL including the version path, for example `http://ollama:11434/v1`. Use HTTPS for external destinations. Enter credentials only in the API key field. Use a separate entry per workspace and server.
2. Set the workspace and exact comma-separated model IDs. Save with routing off and select **Test** to verify the saved endpoint's GET `/models` response. This sends the provider key and no prompts. Re-enter the key when changing the address, type or workspace.
3. Edit the entry, select **Route completion requests** and save. Choose matching model IDs under **Admin → Models**. Global and workspace model restrictions and local-only rules apply. Only activate destinations approved to receive the workspace's messages, document excerpts and tool results.

Existing provider entries remain inactive until opted in. Only POST `/chat/completions` uses the gateway. Models without matching routes use the deployment default. Model discovery for setup, voice and embeddings retain their existing endpoints. Native Azure and Anthropic settings remain storage only.

Select **Use as backup** in Providers to put a server behind primary routes in its pool. Each API process rotates the starting server within each tier. With backups configured, the gateway tries up to two eligible primaries before a backup, within the three-attempt limit. Private addresses take precedence. Even disabled private routes prevent external fallback. Disabling every server in a pool blocks requests. Unchecking routing or removing the last matching entry restores default routing. Governance's private-address classification is based on the configured URL. Use network egress controls and trusted destinations.

Virgo tries up to three distinct servers on transport errors, 30-second header timeouts, HTTP 429 or 5xx responses, subject to the caller's deadline. It does not replay accepted responses or follow redirects. An upstream may charge for work even when its response fails. The Providers panel shows the last manual discovery result and completion attempts for the past 24 hours since the last edit. Failures and median latency refer to obtaining response headers. Gateway audit records contain provider names, attempt numbers, response status and timing. They omit credentials and prompts.

#### Gateway recovery

After three consecutive transport, timeout, 429 or server failures, Virgo pauses that provider for 30 seconds. A 429 or 503 with a valid Retry-After can pause routing immediately for up to five minutes. Skipped providers do not consume the three-attempt limit. After the pause, one eligible completion checks recovery. If the request is cancelled, another can check. Each API process tracks its own state per workspace, model and provider revision. Restarting the process or editing the provider resets its cooldown.

**Operations → AI services** shows in-app discovery warnings, paused routes on this server and the last ten workspace gateway attempts within 24 hours. The page refreshes every minute. Model discovery uses a separate request and does not reset completion cooldowns. For a timeout, verify network access from the app container to the configured server. For private redundancy, configure two approved private providers for the same model ID. The deployment default alone has no backup and does not participate in the circuit breaker.

### Workload routing and simulation

Use **Admin → Routing** to choose a workspace, select a workload, and preview the eligible provider pool before saving. The simulator evaluates the default request model, draft overrides, current allowlists and endpoint restrictions. It sends no prompt and does not advance provider rotation. Live availability, budget, credential screening and actual user model selection can affect a request. Route edits use revision checks and are audited.

- General Chat, Coder, Security and Studio rules override the requested model. Studio includes scheduled runs. Security includes incident analysis. Setting a Security override requires a private address.
- **Chat → Sources and tools → Complex reasoning** appears when a reasoning model is assigned. Document context takes precedence. Users choose this mode explicitly. Virgo does not send prompts to a classifier.
- **Private documents** requires a private model endpoint and disables Chat tools and voice. With a document override, Chat also uses this mode for Knowledge sources and the web file picker. Once a private turn is recorded the thread remains protected. Start a new conversation to return to standard routing. Semantic search requires a private embedding endpoint in this mode.
- Plain pasted text has no automatic sensitivity label. Use private mode explicitly or enforce local-only inference in Governance. Document indexing, agent models and non-Chat file handling retain their existing configuration. Private endpoint detection follows the configured address rules in Governance.

Existing workspaces start with no overrides. Removing an override restores the module preference or applicable general Chat rule. Review **Admin → Models** and **Admin → Providers** before activating rules. Reload open Chat sessions after administrative changes. The server checks live rules on each new request.

### Knowledge documents and sync

Use **Knowledge → Add document** to review extracted text from PDF (up to 100 pages, no OCR), DOCX, XLSX, Markdown or plain text. Uploads are limited to 5 MB and the document to 50,000 characters. Excel extraction skips hidden sheets, rows and columns and reads cached values without executing formulas. Check the preview before publishing.

New documents default to private in the UI. Owners can share with a role or their team, set an expiry date and review up to 20 prior revisions in **Manage**. Expiry starts at midnight UTC on the selected date. It excludes the document from future retrieval and scheduled refreshes. Prior messages and document history remain available to their respective readers. Reusing an earlier local version copies its text into the editor.

Administrators can configure **Connect → Sources → Knowledge source** for one HTTPS resource per connector. Use a read-only token and a direct endpoint without redirects. GitLab expects a raw text file and a PRIVATE-TOKEN header. SharePoint expects a text file response and Confluence expects page JSON with body.storage.value. Both use bearer tokens. Responses must fit within 500,000 bytes. Virgo does not crawl directories, renew tokens or copy upstream access permissions.

Start the first private import in **Knowledge → Sync sources**. The importing admin owns the document. Optional hourly refresh retains its Virgo audience. After a connector change the owner must reconnect manually and the imported document becomes private again.

Chat keyword search considers the latest 100 accessible documents unless a document is selected. Hybrid search combines keyword matches with indexed passages when pgvector and EMBEDDING_MODEL are configured. Use **Index** after importing, editing or refreshing changed content. Older vectors are ignored. Page and sheet labels in citations come from markers in the extracted text.

### Workspace data protection

Open **Admin → Governance → Policy and budgets**. Select the workspace, choose a sensitive input policy, and save. The migration defaults to **Off** and preserves existing credential screening and local inference rules.

- **Mask** replaces detected email addresses, likely credentials and checksum-valid payment card numbers in supported text fields before inference. **Block** rejects matching requests. Existing credential blocking takes priority.
- Both modes reject audio uploads and sensitive values in unsupported structured fields. Text containing “Confidential”, “Restricted” or “Internal use only” requires a recognized private endpoint. Knowledge retrieval carries these markers into passages from other pages. A blocked request does not automatically reroute.
- The checks apply to direct and routed model requests, including text sent for embedding. They do not sanitize stored originals, model responses or independent connector traffic. Pattern matching can miss split or unusually formatted values and can flag ordinary prose. Use local inference only when data must stay on private endpoints.
- **Governance → Dashboard** and the exported summary count masked and blocked provider attempts. Protection audit events record the decision without copying the matched value. Retries can count more than once.

### AI operations center

Open **Operations → AI services** with Operations access. The view refreshes every minute while open. Discovery results are shared for 25 seconds per workspace and app process. Checks read the deployment model list and verify configured IDs for up to eight enabled routed providers in name order. Discovery does not exercise inference. A missing model, timeout or failed model-list request can trigger an alert even when generation still works.

Operators with Security access can open an incident from a failed check. Virgo repeats discovery before writing evidence. Reports for the same endpoint in the same workspace and UTC day link to one incident, including after closure. Resolution is manual. The dashboard does not run background probes when closed.

The gateway counters cover 24 hours. Successful retries count HTTP successes on a second or third provider attempt. Existing routing rules keep private traffic inside the private provider pool. This view does not change provider configuration.

Connect a workspace-scoped Prometheus instance under Admin for aggregate CPU, memory and GPU utilization. CPU and memory use node exporter metrics. GPU utilization uses DCGM_FI_DEV_GPU_UTIL. Missing samples appear as unavailable. These values describe the monitored fleet.

Monthly totals and P95 latency come from recorded model usage. Projections scale month-to-date usage by UTC calendar days, counting today as a full day. Current workspace prices apply to the whole month. A missing price suppresses the total cost estimate. Only administrators see the comparison across active workspaces.

### Integration marketplace

Open **Connect → Marketplace** to search the built-in catalog by name, saved connection, provider or category. Configured means a setting exists. Enabled reflects the saved switch. Check the individual connection for its latest test result. Storage-only entries do not activate runtime integrations. The audit panel starts with a text search for the integration family. Narrow it by connection name as needed.

The Marketplace uses the existing admin APIs and secrets store. MCP tools still need approval and workspace access. Repository changes and CI actions retain their existing permissions and approval rules. Slack and Jira configuration applies to the administrator's current workspace. Selecting an integration does not install third-party code.

**ServiceNow** supports one knowledge article per source. Enter the HTTPS Table API URL ending in `/api/now/table/kb_knowledge/<32-character sys_id>` and a read-only bearer token. Virgo requests the text field. Test reads the article without adding it to Knowledge. Use **Knowledge → Sync sources** to import it and review its Virgo audience separately from upstream permissions.

**Splunk** uses the HTTPS management origin and a read-only bearer token for one exact index. The v2 export request limits results to 100 events within the selected time range. Virgo applies the search term locally as a case-insensitive substring, so matches beyond those events are omitted. Use **Operations → Log search** with workspace access and Log Search permission.

### Building and reusing agents

Use **Agents → Start from a template** to create a DevOps reviewer, security analyst, IT support agent or incident coordinator. Templates start with per-call approval turned on. Review the audience, model and allowed tools before saving. On phones with existing agents, tap **Show templates**. **Use as template** copies an editable definition without transferring run history or memories. Choose a unique name for each agent.

Select **agents.delegate** and choose up to 12 specialists. The server checks both the selected list and the caller's current workspace and audience access. Older agents with no list retain their existing scope. Delegation is one level deep. A delegated specialist cannot pause for approval, so tools requiring approval cannot run inside a child task. Marketplace tools must already be approved for this workspace.

**Run history → Review & rerun** copies the original task into an editable draft. A new run uses the current agent definition, tools, permissions and approval policy. Previous decisions and outputs are not replayed. Review the task before submitting, especially when tools can change data. Estimated costs apply current Governance rates to recorded input and output tokens. Parent costs include delegated runs, so avoid counting them again. A missing model rate makes the total unpriced.

### Studio specialist reviews and source retries

Open Studio → Open canvas and choose **Incident handoff** or **Release readiness**. Select the Agent review node and choose a specialist. Each review uses one of the eight model calls allowed per path. It uses the specialist’s instructions with the workflow model, without agent tools, delegation or private memory. Finish the path with a Model node to return the result. Studio checks access and the saved specialist version at save and run time. If a specialist changes, reselect it, review the task and save a new workflow revision.

HTTP GET and Parallel nodes default to zero retries. Choose up to two retries per source for response header timeouts or HTTP 408, 429, 500, 502, 503 and 504. Retries wait 0.5 seconds and then 1 second. Successful parallel reads are preserved. Exhausting retries stops the workflow.

### Operations command center

Admins can open Overview to compare workspaces or select a single workspace.
The panel refreshes every minute while visible. My work still lists only
decisions and requests available to the signed-in person.

- Model discovery counts permitted models listed by the default server across the installation. It does not run inference.
- Monitor health uses each active monitor’s latest check. Missing checks and results older than two configured intervals plus one minute count as unknown.
- Open tickets include unresolved requests. Pending reviews combine service desk plans in review with pending Studio runs.
- Failed Studio runs use the last 24 hours by update time. Studio totals follow the automation owner's current workspace.
- Monthly usage combines input and output tokens from the start of the database calendar month, including estimates. Teams at or above a configured positive budget count as at limit.

The admin endpoint `GET /api/admin/command-center` returns aggregate counts without individual request or workflow content.

### Workspace cost planning

In Admin → Governance → Dashboard, expand **Month-end forecast and cost comparison**. The forecast scales recorded usage by the fraction of the UTC calendar month elapsed after the first 24 hours. It uses current workspace rates and excludes unpriced models from projected spend. Policy checks flag projected overruns on screen. Changing the reporting period leaves this calendar-month calculation unchanged.

Enter hypothetical cloud input, cloud output and blended local USD rates per million tokens to compare the same month-to-date workload. These temporary inputs do not change billing, routing or budget enforcement.
