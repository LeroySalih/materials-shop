#!/usr/bin/env bash
# Proves that the server's settings (.env, which holds secrets) and its database copies (backups/)
# can't get into a Docker build: builds a throwaway image that copies everything, as the web image's
# build stage does, from a temporary folder with this repo's .dockerignore and made-up files only.
# Never reads the real .env or backups. Run by scripts/release-test.sh; needs Docker.
set -euo pipefail
cd "$(dirname "$0")/.."

TMP="$(mktemp -d)"
TAG="materials-shop-context-check:$$"
trap 'rm -rf "$TMP"; docker image rm -f "$TAG" >/dev/null 2>&1 || true' EXIT

cp .dockerignore "$TMP/"
mkdir -p "$TMP"/{backups,server/backups,.data,.data-e2e,src}
for f in .env .env.production server/.env backups/materials-shop-2026-01-01-00-00-00.db server/backups/copy.db \
  .data/materials-shop.db .data-e2e/materials-shop.db stray.db stray.db-wal; do
  echo "made-up, not a secret" > "$TMP/$f"
done
echo "needed by the build" > "$TMP/src/needed.txt"
# node:22-alpine is the image the real builds start from, so nothing extra is downloaded.
printf 'FROM node:22-alpine\nWORKDIR /context\nCOPY . .\n' > "$TMP/Dockerfile"

docker build -q -t "$TAG" "$TMP" >/dev/null
copied="$(docker run --rm "$TAG" find /context -type f)"
grep -qx /context/src/needed.txt <<<"$copied" || { echo "FAILED: the build did not get the source files" >&2; exit 1; }
if leaked="$(grep -E '/\.env|/backups/|/\.data|\.db' <<<"$copied")"; then
  printf 'FAILED: .dockerignore lets these into a Docker build:\n%s\n' "$leaked" >&2
  exit 1
fi
echo "OK  .env, backups and databases stay out of Docker builds"
