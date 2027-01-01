#!/usr/bin/env bash
# The tests a change must pass before it goes live (the "Tests" check, .github/workflows/tests.yml,
# runs it on every pull request into main and on main; run it yourself before saying something is
# ready). In order:
#   0. on GitHub Actions only (tests.yml is the same in every repo, with no setup steps): Node 22 if
#      the runner's Node is older, npm ci and Playwright's Chromium
#   1. npm run check: content validation, type check, unit and API tests
#   2. checks that .env and backups can't get into a Docker build (scripts/check-docker-context.sh),
#      then builds the Docker images (web: nginx + the built site, api: Node + SQLite)
#   3. starts the stack on a fresh, empty database with the standard seed (scripts/seed.mjs),
#      beside any live stack: own project, names, image tags, port and volume
#      (scripts/release-test/compose.yml), and a fake Keycloak discovery document
#   4. smoke test with curl: site up, key pages, API, the seed, sign-in redirect
#   5. npm run e2e (Playwright) against the running containers
#   6. tears everything down (also on failure), volume included
# Exits non-zero on any failure. Needs Docker with Compose 2.24+, Node 22, npm dependencies
# installed and Playwright's Chromium (npx playwright install --with-deps chromium).
#
#   RELEASE_TEST_PORT   host port for the site (default 18081, on 127.0.0.1 only)
#   RELEASE_TEST_EXTRA_COMPOSE  one more compose file on top, for this machine only (optional)
#   KEEP_STACK=1        leave the stack running at the end, to look at a failure
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${RELEASE_TEST_PORT:-18081}"
export RELEASE_TEST_PORT="$PORT"
BASE="http://127.0.0.1:$PORT"
FILES=(-f compose.yml -f scripts/release-test/compose.yml)
# One more compose file laid on top, for differences on this machine only (a build proxy, say).
[ -n "${RELEASE_TEST_EXTRA_COMPOSE:-}" ] && FILES+=(-f "$RELEASE_TEST_EXTRA_COMPOSE")
compose() { docker compose -p materials-shop-release-test "${FILES[@]}" "$@"; }
step() { printf '\n== %s\n' "$*"; }
fail() { echo "::error::release-test: $*" >&2; exit 1; }

TMP="$(mktemp -d)"
teardown() {
  local code=$?
  rm -rf "$TMP"
  if [ "$code" -ne 0 ]; then
    echo "--- container logs (last 60 lines each)"
    compose logs --no-color --tail 60 2>/dev/null || true
  fi
  if [ "${KEEP_STACK:-}" = "1" ]; then
    echo "KEEP_STACK=1: the stack is still up at $BASE (stop it: docker compose -p materials-shop-release-test down -v)"
  else
    compose down -v --remove-orphans >/dev/null 2>&1 || true
  fi
  if [ "$code" -eq 0 ]; then echo "release-test: PASSED"; else echo "release-test: FAILED (exit $code)" >&2; fi
}
trap teardown EXIT

node_major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }

# Node 22 from nodejs.org, checked against its published SHA-256, into a temporary folder on PATH.
install_node22() {
  local dist=https://nodejs.org/dist/latest-v22.x dir file
  dir="${RUNNER_TEMP:-$TMP}/node22"
  mkdir -p "$dir"
  curl -fsSL "$dist/SHASUMS256.txt" -o "$dir/SHASUMS256.txt"
  file=$(grep -o 'node-v22[.0-9]*-linux-x64\.tar\.xz' "$dir/SHASUMS256.txt" | sed -n 1p)
  [ -n "$file" ] || fail "no Node 22 linux-x64 build listed at $dist"
  curl -fsSL "$dist/$file" -o "$dir/$file"
  (cd "$dir" && grep " $file\$" SHASUMS256.txt | sha256sum -c -) || fail "Node download $file failed its checksum"
  tar -xJf "$dir/$file" -C "$dir"
  export PATH="$dir/${file%.tar.xz}/bin:$PATH"
}

if [ "${GITHUB_ACTIONS:-}" = "true" ]; then
  if [ "$(node_major)" -lt 22 ]; then step "Node 22 (the runner has $(node -v 2>/dev/null || echo none))"; install_node22; fi
  step "npm ci and Playwright's Chromium"
  npm ci
  npx playwright install --with-deps chromium
