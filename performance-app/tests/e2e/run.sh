#!/usr/bin/env bash
# Browser tests for the coaching screens against a REAL mini-Supabase (GoTrue + PostgREST + Postgres).
# Needs Docker, Playwright (global) and the stack scripts in ../coach-portal/tests/e2e.
# Usage: npm run test:e2e [approval|bookings|payments|calendar|sync|devices|maps|pro|watch|wear]   (default: all)
set -euo pipefail
cd "$(dirname "$0")/../.."
APP="$(pwd)"; STACK="$APP/../coach-portal/tests/e2e/stack.sh"
SCRIPTS=("${@:-approval bookings payments calendar sync devices maps pro watch wear}"); read -ra SCRIPTS <<<"${SCRIPTS[*]}"
OUT="$(mktemp -d)"; SRV=""
cleanup() { if [ -n "$SRV" ]; then pkill -f "vite preview --outDir $OUT/dist" 2>/dev/null || true; kill "$SRV" 2>/dev/null || true; fi; bash "$STACK" down >/dev/null 2>&1 || true; rm -rf "$OUT"; }
trap cleanup EXIT
# applies the migrations of THIS app (PGOPTIONS makes the btree_gist operator classes visible)
export PGOPTIONS="-c search_path=public,extensions"
MIG_DIR="$APP/supabase/migrations" PGNET_STUB=1 bash "$STACK" up >/dev/null
unset PGOPTIONS
. /tmp/coach-portal-e2e/env
VITE_SUPABASE_URL="$NEXT_PUBLIC_SUPABASE_URL" VITE_SUPABASE_ANON_KEY="$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY" npx vite build --outDir "$OUT/dist" >/dev/null
npx vite preview --outDir "$OUT/dist" --port 4173 --strictPort --bypass-lock >"$OUT/preview.log" 2>&1 &
SRV=$!
for _ in $(seq 1 30); do curl -sf -o /dev/null http://localhost:4173/ && break; sleep 1; done
status=0
for s in "${SCRIPTS[@]}"; do
  echo "######## $s"
  NODE_PATH="$(npm root -g)" node "tests/e2e/$s.e2e.cjs" || status=1
done
exit $status
