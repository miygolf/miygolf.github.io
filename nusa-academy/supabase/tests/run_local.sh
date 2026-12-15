#!/usr/bin/env bash
# Runs every migration + the RLS/constraint test-suite against a throw-away
# local PostgreSQL 15+ cluster. Usage: supabase/tests/run_local.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
PGBIN="${PGBIN:-$(dirname "$(command -v pg_ctl 2>/dev/null || ls /usr/lib/postgresql/*/bin/pg_ctl | tail -1)")}"
WORK="$(mktemp -d)"
PORT="${PGPORT_TEST:-55432}"
RUNAS=""
if [ "$(id -u)" = "0" ]; then RUNAS="runuser -u postgres --"; chown postgres "$WORK"; fi

cleanup() { $RUNAS "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

$RUNAS "$PGBIN/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
$RUNAS "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" start >/dev/null

PSQL=(psql -h "$WORK" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -f "$HERE/00_supabase_stub.sql"
for f in "$ROOT"/migrations/*.sql; do
  echo "migrate  $(basename "$f")"
  "${PSQL[@]}" -f "$f"
done
for t in "$HERE"/[1-9]*.sql; do
  echo "test     $(basename "$t")"
  "${PSQL[@]}" -f "$t"
done
# Second, separate database: migrations + development seed must load cleanly.
psql -h "$WORK" -p "$PORT" -U postgres -d postgres -q -X -c "create database seedcheck" >/dev/null
SEEDPSQL=(psql -h "$WORK" -p "$PORT" -U postgres -d seedcheck -v ON_ERROR_STOP=1 -q -X)
psql -h "$WORK" -p "$PORT" -U postgres -d postgres -q -X -c "select 1" >/dev/null
"${SEEDPSQL[@]}" -f "$HERE/00_supabase_stub.sql" 2>/dev/null || "${SEEDPSQL[@]}" -f "$HERE/00_supabase_stub.sql"
for f in "$ROOT"/migrations/*.sql; do "${SEEDPSQL[@]}" -f "$f"; done
"${SEEDPSQL[@]}" -f "$ROOT/seed.sql"
echo "seed     seed.sql loads cleanly ($("${SEEDPSQL[@]}" -tAc "select count(*) from public.programmes") programmes)"
# Third database: the single-file setup (supabase/setup_all.sql) must match the migrations.
if [ -f "$ROOT/setup_all.sql" ]; then
  psql -h "$WORK" -p "$PORT" -U postgres -d postgres -q -X -c "create database setupcheck" >/dev/null
  SETUPPSQL=(psql -h "$WORK" -p "$PORT" -U postgres -d setupcheck -v ON_ERROR_STOP=1 -q -X)
  "${SETUPPSQL[@]}" -f "$HERE/00_supabase_stub.sql"
  "${SETUPPSQL[@]}" -1 -f "$ROOT/setup_all.sql"
  A=$("${PSQL[@]}" -d seedcheck -tAc "select count(*) from pg_tables where schemaname='public'")
  B=$("${SETUPPSQL[@]}" -tAc "select count(*) from pg_tables where schemaname='public'")
  [ "$A" = "$B" ] || { echo "setup_all.sql is out of date ($B vs $A tables) — run scripts/build-setup-sql.sh"; exit 1; }
  echo "setup    setup_all.sql loads in one transaction ($B tables)"
  for s in "$ROOT"/setup_*.sql; do
    [ "$s" = "$ROOT/setup_all.sql" ] && continue
    db="setup_$(basename "$s" .sql | tr -c 'a-z0-9_\n' '_')"
    psql -h "$WORK" -p "$PORT" -U postgres -d postgres -q -X -c "create database $db" >/dev/null
    BP=(psql -h "$WORK" -p "$PORT" -U postgres -d "$db" -v ON_ERROR_STOP=1 -q -X)
    "${BP[@]}" -f "$HERE/00_supabase_stub.sql"
    "${BP[@]}" -1 -f "$s"
    echo "setup    $(basename "$s") loads in one transaction (first stage: $("${BP[@]}" -tAc "select app_private.first_stage()"))"
  done
fi
echo "ALL DATABASE TESTS PASSED"
