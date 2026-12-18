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
  for f in "$WORK"/mig/*.sql; do PGOPTIONS="-c client_min_messages=warning -c search_path=public,extensions" "${PSQL[@]}" -f "$f" >/dev/null; done
  "${PSQL[@]}" -f "$HERE/01_test_helpers.sql"
  "${PSQL[@]}" -f "$HERE/02_fixtures.sql"
  echo "test     $(basename "$t")"
  "${PSQL[@]}" -f "$t" 2>&1 | sed -n -e 's/^psql:[^ ]* NOTICE:  //p' -e '/ERROR\|FAIL/p' -e '/PASSED/p'
done

# Concurrency: two students race for the same slot at the same instant. Exactly one may win, the other must get a clean refusal.
n=$((n + 1)); DB="t$n"
admin -c "create database $DB" >/dev/null
PSQL=(psql -h "$WORK" -p "$PORT" -U postgres -d "$DB" -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -f "$HERE/00_supabase_stub.sql"
for f in "$WORK"/mig/*.sql; do PGOPTIONS="-c client_min_messages=warning -c search_path=public,extensions" "${PSQL[@]}" -f "$f" >/dev/null; done
"${PSQL[@]}" -f "$HERE/01_test_helpers.sql" -f "$HERE/02_fixtures.sql"
COACH=00000000-0000-0000-0000-0000000000c1; ALICE=00000000-0000-0000-0000-00000000a11c; BOB=00000000-0000-0000-0000-0000000000b0
"${PSQL[@]}" -c "insert into public.coach_links (coach_id, student_id, status) values ('$COACH','$ALICE','approved'),('$COACH','$BOB','approved'); insert into public.booking_settings (coach_id) values ('$COACH'); insert into public.coach_availability (coach_id, weekday, start_time, end_time, location) select '$COACH', d, '09:00', '12:00', 'Range A' from generate_series(0,6) d;"
as_user() { "${PSQL[@]}" -c "begin; select set_config('request.jwt.claims', '{\"sub\":\"$1\"}', true); set local role authenticated; $2; commit;" >/dev/null 2>&1; }
for day in 3 4 5 6 7; do
  SLOT="(((now() at time zone 'Asia/Kuala_Lumpur')::date + $day + time '09:00') at time zone 'Asia/Kuala_Lumpur')"
  as_user $ALICE "select public.request_booking('$COACH', $SLOT, 'Range A', '')" & pa=$!
  as_user $BOB "select public.request_booking('$COACH', $SLOT, 'Range A', '')" & pb=$!
  ok=0; wait $pa && ok=$((ok+1)) || true; wait $pb && ok=$((ok+1)) || true
  held=$("${PSQL[@]}" -tAc "select count(*) from public.bookings where starts_at = $SLOT and status = 'requested'")
  if [ "$ok" != "1" ] || [ "$held" != "1" ]; then echo "FAIL race on day +$day: winners=$ok held=$held"; exit 1; fi
done
echo "race     5 simultaneous double-booking attempts: exactly one winner each time"

# setup_all.sql must contain every migration word for word (it is assembled by hand, so check it).
for f in "$ROOT"/migrations/*.sql; do
  python3 - "$f" "$ROOT/setup_all.sql" <<'PY' || { echo "FAIL setup_all.sql is missing the content of $(basename "$f")"; exit 1; }
import sys
mig=open(sys.argv[1]).read().strip(); allsql=open(sys.argv[2]).read()
# the "reload schema" call and the table-list query at the very end of a file are left out of setup_all on purpose
for tail in ("\n\nnotify pgrst, 'reload schema';", "\n\nselect table_name"):
    if tail in mig: mig = mig[:mig.index(tail)]
sys.exit(0 if mig in allsql else 1)
PY
done
echo "setup    setup_all.sql holds every migration unchanged"
# setup_all.sql is what gets pasted into Supabase: it must apply cleanly on a new database and again on top of itself.
n=$((n + 1)); DB="t$n"
admin -c "create database $DB" >/dev/null
PSQL=(psql -h "$WORK" -p "$PORT" -U postgres -d "$DB" -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -f "$HERE/00_supabase_stub.sql"
grep -v 'create extension if not exists pg_net' "$ROOT/setup_all.sql" > "$WORK/setup_all.sql"
for pass in 1 2; do PGOPTIONS="-c client_min_messages=warning -c search_path=public,extensions" "${PSQL[@]}" -f "$WORK/setup_all.sql" >/dev/null; done
echo "setup    setup_all.sql applies on a new database and again on top of itself"
# update_google_calendar.sql is pasted on top of a project that already has 001-009: it must apply twice and really change behaviour.
n=$((n + 1)); DB="t$n"
admin -c "create database $DB" >/dev/null
PSQL=(psql -h "$WORK" -p "$PORT" -U postgres -d "$DB" -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -f "$HERE/00_supabase_stub.sql"
for f in "$WORK"/mig/00[1-9]_*.sql; do PGOPTIONS="-c client_min_messages=warning -c search_path=public,extensions" "${PSQL[@]}" -f "$f" >/dev/null; done
grep -v 'create extension if not exists pg_net' "$ROOT/update_google_calendar.sql" > "$WORK/update_cal.sql"
for pass in 1 2; do PGOPTIONS="-c client_min_messages=warning -c search_path=public,extensions" "${PSQL[@]}" -f "$WORK/update_cal.sql" >/dev/null; done
tables=$("${PSQL[@]}" -tAc "select string_agg(table_name, ',' order by table_name) from information_schema.tables where table_schema='public' and table_name in ('coach_calendar','calendar_busy')")
[ "$tables" = "calendar_busy,coach_calendar" ] || { echo "FAIL update_google_calendar.sql did not create the tables ($tables)"; exit 1; }
python3 - "$ROOT/migrations/010_calendar_busy.sql" "$ROOT/update_google_calendar.sql" <<'PY' || { echo "FAIL update_google_calendar.sql does not hold migration 010 unchanged"; exit 1; }
import sys
mig=open(sys.argv[1]).read().strip(); mig=mig[:mig.rindex("notify pgrst, 'reload schema';")].rstrip()
sys.exit(0 if mig in open(sys.argv[2]).read() else 1)
PY
echo "update   update_google_calendar.sql applies on a 001-009 database, twice"
echo "ALL PASSED"
