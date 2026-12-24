#!/usr/bin/env bash
# Applies NGShot's migrations, then 001_ai_coach.sql twice, on a throw-away PostgreSQL, and checks who can see what.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; NG="$HERE/../../../performance-app/supabase"
PGBIN="${PGBIN:-$(dirname "$(ls /usr/lib/postgresql/*/bin/pg_ctl | tail -1)")}"; WORK="$(mktemp -d)"; RUNAS=""
if [ "$(id -u)" = "0" ]; then RUNAS="runuser -u postgres --"; chown postgres "$WORK"; fi
trap '$RUNAS "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT
$RUNAS "$PGBIN/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
$RUNAS "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p 55436 -k $WORK -c listen_addresses=''" -l "$WORK/log" start >/dev/null
P=(psql -h "$WORK" -p 55436 -U postgres -v ON_ERROR_STOP=1 -q -X); export PGOPTIONS="-c search_path=public,extensions"
"${P[@]}" -f "$NG/tests/00_supabase_stub.sql"
for f in "$NG"/migrations/*.sql; do grep -v 'create extension if not exists pg_net' "$f" | "${P[@]}" -f - >/dev/null 2>&1; done
for pass in 1 2; do "${P[@]}" -f "$HERE/../001_ai_coach.sql" 2>/dev/null | grep -c swing_ | sed 's/^/tables /'; done
"${P[@]}" -f "$NG/tests/01_test_helpers.sql" -f "$NG/tests/02_fixtures.sql"
"${P[@]}" -t -f "$HERE/access.sql" 2>&1 | sed -n -e 's/^psql:[^ ]* NOTICE:  //p' -e '/ERROR\|FAIL/p' -e '/PASSED/p' | tee "$WORK/out"
grep -q 'PASSED access' "$WORK/out"
