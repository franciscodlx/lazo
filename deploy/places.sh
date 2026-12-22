# shellcheck shell=bash
# The demo places, shared by deploy.sh and container-smoke.sh: "<id> <port> <public origin>".
PLACES=(
  "albergue-norte 7331 https://lazo-albergue-norte.franciscodlx.dev"
  "hospital-sur 7332 https://lazo-hospital-sur.franciscodlx.dev"
  "puesto-xochimilco 7333 https://lazo-puesto-xochimilco.franciscodlx.dev"
)
export DESK_ORIGIN="https://lazo.franciscodlx.dev"
# Ayuda CDMX, the example portal that is not Lazo (ADR 0013).
export PORTAL_ORIGIN="https://lazo-ayuda.franciscodlx.dev"

# pin_args: the --resolve flags that let `pin` read each place inside the compose network.
pin_args() {
  local args=()
  for place in "${PLACES[@]}"; do
    read -r id port origin <<<"$place"
    args+=(--resolve "$origin=http://$id:$port")
  done
  echo "${args[@]}"
}
