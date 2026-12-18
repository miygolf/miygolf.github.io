#!/usr/bin/env bash
# Applies every migration and runs the SQL tests against a throw-away local PostgreSQL
# (no Docker, no Supabase account). Each test file runs in its own fresh database.
# Usage: bash supabase/tests/run_local.sh   (from performance-app/)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
PGBIN="${PGBIN:-$(dirname "$(command -v pg_ctl 2>/dev/null || ls /usr/lib/postgresql/*/bin/pg_ctl | tail -1)")}"
WORK="$(mktemp -d)"
PORT="${PGPORT_TEST:-55434}"
RUNAS=""
if [ "$(id -u)" = "0" ]; then RUNAS="runuser -u postgres --"; chown postgres "$WORK"; fi
cleanup() { $RUNAS "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
$RUNAS "$PGBIN/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
$RUNAS "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" start >/dev/null
admin() { psql -h "$WORK" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X "$@"; }
# pg_net is a Supabase extension; the stub provides net.http_post, so drop only that one line.
mkdir "$WORK/mig"
for f in "$ROOT"/migrations/*.sql; do grep -v 'create extension if not exists pg_net' "$f" > "$WORK/mig/$(basename "$f")"; done
n=0
for t in "$HERE"/[1-9]*.sql; do
  n=$((n + 1)); DB="t$n"
  admin -c "create database $DB" >/dev/null
  PSQL=(psql -h "$WORK" -p "$PORT" -U postgres -d "$DB" -v ON_ERROR_STOP=1 -q -X)
  "${PSQL[@]}" -f "$HERE/00_supabase_stub.sql"
  for f in "$WORK"/mig/*.sql; do PGOPTIONS="-c client_min_messages=warning" "${PSQL[@]}" -f "$f" >/dev/null; done
  "${PSQL[@]}" -f "$HERE/01_test_helpers.sql"
  "${PSQL[@]}" -f "$HERE/02_fixtures.sql"
  echo "test     $(basename "$t")"
  "${PSQL[@]}" -f "$t" 2>&1 | sed -n -e 's/^psql:[^ ]* NOTICE:  //p' -e '/ERROR\|FAIL/p' -e '/PASSED/p'
done
echo "ALL PASSED"
