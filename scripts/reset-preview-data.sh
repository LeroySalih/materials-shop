#!/usr/bin/env bash
# Reset the PREVIEW's data (materials-preview.mr-salih.org): wipe the preview database and load the
# standard made-up data from scripts/seed.mjs again. Run it on the coding server, in the preview
# folder, as the deploy user. From a Mac:
#   ssh -t coding 'cd /srv/preview/materials-shop && sudo -u deploy bash scripts/reset-preview-data.sh'
# It asks first; --yes skips the question. It only ever touches the preview's own compose project
# and volume (materials-shop-preview, deploy/preview.compose.yml), never the live site or its data.
set -euo pipefail
cd "$(dirname "$0")/.."

project=$(sed -n 's/^name: *//p' deploy/preview.compose.yml)
[ "$project" = "materials-shop-preview" ] || { echo "Refusing: deploy/preview.compose.yml is not the preview project (got '$project')." >&2; exit 1; }

if [ "${1:-}" != "--yes" ]; then
  read -r -p "Wipe the preview database ($project) and seed it again? Type yes: " answer
  [ "$answer" = "yes" ] || { echo "Nothing changed."; exit 1; }
fi

exec bash scripts/preview.sh --reset
