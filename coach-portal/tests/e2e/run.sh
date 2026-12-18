#!/usr/bin/env bash
# Full browser e2e: needs Docker + Playwright (global). Starts the mini-Supabase stack, builds the app
# against it, then runs each phase script on a FRESH database, and tears everything down.
# Usage: npm run test:e2e [phase3|phase4|phase5|phase6|phase7|phase8]   (default: all)
set -euo pipefail
cd "$(dirname "$0")/../.."
SCRIPTS=("${@:-phase3 phase4 phase5 phase6 phase7 phase8}"); read -ra SCRIPTS <<<"${SCRIPTS[*]}"
fresh() { bash tests/e2e/stack.sh down >/dev/null 2>&1 || true; bash tests/e2e/stack.sh up >/dev/null; }
fresh
set -a; . /tmp/coach-portal-e2e/env; set +a
export NEXT_PUBLIC_SITE_URL=http://localhost:3100
export CRON_SECRET=e2e-cron-secret-0123456789abcdef
npm run build >/dev/null
SRV=""
trap '[ -n "$SRV" ] && kill $SRV 2>/dev/null || true; bash tests/e2e/stack.sh down >/dev/null 2>&1 || true' EXIT
node node_modules/next/dist/bin/next start -p 3100 >/tmp/coach-portal-e2e-next.log 2>&1 &
SRV=$!
sleep 4
status=0
for s in "${SCRIPTS[@]}"; do
  echo "######## $s"
  [ "$s" != "${SCRIPTS[0]}" ] && fresh
  NODE_PATH="$(npm root -g):$(pwd)/node_modules" node "tests/e2e/$s.e2e.cjs" || status=1
done
exit $status
