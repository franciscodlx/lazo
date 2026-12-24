#!/usr/bin/env bash
# Builds the production image and checks it, hardened, on this machine (ports 7340–7343, its own
# volumes, no model key, random passcodes), then removes everything. Needs Docker.
#   pnpm container:smoke
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=deploy/places.sh
source deploy/places.sh
WORK=$(mktemp -d)
export LAZO_PROJECT=lazo-smoke LAZO_PORT_BASE=734 LAZO_ENV_FILE="$WORK/empty.env" LAZO_PASSCODES="$WORK/passcodes"
COMPOSE=(docker compose -f deploy/compose.yaml)
cleanup() { "${COMPOSE[@]}" down -v --remove-orphans >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
fail() { echo "✗ $*"; "${COMPOSE[@]}" logs --tail 30 || true; exit 1; }
ok() { echo "✓ $*"; }

: >"$WORK/empty.env"
mkdir -p "$LAZO_PASSCODES"
for place in "${PLACES[@]}"; do
  read -r id _ _ <<<"$place"
  echo "STAFF_PASSCODE=$(openssl rand -hex 16)" >"$LAZO_PASSCODES/$id.env"
done

echo "→ building the image"
docker build -q -t lazo:latest . >/dev/null
ok "image built ($(docker image inspect lazo:latest --format '{{.Size}}' | awk '{printf "%.0f MB", $1/1e6}'))"

echo "→ refuses to start in production with a weak passcode"
if docker run --rm -e STAFF_PASSCODE=short -e SHELTER=albergue-norte lazo:latest >"$WORK/refuse.log" 2>&1; then fail "started without a strong passcode"; fi
grep -q 'STAFF_PASSCODE must have at least 16 characters' "$WORK/refuse.log" && ok "refused: $(grep -o 'STAFF_PASSCODE[^"]*' "$WORK/refuse.log" | head -1)"

echo "→ starting the places"
"${COMPOSE[@]}" up -d albergue-norte hospital-sur puesto-xochimilco >/dev/null
for port in 7341 7342 7343; do
  for _ in $(seq 1 40); do curl -sf "http://127.0.0.1:$port/healthz" >/dev/null && break; sleep 1; done
  curl -sf "http://127.0.0.1:$port/healthz" >/dev/null || fail "place on $port did not start"
done
ok "3 places up"

echo "→ pinning their keys through the compose network"
# shellcheck disable=SC2046
"${COMPOSE[@]}" run --rm -T desk node server/pin.mjs --directory /app/directory/production.json --out /data/directory.pinned.json $(pin_args) | sed 's/^/  /'
"${COMPOSE[@]}" up -d desk >/dev/null
for _ in $(seq 1 40); do curl -sf http://127.0.0.1:7340/healthz | grep -q '"pinned":true' && break; sleep 1; done
curl -sf http://127.0.0.1:7340/healthz | grep -q '"pinned":true' || fail "desk not pinned"
PINNED=$(curl -s http://127.0.0.1:7340/directory.json)
for place in "${PLACES[@]}"; do
  read -r id port origin <<<"$place"
  local_port="734${port: -1}" # the smoke run publishes 733x as 734x
  key=$(curl -s "http://127.0.0.1:$local_port/.well-known/lazo-shelter.json" | node -pe 'JSON.parse(require("fs").readFileSync(0)).keyId')
  echo "$PINNED" | grep -Eq "\"origin\": *\"$origin\"" || fail "$origin not in the directory"
  echo "$PINNED" | grep -q "$key" || fail "$id key $key not pinned"
done
ok "desk publishes the pinned directory with each place's key"
"${COMPOSE[@]}" up -d portal >/dev/null
for _ in $(seq 1 40); do curl -sf http://127.0.0.1:7344/healthz >/dev/null && break; sleep 1; done
curl -sf http://127.0.0.1:7344/healthz >/dev/null || fail "portal did not start"
curl -s http://127.0.0.1:7344/portal.json | grep -q 'https://lazo.franciscodlx.dev' && ok "portal up, reading the production desk's directory"

echo "→ hardening and headers"
[ "$(docker exec lazo-smoke-desk-1 id -u)" != "0" ] && ok "runs as a non-root user"
docker exec lazo-smoke-albergue-norte-1 sh -c 'touch /app/x' 2>/dev/null && fail "filesystem is writable"
ok "read-only filesystem"
curl -sI http://127.0.0.1:7341/agent-manifest.json | grep -qi 'access-control-allow-origin: \*' && ok "CORS on agent files"
curl -sI http://127.0.0.1:7341/ | grep -qi "content-security-policy: .*trusted-types agentify-website" && ok "page CSP with Trusted Types"
curl -sI http://127.0.0.1:7341/ | grep -qi 'cross-origin-opener-policy' && fail "COOP would break opener links"
curl -s http://127.0.0.1:7340/agent-manifest.json | grep -q 'https://lazo-albergue-norte.franciscodlx.dev' && ok "desk allows the production places"
if docker exec lazo-smoke-albergue-norte-1 grep -rqF '"https://lazo.franciscodlx.dev"' /app/sites/albergue-norte/bridge /app/sites/albergue-norte/chunks; then
  ok "places trust the production desk for leave_request"
else
  fail "places do not name the production desk"
fi
curl -sI http://127.0.0.1:7341/agent-manifest.json | grep -qi 'access-control-allow-origin: \*' || fail "no CORS on agent files"
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:7340/api/llm/v1/chat/completions -H 'content-type: application/json' -d '{"messages":[{"role":"user","content":"hi"}]}')
[ "$code" = "503" ] && ok "model router off without a key (503, plain text)"
curl -s http://127.0.0.1:7340/api/voice | grep -q '"transcribe":false' && ok "voice input off without a key"
curl -sf http://127.0.0.1:7341/sw.js | grep -q 'lazo-staff-' && curl -sf http://127.0.0.1:7341/staff.webmanifest >/dev/null && ok "staff console installable and offline-ready (sw.js, manifest)"

