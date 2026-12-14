#!/usr/bin/env bash
# Resets the DEMO academy (a separate Supabase project) to fresh example data:
#   1. supabase/demo/guard.sql  refuses anything but the demo project; marks a
#                               brand-new, empty project as the demo
#   2. any migration the demo has not had yet (all of them the first time)
#   3. supabase/demo/reset.sql  wipes every person and record
#   4. supabase/demo/data.sql   example people, lessons, payments, coaching
# Usage: scripts/demo-reset.sh "<demo connection string>" ["<live connection string>"]
# With the live one as well, it refuses when both are the same project.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
. "$HERE/db-url.sh"
DB="$(clean_db_url "${1:?demo connection string}")"
if [ -n "${2:-}" ]; then
  LIVE="$(clean_db_url "$2")"
  who() { printf '%s' "$1" | sed -E 's#^[a-z]+://([^:@]+).*@([^/:?]+).*#\1@\2#'; }
  if [ "$(who "$DB")" = "$(who "$LIVE")" ]; then
    echo "${GITHUB_ACTIONS:+::error::}REFUSED: DEMO_DB_URL is the live academy's database. Use the demo project's connection string." >&2
    exit 1
  fi
fi
PSQL=(psql "$DB" -v ON_ERROR_STOP=1 -q -X)

"${PSQL[@]}" -f "$ROOT/supabase/demo/guard.sql"

applied="$("${PSQL[@]}" -tA -c 'select name from demo_admin.migrations')"
for f in "$ROOT"/supabase/migrations/*.sql; do
  name="$(basename "$f")"
  if ! grep -qxF "$name" <<<"$applied"; then
    echo "migrate  $name"
    "${PSQL[@]}" -1 -f "$f" -c "insert into demo_admin.migrations (name) values ('$name')"
  fi
done

"${PSQL[@]}" -1 -f "$ROOT/supabase/demo/reset.sql"
"${PSQL[@]}" -1 -f "$ROOT/supabase/demo/data.sql"
