#!/usr/bin/env bash
# Checks supabase_two_step.sql with a throwaway local PostgreSQL and the real API server (PostgREST in Docker). Never touches the real project.
# Usage: bash outsource/tests/two-step.test.sh
set -euo pipefail
R="$(cd "$(dirname "$0")/../.." && pwd)"; NG="$R/performance-app/supabase"
BIN="$(dirname "$(ls /usr/lib/postgresql/*/bin/pg_ctl | tail -1)")"; W="$(mktemp -d)"; P=55471; A=55472; C="two-step-$$"
AS=""; [ "$(id -u)" = 0 ] && { AS="runuser -u postgres --"; chown postgres "$W"; }
trap 'docker rm -f $C >/dev/null 2>&1 || true; $AS "$BIN/pg_ctl" -D "$W/d" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$W"' EXIT
$AS "$BIN/initdb" -D "$W/d" -U postgres --auth=trust >/dev/null
$AS "$BIN/pg_ctl" -w -D "$W/d" -o "-p $P -k $W -c listen_addresses=127.0.0.1" -l "$W/log" start >/dev/null
q() { PGOPTIONS="-c client_min_messages=warning -c search_path=public,extensions" psql -h 127.0.0.1 -p $P -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X -At "$@"; }
O=00000000-0000-0000-0000-000000000001; B=00000000-0000-0000-0000-000000000002; H=00000000-0000-0000-0000-000000000003
q -f "$NG/tests/00_supabase_stub.sql"
q -c "create role authenticator login noinherit; grant anon, authenticated, service_role to authenticator;
create function auth.jwt() returns jsonb language sql stable as \$\$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb \$\$; grant execute on function auth.jwt() to public;
create table auth.mfa_factors (user_id uuid, status text);"
for f in "$NG"/migrations/*.sql; do grep -v 'create extension if not exists pg_net' "$f" | q >/dev/null; done
q -f "$R/outsource/supabase_setup.sql" >/dev/null
for f in capture pro couple; do q -f "$R/planner/supabase_$f.sql" >/dev/null; done
q -c "create table if not exists public.planner_push_devices (user_id uuid); create table if not exists public.planner_push_queue (k text);"
q -f "$R/planner/supabase_mfa.sql" >/dev/null
q -c "insert into auth.users (id, email) values ('$O','o@demo'),('$B','b@demo'),('$H','h@demo');
insert into auth.mfa_factors values ('$O','verified'),('$H','unverified');
insert into public.outsource_records (user_id, col, id, data, u) select u::uuid, c, 'x', '{}', 1 from unnest(array['$O','$B','$H']) u, unnest(array['portal','claim','pln_tx']) c;"
docker run -d --rm --name "$C" --network host -e PGRST_DB_URI="postgres://authenticator@127.0.0.1:$P/postgres" -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon \
  -e PGRST_JWT_SECRET=throwaway-secret-of-32-characters-min -e PGRST_SERVER_PORT=$A postgrest/postgrest:v13.0.7 >/dev/null
P=$P A=$A O=$O B=$B H=$H SQL="$R/outsource/supabase_two_step.sql" node "$R/outsource/tests/two-step.test.mjs"
