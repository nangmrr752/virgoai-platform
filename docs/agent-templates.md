# Agent templates, scoped delegation and reviewed reruns

## Where
**Agents → Start from a template** (on phones with existing agents, **Show
templates**): DevOps reviewer, security analyst, IT support agent or incident
coordinator. Templates start with per-call approval on — review audience,
model and allowed tools before saving. **Use as template** copies an editable
definition without run history or memories; names must be unique.

## Delegation
Select `agents.delegate` and up to 12 specialists. The server checks the
selected list and the caller's current workspace/audience access; older agents
with no list keep their existing scope. Delegation is one level deep and a
child cannot pause for approval, so approval-requiring tools cannot run inside
a delegated task. Marketplace tools must already be approved for the workspace.

## Reruns and cost
**Run history → Review & rerun** copies the original task into an editable
draft; the new run uses the current definition, tools, permissions and
approval policy — previous decisions/outputs are not replayed, so review the
task first. Estimated costs apply current Governance rates to recorded tokens;
parent cost includes delegated runs (don't double-count) and a missing model
rate makes the total unpriced.
