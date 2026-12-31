#!/bin/sh
# Backup-tools image proof: build platform/Dockerfile.backup-tools and
# prove the restore-drill path end to end against a disposable
# PostgreSQL 17 server (the database server version Virgo ships; the
# tools image carries newer PostgreSQL clients since Dependabot #175).
#
# What this proves, with synthetic data only:
#   1. The tools image builds and runs as uid 999 with pg_dump /
#      pg_restore / psql at the Dockerfile's client major, plus age,
#      aws and node, and the drill scripts parse.
#   2. A migrated, seeded source database on PostgreSQL 17 can be
#      dumped with the tools clients (same flags as the Helm backup
#      CronJob), age-encrypted and decrypted byte-identically.
#   3. The archive restores into a fresh drill_* database on the same
#      PostgreSQL 17 server and passes drill-check.mjs (migrations,
#      people/resources/turns, audit freshness).
#
# What this does NOT prove: S3 transport. offsite.sh and the listing /
# download half of restore-drill.sh need a real HTTPS bucket; here the
# aws binary is only version-checked. Run the real drill against your
# bucket before relying on it (docs/production-runbook.md).
#
# Usage: sh scripts/backup-tools-proof.sh
# Requires: docker. Nothing is pushed or published; the server
# container, network and scratch files are removed on exit.
set -eu
cd "$(dirname "$0")/.."

TOOLS_IMAGE="${TOOLS_IMAGE:-virgo-backup-tools:proof}"
PG_SERVER_IMAGE="${PG_SERVER_IMAGE:-postgres:17-bookworm}"
# Client major follows the Dockerfile base so a Dependabot bump that
# breaks the pairing fails here instead of in production.
EXPECTED_CLIENT_MAJOR="${EXPECTED_CLIENT_MAJOR:-$(
  sed -n 's/^FROM postgres:\([0-9][0-9]*\)-.*/\1/p' \
    platform/Dockerfile.backup-tools | tail -1)}"
[ -n "$EXPECTED_CLIENT_MAJOR" ] || {
  echo "Cannot read postgres client major from Dockerfile.backup-tools" >&2
  exit 1
}
command -v docker >/dev/null 2>&1 || {
  echo "docker is required for the backup-tools proof" >&2
  exit 1
}

suffix="$$"
network="virgo-backup-proof-$suffix"
server="virgo-backup-proof-pg-$suffix"
work="$(mktemp -d)"
# Synthetic scratch only; the tools container runs as uid 999.
chmod 0777 "$work"
cleanup() {
  docker rm -f "$server" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT INT TERM

echo "== Build tools image (clients: PostgreSQL $EXPECTED_CLIENT_MAJOR) =="
docker build -f platform/Dockerfile.backup-tools -t "$TOOLS_IMAGE" platform

echo "== Assert tools, user and drill scripts =="
docker run --rm --entrypoint sh \
  -e EXPECTED_CLIENT_MAJOR="$EXPECTED_CLIENT_MAJOR" "$TOOLS_IMAGE" -ec '
    [ "$(id -u)" = "999" ] || { echo "expected uid 999, got $(id -u)" >&2; exit 1; }
    for tool in pg_dump pg_restore psql; do
      version="$($tool --version)"
      echo "$version"
      case "$version" in
        *"(PostgreSQL) $EXPECTED_CLIENT_MAJOR."*) ;;
        *) echo "$tool is not PostgreSQL $EXPECTED_CLIENT_MAJOR" >&2; exit 1 ;;
      esac
    done
    age --version
    aws --version
    node --version
    sh -n /tools/offsite.sh /tools/restore-drill.sh
    node --check /tools/drill-check.mjs
    node --check /tools/migrate.mjs
    test -f /tools/schema.sql
    test -d /tools/migrations
  '

echo "== Start disposable PostgreSQL 17 server =="
docker network create "$network" >/dev/null
# Trust auth on an isolated, unpublished network: synthetic data only,
# no password exists to leak and no port reaches the host.
docker run -d --name "$server" --network "$network" \
  -e POSTGRES_USER=virgo -e POSTGRES_HOST_AUTH_METHOD=trust \
  "$PG_SERVER_IMAGE" >/dev/null
