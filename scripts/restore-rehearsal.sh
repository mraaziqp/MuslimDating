#!/usr/bin/env bash
# Restore rehearsal: proves a pg_dump backup of production can be brought back.
#
#   scripts/restore-rehearsal.sh <backup.dump> [work-dir]
#
# It creates a throwaway Postgres cluster on port 5499 in work-dir (default: a temp
# folder), restores the dump into it, prints row counts, applies this branch's
# migrations to the copy and stops the cluster. It never connects to Neon or any
# other database, and it refuses to run if DATABASE_URL is set in the environment.
#
# Needs PostgreSQL client and server tools (initdb, pg_ctl, pg_restore, psql) of the
# same or a newer major version than the server the dump came from. On Windows set
# PG_BIN, e.g. PG_BIN="/c/Program Files/PostgreSQL/18/bin".
set -euo pipefail

dump="${1:?usage: scripts/restore-rehearsal.sh <backup.dump> [work-dir]}"
work="${2:-$(mktemp -d)}"
port=5499
bin="${PG_BIN:-}"
pg() { if [[ -n "$bin" ]]; then "$bin/$1" "${@:2}"; else "$1" "${@:2}"; fi; }

if [[ -n "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is set. Unset it: the rehearsal only ever touches its own throwaway database." >&2
  exit 1
fi

rm -rf "$work/data"
mkdir -p "$work"
pg initdb -D "$work/data" -U rehearsal --auth=trust -E UTF8 >/dev/null
pg pg_ctl -D "$work/data" -o "-p $port" -l "$work/postgres.log" -w start >/dev/null
trap 'pg pg_ctl -D "$work/data" -m fast stop >/dev/null' EXIT

pg createdb -h localhost -p "$port" -U rehearsal neondb

# Neon adds a storage option (pg_attver) that ordinary Postgres rejects. pg_restore runs
# each table's CREATE and these ALTERs as one step, so a single rejected line loses the
# whole table. Restoring through a SQL copy without those lines avoids that.
pg pg_restore -f "$work/restore.sql" --no-owner --no-privileges "$dump"
grep -v "SET (pg_attver=" "$work/restore.sql" > "$work/restore-clean.sql"
pg psql -h localhost -p "$port" -U rehearsal -d neondb -q -v ON_ERROR_STOP=1 -f "$work/restore-clean.sql" >/dev/null

echo "Restored $dump"
pg psql -h localhost -p "$port" -U rehearsal -d neondb -At -F ': ' -c "
  select 'migrations', count(*) from schema_migrations
  union all select 'users', count(*) from users
  union all select 'connections', count(*) from connections
  union all select 'messages', count(*) from messages
  union all select 'reports', count(*) from reports
  union all select 'audit_logs', count(*) from audit_logs"

echo "Upgrading the copy to this branch's schema"
DATABASE_URL="postgresql://rehearsal@localhost:$port/neondb" npx tsx scripts/migrate.ts | tail -2
echo "Rehearsal passed. Work files: $work"
