#!/usr/bin/env bash
# Saves the business data into OUT_DIR:  data.sql (every table), auth.sql (logins, passwords are hashed), manifest.txt (row counts).
# The structure comes from supabase/setup_all.sql. Photos and logos are saved by scripts/files.mjs.
#   scripts/backup-db.sh "<postgres connection string>" OUT_DIR
# Treat the result as secret: it holds the whole books and personal data.
set -euo pipefail
. "$(dirname "$0")/db-url.sh"; DB="$(clean_db_url "${1:?connection string}")"; OUT="${2:?output folder}"; umask 077; mkdir -p "$OUT"
common=(--data-only --no-owner --no-privileges --quote-all-identifiers)
pg_dump "$DB" "${common[@]}" --schema=public --file="$OUT/data.sql" 2> >(grep -v "circular foreign-key\|^pg_dump: detail\|^pg_dump: hint" >&2)
pg_dump "$DB" "${common[@]}" --table=auth.users --table=auth.identities --file="$OUT/auth.sql"
psql "$DB" -XAtq > "$OUT/manifest.txt" <<'SQL'
select format('select %L || count(*) from public.%I', tablename || '=', tablename) from pg_tables where schemaname = 'public' order by tablename
\gexec
SQL
date -u +"taken=%Y-%m-%dT%H:%M:%SZ" >> "$OUT/manifest.txt"
echo "backup written to $OUT ($(du -sh "$OUT" | cut -f1))"
