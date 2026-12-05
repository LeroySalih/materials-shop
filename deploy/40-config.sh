#!/bin/sh
# Writes /config.json from environment variables when the container starts, so one image works
# anywhere. Sign-in is always the school account (UMS), set up on the API (server/).
set -eu
json_escape() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'; }
cat > /usr/share/nginx/html/config.json <<JSON
{
  "quoteEmail": "$(json_escape "${QUOTE_EMAIL:-}")",
  "flags": $([ "${FLAGS:-on}" = "off" ] && echo false || echo true),
  "leaderboard": $([ "${LEADERBOARD:-on}" = "off" ] && echo false || echo true)
}
JSON
echo "materials-shop: config.json written (flags ${FLAGS:-on}, class games ${LEADERBOARD:-on})"
