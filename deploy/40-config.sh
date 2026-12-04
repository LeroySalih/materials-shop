#!/bin/sh
# Writes /config.json from environment variables when the container starts,
# so one image works for any DINO server and callback URL.
set -eu
json_escape() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
cat > /usr/share/nginx/html/config.json <<JSON
{
  "authProvider": "$([ "${AUTH_PROVIDER:-legacy}" = "ums" ] && echo ums || echo legacy)",
  "dinoOrigin": "$(json_escape "${DINO_ORIGIN:-}")",
  "dinoClientId": "$(json_escape "${DINO_CLIENT_ID:-materials_shop}")",
  "callbackUrl": "$(json_escape "${CALLBACK_URL:-}")",
  "quoteEmail": "$(json_escape "${QUOTE_EMAIL:-}")",
  "flags": $([ "${FLAGS:-on}" = "off" ] && echo false || echo true),
  "leaderboard": $([ "${LEADERBOARD:-on}" = "off" ] && echo false || echo true)
}
JSON
case "${DINO_ORIGIN:-}" in
  ""|https://*) ;;
  *) echo "materials-shop: WARNING DINO_ORIGIN should be DINO's https:// address, not ${DINO_ORIGIN}" >&2 ;;
esac
echo "materials-shop: config.json written (sign-in ${AUTH_PROVIDER:-legacy}, DINO ${DINO_ORIGIN:-off}, callback ${CALLBACK_URL:-off}, flags ${FLAGS:-on}, leaderboard ${LEADERBOARD:-on})"
