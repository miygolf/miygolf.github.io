#!/usr/bin/env bash
# Applies every migration and runs the SQL test-suite against a throw-away local
# PostgreSQL cluster (no Docker, no Supabase account needed). Each test file runs in
# its own fresh database, so tests cannot affect each other.
# Usage: npm run test:db
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
PGBIN="${PGBIN:-$(dirname "$(command -v pg_ctl 2>/dev/null || ls /usr/lib/postgresql/*/bin/pg_ctl | tail -1)")}"
WORK="$(mktemp -d)"
PORT="${PGPORT_TEST:-55433}"
RUNAS=""
if [ "$(id -u)" = "0" ]; then RUNAS="runuser -u postgres --"; chown postgres "$WORK"; fi

cleanup() { $RUNAS "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

$RUNAS "$PGBIN/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
$RUNAS "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" start >/dev/null

admin() { psql -h "$WORK" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X "$@"; }
# roles are cluster-wide: create them once via the stub in the first database
n=0
fresh_db() {
  n=$((n + 1)); DB="t$n"
  admin -c "create database $DB" >/dev/null
  PSQL=(psql -h "$WORK" -p "$PORT" -U postgres -d "$DB" -v ON_ERROR_STOP=1 -q -X)
  "${PSQL[@]}" -f "$HERE/00_supabase_stub.sql"
  for f in "$ROOT"/migrations/*.sql; do "${PSQL[@]}" -f "$f"; done
  "${PSQL[@]}" -f "$HERE/01_test_helpers.sql"
}

for t in "$HERE"/[1-9]*.sql; do
  fresh_db
  case "$(basename "$t")" in
    [2-9]*) "${PSQL[@]}" -f "$HERE/02_fixtures.sql" ;;
  esac
  echo "test     $(basename "$t")"
  "${PSQL[@]}" -f "$t"
done

# Concurrency: two sessions race for the same slot / the same last credit. Exactly one may win.
fresh_db
"${PSQL[@]}" -f "$HERE/02_fixtures.sql"
ALICE=00000000-0000-0000-0000-00000000a11c; BOB=00000000-0000-0000-0000-0000000000b0
LOC=00000000-0000-0000-0000-000000000001; LT=00000000-0000-0000-0000-0000000000a1
as_client() { # uid, sql  -> runs the statement as that signed-in user in one transaction
  "${PSQL[@]}" -c "begin; select set_config('request.jwt.claims', '{\"sub\":\"$1\"}', true); set local role authenticated; $2; commit;" >/dev/null 2>&1
}
for day in 5 6 7 8 9; do
  as_client $ALICE "select public.create_booking(null,'$LT','$LOC',test.slot($day,'08:00'))" & pa=$!
  as_client $BOB   "select public.create_booking(null,'$LT','$LOC',test.slot($day,'08:00'))" & pb=$!
  ok=0; wait $pa && ok=$((ok+1)) || true; wait $pb && ok=$((ok+1)) || true
  held=$("${PSQL[@]}" -tAc "select count(*) from public.bookings where starts_at = test.slot($day,'08:00') and status = 'confirmed'")
  if [ "$ok" != "1" ] || [ "$held" != "1" ]; then echo "FAIL race on slot (day $day): winners=$ok held=$held"; exit 1; fi
done
echo "race     5 simultaneous double-booking attempts: exactly one winner each time"

# Heavy contention (pgbench starts all clients at the same instant): 24 sessions on one slot.
# One wins; EVERY loser must get the friendly slot_unavailable answer, never a raw deadlock (40P01) or
# serialization failure, and nothing is double-booked.
cat > "$WORK/race.pgbench" <<SQL
\\set u random(0, 1)
begin;
select set_config('request.jwt.claims', format('{"sub":"%s"}', case :u when 0 then '$ALICE' else '$BOB' end), true);
set local role authenticated;
select public.create_booking(null,'$LT','$LOC',test.slot(:day,'08:00'));
commit;
SQL
for day in $(seq 15 60); do
  out="$WORK/race.out"
  "$PGBIN/pgbench" -n -h "$WORK" -p "$PORT" -U postgres -d "$DB" -c 24 -j 24 -t 1 -D day=$day --verbose-errors -f "$WORK/race.pgbench" >"$out" 2>&1 || true
  held=$("${PSQL[@]}" -tAc "select count(*) from public.bookings where starts_at = test.slot($day,'08:00') and status = 'confirmed'")
  [ -n "${RACE_DEBUG:-}" ] && { echo "--- day $day"; grep -iE "error|fail|deadlock|transactions" "$out" | head -6; }
  bad=$(grep -c "ERROR" "$out" || true); friendly=$(grep -c "slot_unavailable" "$out" || true)
  if [ "$held" != "1" ] || [ "$bad" != "$friendly" ] || grep -qiE "deadlock|serializ" "$out"; then echo "FAIL heavy race (day $day): held=$held errors=$bad friendly=$friendly"; grep -E "ERROR|deadlock" "$out" | head -5; exit 1; fi
done
echo "race     46 rounds of 24 sessions on one slot: one winner, every loser gets slot_unavailable (no raw deadlocks)"

"${PSQL[@]}" -c "do \$\$ begin perform test.as_user('00000000-0000-0000-0000-0000000000c1'); perform public.assign_package('$ALICE','00000000-0000-0000-0000-0000000000b1'); perform public.adjust_credits((select id from public.client_packages limit 1), -4, 'leave one credit'); end \$\$" >/dev/null
for day in 11 12 13; do
  as_client $ALICE "select public.create_booking(null,'$LT','$LOC',test.slot($day,'08:00'),'package')" & pa=$!
  as_client $ALICE "select public.create_booking(null,'$LT','$LOC',test.slot($day,'09:30'),'package')" & pb=$!
  wait $pa || true; wait $pb || true
done
reserved=$("${PSQL[@]}" -tAc "select reserved_credits from public.client_packages")
held=$("${PSQL[@]}" -tAc "select count(*) from public.bookings where payment_mode = 'package' and status = 'confirmed'")
if [ "$reserved" != "1" ] || [ "$held" != "1" ]; then echo "FAIL last-credit race: reserved=$reserved package bookings=$held"; exit 1; fi
echo "race     two simultaneous bookings for the last credit: one reserved, never negative"

# The optional seed must load cleanly, twice (idempotent), on a fresh database.
fresh_db
"${PSQL[@]}" -f "$ROOT/seed.sql"; "${PSQL[@]}" -f "$ROOT/seed.sql"
echo "seed     loads cleanly and is idempotent ($("${PSQL[@]}" -tAc "select count(*) from public.locations") locations)"
echo "ALL DATABASE TESTS PASSED"
