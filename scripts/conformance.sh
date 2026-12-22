#!/usr/bin/env bash
# The challenge's Stage 1 check (the one judges run), with a Chrome found automatically.
#   pnpm conformance https://lazo-albergue-norte.example/      # a published site
#   pnpm conformance http://localhost:7331/ --local-site --scripted-only   # a local build
# Optional: CONFORMANCE_OTARI_API_KEY (a low-limit key) for its one real model request.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -z "${CHROME:-}" ]]; then
  candidates=("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" "/Applications/Chromium.app/Contents/MacOS/Chromium")
  while IFS= read -r found; do candidates+=("$found"); done < <(
    find "$HOME/Library/Caches/ms-playwright" -path '*MacOS/Google Chrome for Testing' -type f 2>/dev/null | sort -r)
  candidates+=("$(command -v chromium || true)" "$(command -v google-chrome || true)")
  for candidate in "${candidates[@]}"; do
    if [[ -n "$candidate" && -x "$candidate" ]]; then CHROME="$candidate"; break; fi
  done
fi
# shellcheck disable=SC1090 # only the CONFORMANCE_*_API_KEY lines of .env
[[ -f .env ]] && set -a && source <(grep -E '^CONFORMANCE_[A-Z_]+_API_KEY=.' .env) && set +a
exec node vendor/agentic-web/conformance/check_site.mjs "$@" ${CHROME:+--chrome "$CHROME"}