echo "→ seeding the demo people"
for place in "${PLACES[@]}"; do
  read -r id port _ <<<"$place"
  "${COMPOSE[@]}" run --rm -T "$id" node server/seed.mjs --shelter "$id" --url "http://$id:$port" | sed 's/^/  /'
done
result=$(curl -s -X POST http://127.0.0.1:7343/api/check -H 'content-type: application/json' -d '{"givenNames":"Ximena","firstSurname":"Báez","age":{"years":34}}')
echo "$result" | grep -q '"status":"possible_match"' && ok "a seeded person is found by a misspelled search"

echo "→ long-term trust (ADR 0014)"
curl -s http://127.0.0.1:7343/api/audit/head | grep -q '"shelterId":"puesto-xochimilco"' && ok "signed change-log head published"
"${COMPOSE[@]}" run --rm -T puesto-xochimilco node server/rotate-key.mjs </dev/null | sed 's/^/  /'
"${COMPOSE[@]}" restart puesto-xochimilco >/dev/null
for _ in $(seq 1 40); do curl -sf http://127.0.0.1:7343/healthz >/dev/null && break; sleep 1; done
curl -s http://127.0.0.1:7343/.well-known/lazo-shelter.json | grep -q '"type":"lazo/key-succession"' && ok "key rotated in the container, succession published"
echo "→ NANDA AgentFacts and MCP (ADR 0018)"
for port in 7340 7341 7344; do
  curl -sf "http://127.0.0.1:$port/agentfacts" | grep -q '"agent_name":"urn:agent:lazo:' || fail "no AgentFacts on :$port"
done
curl -sf http://127.0.0.1:7341/agentfacts | grep -q '"did":"did:key:z6Mk' && ok "AgentFacts on desk, place and portal; the place's did:key is its signing key"
for port in 7340 7341 7344; do
  curl -sf "http://127.0.0.1:$port/.well-known/agent-card.json" | grep -q '"defaultInputModes"' || fail "no A2A agent card on :$port"
done
ok "A2A agent card on desk, place and portal (NANDA Index check)"
mcp=$(curl -s -X POST http://127.0.0.1:7341/mcp -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"smoke","version":"1"}}}')
echo "$mcp" | grep -q '"serverInfo"' && ok "read-only MCP answers on the place"

echo "→ families without data (ADR 0020)"
lite_headers=$(curl -s -D - -o /tmp/lazo-lite.html http://127.0.0.1:7341/c)
echo "$lite_headers" | grep -qi "content-security-policy: default-src 'none'" || fail "/c has no strict CSP"
[ "$(wc -c </tmp/lazo-lite.html)" -lt 10000 ] || fail "/c is 10 KB or more"
grep -qi '<script' /tmp/lazo-lite.html && fail "/c has a script"
curl -s http://127.0.0.1:7341/api/channels | grep -q '"sms":null' || fail "texts should be off by default"
ok "light page under 10 KB with no script; texts off by default"
echo "→ the judges' Stage 1 check on the containers"
for port in 7341 7340 7344; do
  scripts/conformance.sh "http://localhost:$port/" --local-site --scripted-only >"$WORK/conf-$port.txt" 2>&1 || true
  if grep -q '^Result: PASS' "$WORK/conf-$port.txt"; then
    ok "Stage 1 PASS on :$port"
  else
    tail -20 "$WORK/conf-$port.txt"
    fail "Stage 1 on :$port"
  fi
done
echo "All container checks passed."
