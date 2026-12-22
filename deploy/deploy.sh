#!/usr/bin/env bash
# Deploys Lazo to the homelab: copies the sources, builds the image there, starts the three places,
# pins their keys into the desk's directory, starts the desk. ADR 0011.
#   pnpm deploy:homelab [ssh-target] [--sync-env] [--seed] [--repin]
#     ssh-target   default franciscodlx@nitro-lab (Tailscale on: MagicDNS)
#     --sync-env   copy YOUR local .env to the server (~/lazo/.env, mode 600): MUSE_* for the
#                  site-funded router and intake. Never printed. Passcodes are NOT taken from it.
#     --seed       register the fictional demo people (idempotent)
#     --repin      pin the places' keys again (only after a place's key was deliberately replaced)
# First run: creates ~/lazo/passcodes/<place>.env with a random STAFF_PASSCODE each (mode 600).
# To read one: ssh to the server and `cat ~/lazo/passcodes/<place>.env`.
set -euo pipefail
TARGET="franciscodlx@nitro-lab"
SYNC_ENV=false SEED=false REPIN=false
for arg in "$@"; do
  case "$arg" in
    --sync-env) SYNC_ENV=true ;;
    --seed) SEED=true ;;
    --repin) REPIN=true ;;
    *) TARGET="$arg" ;;
  esac
done
cd "$(dirname "$0")/.."
# shellcheck source=deploy/places.sh
source deploy/places.sh

echo "→ copying sources to $TARGET:~/lazo/src"
COPYFILE_DISABLE=1 tar --no-xattrs -czf - --exclude=node_modules --exclude=dist --exclude=.data --exclude=coverage \
  --exclude=test-results --exclude=playwright-report --exclude='*.pinned.json' \
  package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json eslint.base.mjs .prettierrc \
  Dockerfile .dockerignore packages apps vendor scripts docs/guidance deploy |
  ssh "$TARGET" 'rm -rf ~/lazo/src && mkdir -p ~/lazo/src && tar xzf - -C ~/lazo/src'

if $SYNC_ENV; then
  [ -f .env ] || { echo "No local .env"; exit 1; }
  echo "→ copying your .env to the server (mode 600; not printed)"
  ssh "$TARGET" 'umask 077; cat > ~/lazo/.env' <.env
fi

PLACE_IDS=$(for p in "${PLACES[@]}"; do read -r id _ _ <<<"$p"; printf '%s ' "$id"; done)
PIN_ARGS=$(pin_args)

echo "→ building and starting on the server"
ssh "$TARGET" PLACE_IDS="'$PLACE_IDS'" PIN_ARGS="'$PIN_ARGS'" SEED=$SEED REPIN=$REPIN bash -s <<'REMOTE'
set -euo pipefail
cd ~/lazo
umask 077
touch .env
mkdir -p passcodes
for id in $PLACE_IDS; do
  [ -f "passcodes/$id.env" ] || { echo "STAFF_PASSCODE=$(openssl rand -base64 24 | tr -d '/+=')" > "passcodes/$id.env"; echo "  new staff passcode for $id (cat ~/lazo/passcodes/$id.env)"; }
done
COMPOSE="docker compose -f src/deploy/compose.yaml"
$COMPOSE build -q
$COMPOSE up -d $PLACE_IDS
for port in 7331 7332 7333; do
  for _ in $(seq 1 60); do curl -sf "http://127.0.0.1:$port/healthz" >/dev/null && break; sleep 2; done
  curl -sf "http://127.0.0.1:$port/healthz" >/dev/null || { echo "  place on $port did not start"; $COMPOSE logs --tail 40; exit 1; }
done
echo "  places up"
# This script itself arrives on stdin: every `compose run` gets </dev/null, or it would read
# (and swallow) the rest of the script.
if [ "$REPIN" = true ] || ! $COMPOSE run --rm -T --no-deps desk test -f /data/directory.pinned.json </dev/null 2>/dev/null; then
  $COMPOSE run --rm -T desk node server/pin.mjs --directory /app/directory/production.json --out /data/directory.pinned.json $PIN_ARGS </dev/null
fi
$COMPOSE up -d desk
for _ in $(seq 1 60); do curl -sf http://127.0.0.1:7330/healthz | grep -q '"pinned":true' && break; sleep 2; done
curl -sf http://127.0.0.1:7330/healthz | grep -q '"pinned":true' || { echo "  desk did not start pinned"; $COMPOSE logs --tail 40 desk; exit 1; }
echo "  desk up, directory pinned"
$COMPOSE up -d portal
for _ in $(seq 1 60); do curl -sf http://127.0.0.1:7334/healthz >/dev/null && break; sleep 2; done
curl -sf http://127.0.0.1:7334/healthz >/dev/null || { echo "  portal did not start"; $COMPOSE logs --tail 40 portal; exit 1; }
echo "  portal up"
if [ "$SEED" = true ]; then
  for id in $PLACE_IDS; do
    case "$id" in albergue-norte) p=7331 ;; hospital-sur) p=7332 ;; *) p=7333 ;; esac
    $COMPOSE run --rm -T "$id" node server/seed.mjs --shelter "$id" --url "http://$id:$p" </dev/null
  done
fi
docker image prune -f >/dev/null
REMOTE

echo "→ public addresses"
for url in "$DESK_ORIGIN" "$PORTAL_ORIGIN" $(for p in "${PLACES[@]}"; do read -r _ _ origin <<<"$p"; echo "$origin"; done); do
  printf '  %-52s %s\n' "$url/healthz" "$(curl -s -o /dev/null -w '%{http_code}' "$url/healthz" || echo '---')"
done
echo "  (000 or 404 until the tunnel routes are applied: see docs/DEPLOY.md)"
# The sites' own AI (ADR 0017, 0021): one tiny real question through the desk's router, since the
# judges' Stage 1 check makes one too. It says who answered: Muse, Otari (the fallback) or nobody.
route=$(curl -s -m 60 -o /dev/null -D - -X POST "$DESK_ORIGIN/api/llm/v1/chat/completions" \
  -H 'content-type: application/json' -d '{"messages":[{"role":"user","content":"Reply with: ok"}],"stream":false}' \
  | tr -d '\r' | awk 'tolower($1)=="x-lazo-model-route:"{print $2} NR==1{code=$2} END{if(code!="200")print "failed:"code}')
ai=$(curl -s "$DESK_ORIGIN/api/llm/v1/status" || true)
case "$route" in
  primary) echo "  AI: answered by Muse (the site's own key)." ;;
  fallback) echo "  ⚠ AI: answered by the fallback (Otari); Muse is refusing: $ai" ;;
  *) echo "  ✗ AI: no answer ($route). The judges' Stage 1 check will fail. Status: $ai" ;;
esac
