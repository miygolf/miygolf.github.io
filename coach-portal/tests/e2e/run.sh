#!/usr/bin/env bash
# Full browser e2e: needs Docker + Playwright (global). Starts the mini-Supabase stack, builds
# the app against it, runs tests/e2e/phase3.e2e.cjs, then tears everything down.
set -euo pipefail
cd "$(dirname "$0")/../.."
bash tests/e2e/stack.sh down >/dev/null 2>&1 || true
bash tests/e2e/stack.sh up
set -a; . /tmp/coach-portal-e2e/env; set +a
export NEXT_PUBLIC_SITE_URL=http://localhost:3100
npm run build
npx next start -p 3100 >/tmp/coach-portal-e2e/next.log 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null || true; bash tests/e2e/stack.sh down >/dev/null 2>&1 || true' EXIT
sleep 4
NODE_PATH="$(npm root -g):$(pwd)/node_modules" node tests/e2e/phase3.e2e.cjs
