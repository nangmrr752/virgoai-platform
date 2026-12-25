# Computer executor (isolated sidecar)

Approval-bound exact calls from Virgo dispatch **only** here — the
platform host never drives a desktop, browser or terminal itself.

This bundled implementation is a **stub**: it validates the fixed tool
catalog, exact-call/observation hashes, egress + single-target rules,
timeout/output caps and secret refusal, then simulates the action and
returns a fresh observation. It controls no real desktop. Operators
replace `simulate()` with a real isolated controller adapter (for
example their own NOCA/OpenShell deployment) behind the same contract:
`POST /v1/run` with `Authorization: Bearer $COMPUTER_EXECUTOR_TOKEN`,
`COMPUTER_ACTIONS_ENABLED=1`, optional `COMPUTER_ALLOWED_HOSTS`.

Run isolated from the platform and database, least-privilege target
account, egress allowlist only. See `../docs/computer-agent.md`.
