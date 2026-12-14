#!/usr/bin/env bash
# Restores a backup made by backup-db.sh into a project whose structure is
# already set up (supabase/setup_all.sql, plus any later migrations).
# EVERY row in the public and app_private tables is replaced, in one
# transaction: if anything fails, nothing changes.
# Usage: scripts/restore-db.sh "<postgres connection string>" BACKUP_DIR
set -euo pipefail
. "$(dirname "$0")/db-url.sh"
DB="$(clean_db_url "${1:?connection string}")"
DIR="${2:?backup folder}"
[ -f "$DIR/data.sql" ] && [ -f "$DIR/auth.sql" ] || { echo "data.sql / auth.sql not found in $DIR" >&2; exit 1; }
# 1. empty the academy tables; 2. remove sign-in accounts (their sessions and
# tokens go with them); 3. load the backup with triggers off, so rows are
# restored exactly as they were (no notifications or audit rows are added).
psql "$DB" -v ON_ERROR_STOP=1 --single-transaction -q \
  -c "do \$\$ begin execute (select 'truncate table ' || string_agg(format('%I.%I', schemaname, tablename), ', ') || ' cascade'
        from pg_tables where schemaname in ('public', 'app_private')); end \$\$" \
  -c "delete from auth.users" \
  -c "set session_replication_role = replica" \
  -f "$DIR/auth.sql" \
  -f "$DIR/data.sql"
echo "restored from $DIR"
