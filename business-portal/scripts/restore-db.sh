#!/usr/bin/env bash
# Puts a backup made by backup-db.sh into a project whose structure is set up (supabase/setup_all.sql).
# It works only on an EMPTY portal: a database that already holds a business is refused, so real books cannot be overwritten.
# Everything happens in one transaction: if anything fails, nothing changes.
#   scripts/restore-db.sh "<postgres connection string>" BACKUP_DIR
set -euo pipefail
. "$(dirname "$0")/db-url.sh"; DB="$(clean_db_url "${1:?connection string}")"; DIR="${2:?backup folder}"
[ -f "$DIR/data.sql" ] && [ -f "$DIR/auth.sql" ] || { echo "data.sql or auth.sql not found in $DIR" >&2; exit 1; }
[ "$(psql "$DB" -XAtc "select (select count(*) from public.businesses) + (select count(*) from auth.users)")" = 0 ] || { echo "This project already holds a business or logins. Restore into a new project instead." >&2; exit 1; }
# Triggers are off while loading, so every row returns exactly as it was; the set-up's own rows (permissions) are replaced.
psql "$DB" -X -v ON_ERROR_STOP=1 --single-transaction -q -o /dev/null \
  -c "set session_replication_role = replica" \
  -c "do \$\$ begin execute (select 'truncate table ' || string_agg(format('public.%I', tablename), ', ') || ' cascade' from pg_tables where schemaname = 'public'); end \$\$" \
  -f "$DIR/auth.sql" -f "$DIR/data.sql"
psql "$DB" -XAtq > "$DIR/.after" <<'SQL'
select format('select %L || count(*) from public.%I', tablename || '=', tablename) from pg_tables where schemaname = 'public' order by tablename
\gexec
SQL
if ! diff <(grep -v '^taken=' "$DIR/manifest.txt") "$DIR/.after"; then rm -f "$DIR/.after"; echo "Row counts differ from the backup (see above)." >&2; exit 1; fi; rm -f "$DIR/.after"
psql "$DB" -XAtc "select case when bool_and((app.books_check(id) ->> 'ok')::boolean) then 'books agree after the restore' else 'WARNING: the books do not agree' end from public.businesses"
