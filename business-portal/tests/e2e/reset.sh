#!/usr/bin/env bash
# Empties the running local test stack in a few seconds (fresh schema, no logins, no files).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
P=(psql -h 127.0.0.1 -p 55441 -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X -o /dev/null)
export PGOPTIONS="-c client_min_messages=warning"
"${P[@]}" -c "drop schema if exists app cascade; drop schema public cascade; create schema public; grant usage on schema public to anon, authenticated, service_role; drop trigger if exists on_auth_user_created on auth.users; delete from auth.users;" \
  -c "do \$\$ declare p record; begin for p in select policyname from pg_policies where schemaname = 'storage' loop execute format('drop policy %I on storage.objects', p.policyname); end loop; end \$\$; set session_replication_role = replica; delete from storage.objects; delete from storage.buckets; set session_replication_role = origin;" \
  -c "alter default privileges in schema public grant all on tables to anon, authenticated, service_role; alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;"
# an argument: one complete set-up file instead of the separate migrations
if [ $# -gt 0 ]; then FILES=("$1"); else FILES=("$ROOT"/supabase/migrations/*.sql); fi
for f in "${FILES[@]}"; do "${P[@]}" -1 -f "$f"; done
"${P[@]}" -c "notify pgrst, 'reload schema'"; sleep 1
