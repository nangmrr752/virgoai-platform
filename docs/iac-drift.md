# Terraform / Ansible plans and drift (Operations → IaC)

Virgo reviews infrastructure-as-code plans before you apply them. It
**never applies** a plan: there is no terraform/ansible execution, no
cloud credentials and no shell. Approval here is a recorded decision;
you still apply with your normal pipeline.

## Ingest

- **Terraform**: `terraform plan -out=plan.tfplan`, then
  `terraform show -json plan.tfplan > plan.json` and paste or upload
  `plan.json`. Output is capped at 200 KB; for large plans trim it:
  `terraform show -json plan.tfplan | jq '{terraform_version, resource_changes}'`.
- **Ansible**: paste or upload `ansible-playbook --check --diff`
  output, or JSON callback output (`ANSIBLE_STDOUT_CALLBACK=json`).

Only resource addresses, actions, changed attribute **names** and risk
flags are stored — raw attribute values (including secrets in a plan
file) never land in the database. At most 1,000 resource changes per
plan are kept.

## Risk score and gate

Deterministic 0–100 from named factors: destructive deletes and
replacements, public exposure (`0.0.0.0/0`, `::/0`, public ACLs),
failed Ansible tasks, secret-like attributes, network/IAM/database/DNS
resources, and plan size. Gate: **proceed** (<40), **caution** (40–69),
**block** (70+, or public exposure combined with a destructive action).

## Drift snapshots

Each ingest is a snapshot keyed by kind + name + environment. Virgo
compares it with the previous snapshot and reports added, removed and
changed resource addresses (drift). The API also compares any two
snapshots: `POST /api/operations/iac {action:"compare", from, to}`.

## Approval and change calendar

Plans start **pending**. An administrator approves or rejects;
approving a **block**-gate plan and any rejection require a written
reason, and every decision is audited. Ingesting a plan also creates a
linked **planned** entry in Operations → Changes (source `iac`), so
the IaC change sits in the deploy-risk calendar beside GitLab/Jenkins
changes. Virgo never marks it deployed.

Migration `0044_iac_drift`.
