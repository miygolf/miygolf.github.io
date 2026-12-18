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
  docker rm -f cp-gotrue cp-postgrest cp-storage >/dev/null 2>&1 || true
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

# --- keys: HS256 JWTs signed with the shared secret (the "legacy" anon/service_role keys)
mkdir -p $STATE/storage-files; chmod 777 $STATE/storage-files
KEYS=$(node -e '
const c=require("crypto"),s=process.argv[1];
const b=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const sign=r=>{const h=b({alg:"HS256",typ:"JWT"})+"."+b({role:r,iss:"supabase-demo",exp:4102444800});return h+"."+c.createHmac("sha256",s).update(h).digest("base64url")};
console.log(sign("anon")+" "+sign("service_role"))' "$SECRET")
ANON_KEY=${KEYS% *}; SERVICE_KEY=${KEYS#* }

# --- REAL storage-api (private buckets, signed URLs, size/MIME limits). It creates the storage schema itself.
psql_ -c "create role supabase_storage_admin login superuser password 'authpw'; alter role supabase_storage_admin set search_path = storage, public"
# Same definition Supabase ships: PostgREST passes the claims as one JSON setting.
psql_ -c "create or replace function auth.uid() returns uuid language sql stable as \$f\$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid \$f\$; grant execute on function auth.uid() to anon, authenticated, service_role;"
docker run -d --name cp-storage --network host \
  -e SERVER_PORT=5000 -e SERVER_HOST=127.0.0.1 -e IS_MULTITENANT=false -e TENANT_ID=stub -e REGION=stub -e GLOBAL_S3_BUCKET=stub \
  -e DATABASE_URL="postgres://supabase_storage_admin:authpw@127.0.0.1:$PGPORT/postgres" -e DB_INSTALL_ROLES=false \
  -e ANON_KEY="$ANON_KEY" -e SERVICE_KEY="$SERVICE_KEY" -e AUTH_JWT_SECRET="$SECRET" -e PGRST_JWT_SECRET="$SECRET" \
  -e POSTGREST_URL=http://127.0.0.1:3001 -e STORAGE_BACKEND=file -e FILE_STORAGE_BACKEND_PATH=/var/lib/storage \
  -e DATABASE_SEARCH_PATH=storage,public -e UPLOAD_FILE_SIZE_LIMIT=524288000 -e ENABLE_IMAGE_TRANSFORMATION=false \
  -v $STATE/storage-files:/var/lib/storage \
  public.ecr.aws/supabase/storage-api:v1.14.6 >/dev/null
for i in $(seq 90); do psql_ -tAc "select to_regclass('storage.objects')" 2>/dev/null | grep -q objects && curl -sf http://127.0.0.1:5000/status >/dev/null && break; sleep 1; done
curl -sf http://127.0.0.1:5000/status >/dev/null || { docker logs cp-storage | tail -20; echo "storage-api did not start"; exit 1; }
# What Supabase's platform setup grants on the storage schema (storage-api itself does not)
psql_ -c "grant usage on schema storage, auth to anon, authenticated, service_role; grant all on all tables in schema storage to anon, authenticated, service_role; grant all on all sequences in schema storage to anon, authenticated, service_role; grant execute on all functions in schema storage to anon, authenticated, service_role; alter default privileges in schema storage grant all on tables to anon, authenticated, service_role;"
# MIG_DIR lets other apps in this repo (NGShot) reuse this stack with their own migrations.
# PGNET_STUB=1: this Postgres has no pg_net extension, so give the app a do-nothing net.http_post instead.
MIG_DIR="${MIG_DIR:-$ROOT/supabase/migrations}"
if [ "${PGNET_STUB:-}" = "1" ]; then
  psql_ -c "create schema if not exists net; create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb) returns bigint language sql as \$f\$ select 0::bigint \$f\$; grant usage on schema net to anon, authenticated, service_role;"
fi
for f in "$MIG_DIR"/*.sql; do
  if [ "${PGNET_STUB:-}" = "1" ]; then grep -v 'create extension if not exists pg_net' "$f" | psql_ -f -; else psql_ -f "$f"; fi
done

# --- PostgREST
docker run -d --name cp-postgrest --network host \
  -e PGRST_DB_URI="postgres://authenticator:authpw@127.0.0.1:$PGPORT/postgres" -e PGRST_DB_SCHEMAS=public -e PGRST_DB_ANON_ROLE=anon \
  -e PGRST_JWT_SECRET="$SECRET" -e PGRST_SERVER_HOST=127.0.0.1 -e PGRST_SERVER_PORT=3001 \
  postgrest/postgrest:v12.2.3 >/dev/null
for i in $(seq 30); do curl -s -o /dev/null http://127.0.0.1:3001/ && break; sleep 1; done

( node "$HERE/gateway.cjs" >$STATE/gateway.log 2>&1 & echo $! >$STATE/gateway.pid )
sleep 1
printf 'NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=%s\nSUPABASE_SECRET_KEY=%s\n' "$ANON_KEY" "$SERVICE_KEY" > $STATE/env
echo "stack up. env in $STATE/env"
