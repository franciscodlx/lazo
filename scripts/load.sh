#!/usr/bin/env bash
# Load and abuse tests with k6 (in Docker) against two throwaway places on this machine (ADR 0015):
#   7348  2000 fictional people, limits raised: how fast does matching answer under load?
#   7349  production limits: does one connection hammering get refused while others are served?
# Prints k6's summary; fails if a threshold fails. Needs Docker. No model, no real data.
#   pnpm load
set -euo pipefail
cd "$(dirname "$0")/.."
WORK=$(mktemp -d)
PIDS=()
cleanup() { for pid in "${PIDS[@]}"; do kill "$pid" 2>/dev/null || true; done; rm -rf "$WORK"; }
trap cleanup EXIT

pnpm --silent --filter @lazo/shelter build:site --shelter albergue-norte >/dev/null 2>&1 || true
SITE=apps/shelter/dist/sites/albergue-norte
start() { # port, extra env...
  local port=$1; shift
  (cd apps/shelter && env SHELTER=albergue-norte PORT="$port" DATA_DIR="$WORK/$port" SITE_DIR="../../$SITE" \
    STAFF_PASSCODE=load-test-passcode "$@" npx tsx src/main/server.ts >"$WORK/$port.log" 2>&1) &
  PIDS+=($!)
  for _ in $(seq 1 60); do curl -sf "http://127.0.0.1:$port/healthz" >/dev/null && return; sleep 1; done
  echo "place on $port did not start"; cat "$WORK/$port.log"; exit 1
}

echo "→ 2000 fictional people"
(cd apps/shelter && SHELTER=albergue-norte DATA_DIR="$WORK/7348" PEOPLE=2000 npx tsx scripts/load-fixture.ts)
start 7348 LIMIT_CHECKS_PER_MINUTE=100000
start 7349

K6=(docker run --rm -i --add-host=host.docker.internal:host-gateway -v "$PWD/loadtests:/scripts:ro" grafana/k6:0.57.0)
echo "→ capacity: up to 60 searches a second against 2000 people"
"${K6[@]}" run --quiet /scripts/check.js
echo "→ abuse: one connection, 50 searches a second, production limits"
"${K6[@]}" run --quiet /scripts/abuse.js
echo "Load tests passed."
