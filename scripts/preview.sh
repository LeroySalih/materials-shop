#!/usr/bin/env bash
# The preview copy on the coding server: run by its dashboard agent after it has checked out the
# pushed claude/* branch in this folder.
#   scripts/preview.sh           rebuild and restart; seed the database if it has no seed yet
#   scripts/preview.sh --reset   also wipe the preview database and seed it again
#                                (run by scripts/reset-preview-data.sh, which asks first)
# Its own compose project (deploy/preview.compose.yml), so it never touches a live stack or its
# data. Exits non-zero if the preview does not come up.
set -euo pipefail
cd "$(dirname "$0")/.."
compose() { docker compose -f compose.yml -f deploy/preview.compose.yml "$@"; }
seed() { compose run --rm --no-deps -T -v "$PWD:/repo:ro" api node /repo/scripts/seed.mjs "$@"; }

compose build
if [ "${1:-}" = "--reset" ]; then
  echo "== Reset: wiping the preview database"
  compose down -v --remove-orphans   # this project's own volume only (materials-shop-preview_api-data)
fi
compose up -d --remove-orphans --wait --wait-timeout 120
seed --check >/dev/null 2>&1 || { echo "== Seeding the preview database"; seed; }

# Smoke test from inside the web container (the preview has no host port).
check() { compose exec -T web wget -qO /dev/null "http://127.0.0.1:8080$1" && echo "OK  $1" || { echo "FAILED  $1"; exit 1; }; }
check /healthz
check /api/health
check /play
echo "OK: preview is up at commit $(git rev-parse --short HEAD)"
