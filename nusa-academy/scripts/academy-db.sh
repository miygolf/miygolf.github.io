#!/usr/bin/env bash
# Sets up, then keeps up to date, the database of another academy that runs this
# code (a separate Supabase project), e.g. Riise Golf Academy:
#   1. supabase/brands/guard.sql  refuses any database but this academy's; marks
#                                 a brand-new, empty project as it the first time
#   2. every migration it has not had yet (all of them the first time), each in
#      its own transaction
#   3. the first time only: supabase/brands/<brand>.sql (name, journey, receipts)
# Usage: scripts/academy-db.sh <brand> "<its connection string>" ["<Nusa's connection string>"]
# With Nusa's as well, it refuses when both are the same project.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
. "$HERE/db-url.sh"
BRAND="${1:?brand, e.g. riise}"
[ -f "$ROOT/supabase/brands/$BRAND.sql" ] || { echo "Unknown academy: $BRAND (no supabase/brands/$BRAND.sql)" >&2; exit 1; }
LABEL="$(printf '%s' "$BRAND" | tr a-z A-Z)_DB_URL"
DB="$(clean_db_url "${2:?connection string}" "$LABEL")"
if [ -n "${3:-}" ]; then
  NUSA="$(clean_db_url "$3")"
  who() { printf '%s' "$1" | sed -E 's#^[a-z]+://([^:@]+).*@([^/:?]+).*#\1@\2#'; }
  if [ "$(who "$DB")" = "$(who "$NUSA")" ]; then
    echo "${GITHUB_ACTIONS:+::error::}REFUSED: $LABEL is Nusa Golf's database. Use the $BRAND project's connection string." >&2
    exit 1
  fi
fi
PSQL=(psql "$DB" -v ON_ERROR_STOP=1 -q -X)

"${PSQL[@]}" -c "select set_config('academy.brand', '$BRAND', false)" -f "$ROOT/supabase/brands/guard.sql" >/dev/null

applied="$("${PSQL[@]}" -tA -c 'select name from academy_admin.migrations')"
for f in "$ROOT"/supabase/migrations/*.sql; do
  name="$(basename "$f")"
  if ! grep -qxF "$name" <<<"$applied"; then
    echo "migrate  $name"
    "${PSQL[@]}" -1 -f "$f" -c "insert into academy_admin.migrations (name) values ('$name')"
  fi
done

if [ -z "$applied" ]; then
  echo "settings brands/$BRAND.sql"
  "${PSQL[@]}" -1 -f "$ROOT/supabase/brands/$BRAND.sql"
fi
echo "$BRAND database is up to date ($("${PSQL[@]}" -tA -c 'select count(*) from academy_admin.migrations') migrations)."
