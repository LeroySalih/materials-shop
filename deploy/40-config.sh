#!/bin/sh
# Writes /config.json from environment variables when the container starts,
# so one image works for any DINO server and callback URL.
set -eu
json_escape() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
cat > /usr/share/nginx/html/config.json <<JSON
{
  "dinoOrigin": "$(json_escape "${DINO_ORIGIN:-}")",
  "dinoClientId": "$(json_escape "${DINO_CLIENT_ID:-materials_shop}")",
  "callbackUrl": "$(json_escape "${CALLBACK_URL:-}")",
  "flags": $([ "${FLAGS:-on}" = "off" ] && echo false || echo true)
}
JSON
echo "materials-shop: config.json written (DINO ${DINO_ORIGIN:-off}, callback ${CALLBACK_URL:-off}, flags ${FLAGS:-on})"