fi
[ "$(node_major)" -ge 22 ] || fail "needs Node 22 or newer (the API uses node:sqlite); this is $(node -v 2>/dev/null || echo none)"
[ -d node_modules ] || { step "npm ci"; npm ci; }

step "npm run check"
npm run check

step "Secrets and backups stay out of Docker builds"
scripts/check-docker-context.sh

step "Build the Docker images"
compose down -v --remove-orphans >/dev/null 2>&1 || true   # a stack left over from an earlier run
compose build

step "Fresh database with the seed"
# The seed runs in the API image (same Node, same SQLite) on the stack's new, empty volume. It is
# run twice to prove a second run is safe.
for _ in 1 2; do
  compose run --rm --no-deps -T -v "$PWD:/repo:ro" api node /repo/scripts/seed.mjs
done
compose run --rm --no-deps -T -v "$PWD:/repo:ro" api node /repo/scripts/seed.mjs --check

step "Start the stack"
compose up -d --wait --wait-timeout 120

step "Smoke test on $BASE"
# get <path> <expected status> [text the body must contain]
get() {
  local path="$1" want="$2" text="${3:-}" got
  got=$(curl -sS -o "$TMP/body" -D "$TMP/headers" -w '%{http_code}' --max-time 10 "$BASE$path") || fail "$path: no answer"
  [ "$got" = "$want" ] || { head -c 400 "$TMP/body" >&2; fail "$path: HTTP $got, wanted $want"; }
  if [ -n "$text" ] && ! grep -qF -- "$text" "$TMP/body"; then head -c 400 "$TMP/body" >&2; fail "$path: the page does not contain \"$text\""; fi
  echo "OK  $path ($got)${text:+ contains \"$text\"}"
}
get /healthz 200 "ok"
get / 200 "Materials Shop"
for page in /play /game /study /signin /host /teacher /terms /privacy /contact; do get "$page" 200 '<div id="root"'; done
# Security headers on every kind of answer (deploy/security-headers.conf): pages, the app, assets, the API.
asset=$(grep -o '/assets/[^"]*\.js' "$TMP/body" | sed -n 1p)   # sed reads all input: no SIGPIPE under pipefail
[ -n "$asset" ] || fail "no /assets/*.js script on /contact"
for path in / /play /contact "$asset" /api/health; do
  curl -sS -o /dev/null -D "$TMP/headers" --max-time 10 "$BASE$path" || fail "$path: no answer"
  for h in 'x-content-type-options: nosniff' 'referrer-policy: no-referrer' 'x-frame-options: deny'; do
    tr -d '\r' < "$TMP/headers" | grep -qix "$h" || fail "$path: header missing: $h"
  done
done
echo "OK  security headers on pages, assets and the API"
get /config.json 200 '"leaderboard": true'
get /api/health 200
get /api/modes 200 '"guest":true'
get /api/auth/session 200 '"signed_out"'
get /api/nothing-here 404
# The seed is in the running stack: its open quick game answers by code.
get /api/sessions/SEEDQK 200 '"open":true'
# Sign-in redirects to Keycloak (the fake discovery document) with this site's callback.
get /api/auth/login 302
location=$(grep -i '^location:' "$TMP/headers" | tr -d '\r' | cut -d' ' -f2-)
case "$location" in
  http://fake-idp:9000/realms/release-test/protocol/openid-connect/auth\?*) ;;
  *) fail "sign-in redirect went to: $location" ;;
esac
for part in "client_id=material-shop" "redirect_uri=http%3A%2F%2F127.0.0.1%3A$PORT%2Fapi%2Fauth%2Fcallback" "code_challenge_method=S256"; do
  [[ "$location" == *"$part"* ]] || fail "sign-in redirect lacks $part: $location"
done
echo "OK  sign-in redirects to Keycloak with this site's callback"
# The UK's addresses for the same two (SIGN_IN_PATH=/auth) reach the API, not the app's page.
get /auth/login 302
get "/auth/callback?state=none&code=none" 302
grep -qi '^location: /?signin_error=expired' "$TMP/headers" || fail "/auth/callback did not reach the API"

step "npm run e2e against the containers"
E2E_BASE_URL="$BASE" CI=true npm run e2e
