#!/usr/bin/env bash
# All browser tests: starts a local Supabase (Docker), builds the app against it, runs each part on a fresh database.
#   npm run test:e2e                     everything
#   npm run test:e2e operations pages    only these parts
set -euo pipefail
cd "$(dirname "$0")/../.."; E=/tmp/business-portal-e2e; PARTS=("$@"); [ $# -gt 0 ] || PARTS=(onboarding "acceptance android" "acceptance ios" operations planning pages link scan)
[ -f $E/env ] && psql -h 127.0.0.1 -p 55441 -U postgres -XAtc "select 1" >/dev/null 2>&1 || { bash tests/e2e/stack.sh up >/dev/null; STARTED=1; }
set -a; . $E/env; set +a; export NEXT_PUBLIC_SITE_URL=http://localhost:3100 SETUP_CODE=e2e-setup-code-0123 COACH_PORTAL_URL=http://127.0.0.1:54399 NODE_PATH="$(npm root -g):$(pwd)/node_modules"
if curl -s http://localhost:3100 >/dev/null; then echo "Port 3100 is in use. Stop that program first."; exit 1; fi
npx next build >$E/build.log 2>&1 || { tail -30 $E/build.log; exit 1; }
node node_modules/next/dist/bin/next start -p 3100 >$E/app.log 2>&1 & APP=$!
trap 'kill $APP 2>/dev/null || true; [ -z "${STARTED:-}" ] || bash tests/e2e/stack.sh down' EXIT
for i in $(seq 60); do curl -sf http://localhost:3100/api/health >/dev/null && break; sleep .5; done
status=0
for part in "${PARTS[@]}"; do set -- $part; bash tests/e2e/reset.sh; case $1 in acceptance) node tests/e2e/seed.mjs users >/dev/null;; operations | planning | pages | link | scan) node tests/e2e/seed.mjs >/dev/null;; esac
  node "tests/e2e/$1.e2e.cjs" ${2:-} || status=1; done
exit $status
