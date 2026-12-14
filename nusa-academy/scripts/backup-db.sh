#!/usr/bin/env bash
# Dumps the academy's data (not the files in Storage) into OUT_DIR:
#   data.sql  rows of every table in the public and app_private schemas
#   auth.sql  sign-in accounts (auth.users, auth.identities; passwords are hashed)
# The structure comes from supabase/setup_all.sql, so only data is dumped.
# Usage: scripts/backup-db.sh "<postgres connection string>" OUT_DIR
# Treat the output as secret: it holds every student's personal data.
set -euo pipefail
. "$(dirname "$0")/db-url.sh"
DB="$(clean_db_url "${1:?connection string}")"
OUT="${2:?output folder}"
mkdir -p "$OUT"
common=(--data-only --no-owner --no-privileges --quote-all-identifiers)
pg_dump "$DB" "${common[@]}" --schema=public --schema=app_private --file="$OUT/data.sql"
pg_dump "$DB" "${common[@]}" --table=auth.users --table=auth.identities --file="$OUT/auth.sql"
psql "$DB" -tAc "select 'tables=' || count(*) from pg_tables where schemaname in ('public','app_private')" > "$OUT/manifest.txt"
psql "$DB" -tAq >> "$OUT/manifest.txt" <<'SQL'
select format('select %L || ''='' || count(*) from %I.%I', schemaname || '.' || tablename, schemaname, tablename)
from pg_tables where schemaname in ('public', 'app_private') order by schemaname, tablename
\gexec
SQL
date -u +"taken=%Y-%m-%dT%H:%M:%SZ" >> "$OUT/manifest.txt"
echo "backup written to $OUT ($(du -sh "$OUT" | cut -f1))"