attempt=0
until docker exec "$server" pg_isready -U virgo -d postgres >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  [ "$attempt" -lt 60 ] || { echo "PostgreSQL 17 server did not start" >&2; exit 1; }
  sleep 1
done
server_version="$(docker exec "$server" psql -U virgo -d postgres -Atc \
  'show server_version')"
echo "server_version=$server_version"
case "$server_version" in
  17.*) ;;
  *) echo "expected a PostgreSQL 17 server, got $server_version" >&2; exit 1 ;;
esac

tools() {
  entrypoint="$1"; shift
  docker run --rm --network "$network" -v "$work:/work" \
    -e PGHOST="$server" -e PGUSER=virgo \
    --entrypoint "$entrypoint" "$TOOLS_IMAGE" "$@"
}

echo "== Seed migrated synthetic source database =="
tools sh -ec 'createdb --maintenance-db=postgres virgo_source'
docker run --rm -i --network "$network" \
  -e PGHOST="$server" -e PGUSER=virgo -e PGDATABASE=virgo_source \
  --entrypoint node "$TOOLS_IMAGE" - <<'EOF'
const { Pool } = require("/tools/node_modules/pg");
(async () => {
  const { migrate } = await import("/tools/migrate.mjs");
  const pool = new Pool();
  try {
    await migrate(pool);
    const { rows: [person] } = await pool.query(
      "insert into people(email, role) values ('proof@example.org', 'admin') returning id");
    await pool.query(
      "insert into resources(kind, title, body, author) values ('Knowledge', 'Proof', 'synthetic', $1)",
      [person.id]);
    await pool.query(
      "insert into turns(person, module, prompt, answer) values ($1, 'Chat', 'proof?', 'synthetic')",
      [person.id]);
    await pool.query(
      "insert into audit_log(person, team, module, action) values ($1, 'General', 'Proof', 'seed')",
      [person.id]);
    console.log("Seeded synthetic source database");
  } finally {
    await pool.end();
  }
})().catch((error) => { console.error(error); process.exit(1); });
EOF

echo "== Dump with tools clients, age roundtrip =="
tools sh -ec '
  pg_dump -h "$PGHOST" -U "$PGUSER" -d virgo_source \
    --format=custom --no-owner --no-acl \
    --exclude-table-data=public.sessions \
    --exclude-table-data=public.challenges \
    --exclude-table-data=public.login_attempts \
    --exclude-table-data=public.inference_leases \
    --file=/work/virgo-proof.dump
  pg_restore --list /work/virgo-proof.dump >/dev/null
  age-keygen -o /work/identity 2>/dev/null
  recipient="$(sed -n "s/^# public key: //p" /work/identity)"
  [ -n "$recipient" ]
  age -r "$recipient" < /work/virgo-proof.dump > /work/virgo-proof.dump.age
  age -d -i /work/identity < /work/virgo-proof.dump.age > /work/archive.dump
  cmp /work/virgo-proof.dump /work/archive.dump
  echo "Dump verified and age roundtrip is byte-identical"
'

echo "== Restore into drill database and run drill-check =="
drill_db="drill_$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
tools sh -ec \
  "createdb --maintenance-db=postgres -T template0 $drill_db"
tools sh -ec \
  "pg_restore --exit-on-error --no-owner --no-acl -h \"\$PGHOST\" -U \"\$PGUSER\" -d $drill_db /work/archive.dump"
docker run --rm --network "$network" \
  -e PGHOST="$server" -e PGUSER=virgo -e PGDATABASE="$drill_db" \
  --entrypoint node "$TOOLS_IMAGE" drill-check.mjs

echo "PASS backup-tools proof: image builds, PostgreSQL $EXPECTED_CLIENT_MAJOR clients dump/restore a PostgreSQL 17 database, age roundtrip and drill-check pass (S3 transport not exercised)."
