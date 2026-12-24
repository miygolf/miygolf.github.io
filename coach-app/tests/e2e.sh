#!/usr/bin/env bash
# npm run test:e2e            player journey
# npm run test:e2e -- cloud   player + coach against real Supabase services (Docker)
set -euo pipefail
cd "$(dirname "$0")/.."; OUT=$(mktemp -d); PIDS=(); export NODE_PATH="$PWD/node_modules:$(npm root -g)"
trap 'for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null || true; done; rm -rf "$OUT"' EXIT
if [ "${1:-}" = cloud ]; then
  # The stack must be up: MIG_DIR=../performance-app/supabase/migrations PGNET_STUB=1 ../coach-portal/tests/e2e/stack.sh up, then supabase/001_ai_coach.sql on port 55440
  E=/tmp/coach-portal-e2e/env; [ -f $E ] || { echo "Start the stack first (see this file)"; exit 1; }; . $E
  VITE_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL VITE_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY npx vite build --outDir "$OUT" >/dev/null
  mkdir "$OUT/fn"; (cd "$OUT/fn" && npm init -y >/dev/null && npm i --silent @anthropic-ai/sdk@1.25.0 zod@4.6.7 @supabase/supabase-js@2)
  node --experimental-strip-types --no-warnings tests/e2e/fn-server.mjs $E 4390 "$OUT/fn" & PIDS+=($!)
else npx vite build --mode pages --outDir "$OUT/coach" >/dev/null; fi
node tests/e2e/serve.cjs "$OUT" 4181 & PIDS+=($!); sleep 1.5
if [ "${1:-}" = cloud ]; then CLOUD_BASE=http://localhost:4181/ node tests/e2e/cloud.cjs; else BASE=http://localhost:4181/coach/ node tests/e2e/player.cjs; fi
