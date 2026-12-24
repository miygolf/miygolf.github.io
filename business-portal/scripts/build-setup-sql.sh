#!/usr/bin/env bash
# Joins every migration into supabase/setup_all.sql, so that a new Supabase project is set up by pasting ONE file into the
# SQL Editor. Run it again after adding a migration (CI checks that the file is up to date).
set -euo pipefail
cd "$(dirname "$0")/.."; OUT="${1:-supabase/setup_all.sql}"
{
  echo "-- Business portal: complete database (made by scripts/build-setup-sql.sh from supabase/migrations)."
  echo "-- Supabase > SQL Editor > paste everything > Run. ONCE, on a NEW and empty project."
  for f in supabase/migrations/*.sql; do echo; echo "-- >>> $(basename "$f")"; cat "$f"; done
} > "$OUT"
echo "wrote $OUT ($(wc -l < "$OUT") lines)"
