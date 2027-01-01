#!/usr/bin/env bash
# Applies every migration and runs the SQL tests on a throw-away local PostgreSQL (no Docker, no Supabase account).
# Each test file runs in its own fresh database. Usage: npm run test:db
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/.." && pwd)"
PGBIN="${PGBIN:-$(dirname "$(command -v pg_ctl 2>/dev/null || ls /usr/lib/postgresql/*/bin/pg_ctl | tail -1)")}"
WORK="$(mktemp -d)"; PORT="${PGPORT_TEST:-55436}"; RUNAS=""
if [ "$(id -u)" = "0" ]; then RUNAS="runuser -u postgres --"; chown postgres "$WORK"; fi
cleanup() { $RUNAS "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
$RUNAS "$PGBIN/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
$RUNAS "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" start >/dev/null
export PGHOST="$WORK" PGPORT="$PORT" PGUSER=postgres PGOPTIONS="-c client_min_messages=warning"
[ -n "${VERBOSE:-}" ] && export PGOPTIONS="-c client_min_messages=notice"
n=0
fresh() {
  n=$((n + 1)); DB="t$n"; psql -d postgres -qX -c "create database $DB"
  P=(psql -d "$DB" -v ON_ERROR_STOP=1 -q -X -o /dev/null)
  "${P[@]}" -f "$HERE/00_supabase_stub.sql"
  for f in "$ROOT"/migrations/*.sql; do "${P[@]}" -1 -f "$f"; done
  "${P[@]}" -f "$HERE/01_test_helpers.sql" -f "$HERE/02_fixtures.sql"
}
val() { psql -d "$DB" -v ON_ERROR_STOP=1 -tAqX -c "$1"; }
for t in "$HERE"/[1-9]*.sql; do fresh; echo "test     $(basename "$t")"; "${P[@]}" -f "$t"; done

# ---- two people at the same moment
OWNER=00000000-0000-0000-0000-0000000000a1
as_owner() { psql -d "$DB" -v ON_ERROR_STOP=1 -tAqX -c "begin; select set_config('request.jwt.claims', '{\"sub\":\"$OWNER\"}', true); set local role authenticated; $1; commit;" >/dev/null 2>"$WORK/err.$2"; }
fresh
BIZ=$(val "select test.biz()"); PROD=$(val "select test.prod('DRV-X')"); BANK=$(val "select test.bank()"); CUST=$(val "select test.cust('Beng')")
as_owner "select public.adjust_stock('$BIZ', '{\"kind\":\"opening\",\"product_id\":\"$PROD\",\"quantity\":\"1\",\"unit_cost\":\"1000\"}', gen_random_uuid())" 0
SALE="{\"customer_id\":\"$CUST\",\"items\":[{\"product_id\":\"$PROD\",\"quantity\":\"1\",\"unit_price\":\"1500\"}]}"
pids=(); for i in $(seq 12); do as_owner "select public.create_sale('$BIZ', '$SALE', gen_random_uuid())" "$i" & pids+=($!); done
ok=0; for p in "${pids[@]}"; do wait "$p" && ok=$((ok + 1)) || true; done
[ "$ok" = 1 ] && [ "$(val "select count(*) from sales where status='invoiced'")" = 1 ] || { echo "FAIL last item sold $ok times"; cat "$WORK"/err.*; exit 1; }
! grep -l deadlock "$WORK"/err.* || { echo "FAIL deadlock"; exit 1; }
echo "race     12 people sell the last driver: exactly one sale"
INV=$(val "select id from invoices limit 1"); KEY=$(val "select gen_random_uuid()")
PAY="{\"customer_id\":\"$CUST\",\"amount\":\"1500\",\"method\":\"cash\",\"bank_account_id\":\"$BANK\",\"allocations\":[{\"invoice_id\":\"$INV\",\"amount\":\"1500\"}]}"
pids=(); for i in $(seq 8); do as_owner "select public.receive_payment('$BIZ', '$PAY', '$KEY')" "$i" & pids+=($!); done
ok=0; for p in "${pids[@]}"; do wait "$p" && ok=$((ok + 1)) || true; done
[ "$ok" = 8 ] && [ "$(val "select count(*) from payments")" = 1 ] || { echo "FAIL same payment sent 8 times: ok=$ok rows=$(val 'select count(*) from payments')"; cat "$WORK"/err.*; exit 1; }
echo "race     the same payment sent 8 times at once: recorded once"
val "update businesses set financial_year_start = extract(month from app.today())" >/dev/null
as_owner "select public.save_student('$BIZ', '{\"customer_id\":\"$CUST\"}')" 0; Y=$(val "select date_trunc('month', app.today())::date")
OPEN="{\"date\":\"$Y\",\"saved_on\":\"$Y\",\"items\":[{\"customer_id\":\"$CUST\",\"ref\":\"pack:1\",\"kind\":\"lessons\",\"name\":\"10 Lessons\",\"left\":\"8\",\"value\":\"1600\",\"paid\":\"1100\"}]}"
pids=(); for i in $(seq 8); do as_owner "select public.add_opening_lessons('$BIZ', '$OPEN', gen_random_uuid())" "$i" & pids+=($!); done
ok=0; for p in "${pids[@]}"; do wait "$p" && ok=$((ok + 1)) || true; done
[ "$ok" = 8 ] && [ "$(val "select count(*) from invoices where opening_ref is not null")" = 1 ] || { echo "FAIL opening balances sent 8 times: ok=$ok"; cat "$WORK"/err.*; exit 1; }
echo "race     the same opening balances sent 8 times at once: added once"
[ "$(val "select (app.books_check(test.biz()) ->> 'ok')")" = t ] || [ "$(val "select (app.books_check(test.biz()) ->> 'ok')")" = true ] || { echo "FAIL books after races"; exit 1; }
[ "$(val "select count(*) from (select split_part(journal_number,'-',3)::int n, row_number() over (partition by split_part(journal_number,'-',2) order by journal_number) r from journal_entries) q where n<>r")" = 0 ] || { echo "FAIL gap in journal numbers"; exit 1; }
echo "numbers  journal numbers have no gaps after failed attempts"
echo "ALL DATABASE TESTS PASSED"
