#!/bin/sh
# Writes the runtime config the web app reads on startup, so one image works
# with any backend. Runs from the nginx image's /docker-entrypoint.d hook.
set -eu

json_escape() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'
}

cat > /usr/share/nginx/html/env.js <<JS
window.__NUVIO_ENV__ = {
  BACKEND_URL: "$(json_escape "${BACKEND_URL:-https://api.nuvio.tv}")",
  PUBLISHABLE_KEY: "$(json_escape "${PUBLISHABLE_KEY:-}")",
  ALLOW_CUSTOM_BACKEND: "$(json_escape "${ALLOW_CUSTOM_BACKEND:-true}")",
  APP_NAME: "$(json_escape "${APP_NAME:-Nuvio}")",
  BACKEND_FALLBACK_URL: "$(json_escape "${BACKEND_FALLBACK_URL:-}")",
  DEBRID_ENABLED: "$(json_escape "${DEBRID_ENABLED:-true}")",
  RATINGS_ENABLED: "$( [ -n "${MDBLIST_API_KEY:-}" ] && echo true || echo false )"
};
JS
echo "nuvio-web: backend ${BACKEND_URL:-https://api.nuvio.tv}"
