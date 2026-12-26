# Backup & restore DR

Admin → **Backup & DR** (`#Admin/backup`) is the in-product disaster-recovery
console. It complements, and does not replace, the physical PostgreSQL
backup path (`platform/backup.sh`, `platform/restore.sh`, the Helm backup
CronJob and off-site `age` upload in the production runbook).

## What a backup is

- A **workspace-scoped logical snapshot**: rows of every table carrying the
  current workspace (`team`, plus people/teams, knowledge resources for the
  workspace, and that workspace's events/turns). Other workspaces are never
  included.
- Sessions, challenges, usage reservations and backup payloads themselves
  are excluded. Credential-shaped columns (password hashes, secrets,
  tokens, TOTP secrets, API keys) are stripped before sealing.
- The snapshot is sealed in an **AES-256-GCM envelope**
  (`virgo-backup-v1`): scrypt (N=32768) derives the key from an operator
  passphrase of 12–256 characters. The passphrase is never stored, logged
  or returned. The envelope carries the manifest and the SHA-256 of the
  plaintext; tampering or a wrong passphrase fails decryption.
- Logical backups cap at **8 MB plaintext / 12 MB envelope**. Larger
  databases must use the `pg_dump` scripts or Helm CronJob; the console
  refuses rather than truncating.

## Export, import, S3 targets

- **Create + download** stores the encrypted artifact in Virgo and
  downloads the bundle. **Import** decrypts and verifies a bundle before
  storing it. **Download** re-exports the stored envelope.
- **S3-compatible targets** store only references: endpoint (https),
  bucket, prefix, region, base-backup ref, WAL-archive ref and a
  `credential_ref` such as `env:BACKUP_S3_MAIN`. Uploads are SigV4-signed
  PUTs using `BACKUP_S3_MAIN_ACCESS_KEY_ID` /
  `BACKUP_S3_MAIN_SECRET_ACCESS_KEY` from the server environment; keys
  never enter the database or the UI.

## Schedule

A per-workspace policy (cadence 1–720h, keep-count, RPO/RTO targets,
optional S3 target) runs from a one-minute timer with an atomic
next-run claim, so replicas do not double-run. The passphrase comes from
`passphrase_ref` (for example `env:BACKUP_PASSPHRASE`). Scheduled
artifacts beyond the keep-count are pruned. Set
`BACKUP_SCHEDULER_ENABLED=false` to disable the timer.

## PITR metadata

Each manifest records capture time (the recovery target), the WAL LSN
and transaction id when PostgreSQL exposes them, the latest migration,
and the target's base-backup / WAL-archive references. This is metadata
for a point-in-time recovery plan: replaying WAL beyond the snapshot
instant still requires database-level WAL archiving (for example
pgBackRest/WAL-G) operated outside Virgo.

## Isolated restore dry-run

**Restore dry-run** decrypts the artifact and inserts every table's rows
into TEMP tables cloned from the current schema, inside a transaction
that is always rolled back. Tables with custom/array column types or
missing from the current schema are reported as skipped. The run records
duration, tables/rows verified, RPO age versus target, measured RTO
versus target, and an evidence digest. **Production is never
overwritten** — a real restore goes to an isolated database first
(`platform/restore.sh`), is validated, and only then takes traffic.

## Evidence

**Export evidence** downloads a Markdown pack (RPO/RTO summary, schedule,
artifacts with checksums and object keys, dry-run results) for audit.

Migration `0103_backup_restore_dr`.
