#!/usr/bin/env bash
# Real mini-Supabase for end-to-end tests: Postgres + GoTrue (auth) + PostgREST (API) + gateway.
# Usage: tests/e2e/stack.sh up|down      (needs Docker)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"
STATE=/tmp/coach-portal-e2e; PGPORT=55440
PGBIN="${PGBIN:-$(dirname "$(command -v pg_ctl 2>/dev/null || ls /usr/lib/postgresql/*/bin/pg_ctl | tail -1)")}"
RUNAS=""; [ "$(id -u)" = "0" ] && RUNAS="runuser -u postgres --"
SECRET="e2e-only-jwt-secret-at-least-32-characters-long"
psql_() { psql -h 127.0.0.1 -p $PGPORT -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X "$@"; }

down() {
  docker rm -f cp-gotrue cp-postgrest >/dev/null 2>&1 || true
  [ -f $STATE/gateway.pid ] && kill "$(cat $STATE/gateway.pid)" 2>/dev/null || true
  [ -d $STATE/data ] && $RUNAS "$PGBIN/pg_ctl" -D $STATE/data -m immediate stop >/dev/null 2>&1 || true
  rm -rf $STATE
}
[ "${1:-}" = "down" ] && { down; exit 0; }

down; mkdir -p $STATE; chmod 777 $STATE
$RUNAS "$PGBIN/initdb" -D $STATE/data -U postgres --auth=trust >/dev/null
$RUNAS "$PGBIN/pg_ctl" -D $STATE/data -o "-p $PGPORT -k $STATE -c listen_addresses=127.0.0.1" -l $STATE/pg.log start >/dev/null
for i in $(seq 30); do psql_ -c "select 1" >/dev/null 2>&1 && break; sleep 0.5; done

psql_ <<SQL
create role anon nologin noinherit; create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role authenticator login noinherit password 'authpw';
grant anon, authenticated, service_role to authenticator;
create schema if not exists extensions;
create schema if not exists auth;
create role supabase_auth_admin login createrole noinherit password 'authpw';
alter role supabase_auth_admin set search_path = auth;
alter schema auth owner to supabase_auth_admin;
grant create on database postgres to supabase_auth_admin;
grant usage on schema public, extensions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
SQL

# --- GoTrue creates the real auth schema and users table
docker run -d --name cp-gotrue --network host \
  -e GOTRUE_API_HOST=127.0.0.1 -e GOTRUE_API_PORT=9999 -e API_EXTERNAL_URL=http://127.0.0.1:54321 \
  -e GOTRUE_DB_DRIVER=postgres -e GOTRUE_DB_DATABASE_URL="postgres://supabase_auth_admin:authpw@127.0.0.1:$PGPORT/postgres?sslmode=disable" \
  -e DATABASE_URL="postgres://supabase_auth_admin:authpw@127.0.0.1:$PGPORT/postgres?sslmode=disable" \
  -e GOTRUE_SITE_URL=http://localhost:3100 -e GOTRUE_URI_ALLOW_LIST="http://localhost:3100/**" \
  -e GOTRUE_JWT_SECRET="$SECRET" -e GOTRUE_JWT_EXP=3600 -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role \
  -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true -e GOTRUE_DISABLE_SIGNUP=false \
  -e GOTRUE_SMTP_HOST=127.0.0.1 -e GOTRUE_SMTP_PORT=2500 -e GOTRUE_SMTP_ADMIN_EMAIL=admin@example.com \
  -e GOTRUE_RATE_LIMIT_EMAIL_SENT=1000 \
  public.ecr.aws/supabase/gotrue:v2.170.0 >/dev/null
for i in $(seq 60); do psql_ -tAc "select to_regclass('auth.users')" 2>/dev/null | grep -q users && curl -sf http://127.0.0.1:9999/health >/dev/null && break; sleep 1; done
curl -sf http://127.0.0.1:9999/health >/dev/null || { docker logs cp-gotrue | tail -20; echo "GoTrue did not start"; exit 1; }

# --- minimal storage tables (no storage-api in this stack: file uploads are NOT covered), then OUR migrations
psql_ <<SQL
create schema if not exists storage;
grant usage on schema auth, storage to anon, authenticated, service_role;
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[], created_at timestamptz default now());
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text not null, owner_id text, metadata jsonb, created_at timestamptz default now());
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to authenticated;
$(sed -n '/storage.foldername/,/^grant execute on function storage.foldername.*/p' "$ROOT/supabase/tests/00_supabase_stub.sql")
SQL
# Same definition Supabase ships: PostgREST passes the claims as one JSON setting.
psql_ -c "create or replace function auth.uid() returns uuid language sql stable as \$f\$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid \$f\$; grant execute on function auth.uid() to anon, authenticated, service_role;"
for f in "$ROOT"/supabase/migrations/*.sql; do psql_ -f "$f"; done

# --- PostgREST
docker run -d --name cp-postgrest --network host \
  -e PGRST_DB_URI="postgres://authenticator:authpw@127.0.0.1:$PGPORT/postgres" -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon \
  -e PGRST_JWT_SECRET="$SECRET" -e PGRST_SERVER_HOST=127.0.0.1 -e PGRST_SERVER_PORT=3001 \
  postgrest/postgrest:v12.2.3 >/dev/null
for i in $(seq 30); do curl -s -o /dev/null http://127.0.0.1:3001/ && break; sleep 1; done

( node "$HERE/gateway.cjs" >$STATE/gateway.log 2>&1 & echo $! >$STATE/gateway.pid )
sleep 1
# keys: HS256 JWTs signed with the shared secret (the "legacy" anon/service_role keys)
node -e '
const c=require("crypto"),s=process.argv[1];
const b=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const sign=r=>{const h=b({alg:"HS256",typ:"JWT"})+"."+b({role:r,iss:"supabase-demo",exp:4102444800});return h+"."+c.createHmac("sha256",s).update(h).digest("base64url")};
console.log("NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="+sign("anon")+"\nSUPABASE_SECRET_KEY="+sign("service_role"))' "$SECRET" > $STATE/env
echo "stack up. env in $STATE/env"
