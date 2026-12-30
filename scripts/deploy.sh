#!/usr/bin/env bash
# Deploy the latest code on the live server (dino.ksa, folder following main). Run by the dashboard
# agent (app material-shop) once Leroy has approved the deploy on the dashboard:
#   1. back up the SQLite database to ./backups/ (a consistent copy, checked, old ones pruned). Not in
#      the UK: only the dashboard makes and restores backups there (design rules 9 and 31), so this
#      deletes the copies earlier deploys left once they are 14 days old
#   2. git pull (fast-forward only), on the branch the dashboard deploys (DEPLOY_BRANCH, main; the
#      folder switches to it first if it is still on the old prod branch)
#   3. rebuild and restart the containers, then wait until the game, the API and the key pages answer;
#      if they don't, roll back: the previous images and the database from step 1 (if any) come back, and the
#      script still exits non-zero so the dashboard reports the deploy as failed
#   4. prune unused Docker images and the build cache to free disk space (never volumes)
#
# Usage: ./scripts/deploy.sh            (from anywhere; it works in the repo it lives in)
# Settings (environment variables):
#   KEEP_BACKUPS=14   how many deploy backups to keep in ./backups/
#   SKIP_PRUNE=1      leave the build cache alone (next build is faster, uses more disk)
#
# Stops at the first failure: if the backup fails, nothing is pulled or rebuilt.
# Never runs `docker compose down -v`, which would delete the database volume.

set -euo pipefail

main() {
  cd "$(dirname "$0")/.."
  local repo_dir backups keep stamp tmp_in_volume out before after had_images=0
  repo_dir="$(pwd)"
  backups="$repo_dir/backups"
  keep="${KEEP_BACKUPS:-14}"
  stamp="$(date +%Y-%m-%d-%H-%M-%S)"

  # One deploy at a time.
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$repo_dir/.deploy.lock"
    flock -n 9 || die "Another deploy is running."
  fi

  # ---- 1. Back up the database -------------------------------------------------------------
  if in_uk; then
    step "Not backing up the database here: in the UK the dashboard makes the backups"
    if [ -d "$backups" ]; then find "$backups" -maxdepth 1 -name 'materials-shop-*.db' -mtime +13 -print -delete; fi
  else
    step "Backing up the database"
    mkdir -p "$backups"
    if ! docker image inspect materials-shop-api:latest >/dev/null 2>&1; then
      echo "No API image yet (first deploy?), so there is no database to back up."
    else
      # A throwaway container from the API image, with the database volume mounted, takes the
      # backup. It does not need the API itself to be running (or healthy: a broken release that
      # crash-loops can still be backed up and then fixed by this deploy). VACUUM INTO gives a
      # consistent copy even while the API is writing.
      tmp_in_volume="/data/deploy-backup-$stamp.db"
      out="$backups/materials-shop-$stamp.db"
      local log code
      set +e
      log="$(docker compose run --rm --no-deps -T --user root -v "$backups:/out" api sh -c \
        "node backup.mjs '$tmp_in_volume' && cp '$tmp_in_volume' '/out/$(basename "$out")'; code=\$?; rm -f '$tmp_in_volume'; chown \"\$(stat -c %u:%g /out)\" '/out/$(basename "$out")' 2>/dev/null; exit \$code" 2>&1)"
      code=$?
      set -e
      printf '%s\n' "$log"
      if [ "$code" -eq 2 ]; then
        echo "The API has no database yet, so there is nothing to back up."
      elif [ "$code" -ne 0 ]; then
        rm -f -- "$out"
        die "Backup failed (exit $code). Nothing was pulled or rebuilt."
      else
        [ -s "$out" ] || die "Backup copy $out is empty. Nothing was pulled or rebuilt."
        echo "Saved $out ($(du -h "$out" | cut -f1))"
        # Keep the newest $keep deploy backups.
        ls -1t "$backups"/materials-shop-*.db 2>/dev/null | tail -n +"$((keep + 1))" | while read -r old; do
          echo "Removing old backup $(basename "$old")"
          rm -f -- "$old"
        done
      fi
    fi
  fi

  # ---- 2. Pull the code ----------------------------------------------------------------------
  step "Pulling the latest code"
  before="$(git rev-parse --short HEAD)"
  follow_branch "${DEPLOY_BRANCH:-}"
  git pull --ff-only
  after="$(git rev-parse --short HEAD)"
  if [ "$before" = "$after" ]; then
    echo "Already up to date at $after; rebuilding anyway."
  else
    echo "Updated $before -> $after:"
    # git's own -20, not a pipe into head: with pipefail, head closing the pipe early kills git
    # (SIGPIPE, exit 141) and fails the deploy whenever more than 20 commits come in.
    git log --oneline -20 "$before..$after"
  fi

  # ---- 3. Build and restart ------------------------------------------------------------------
  step "Building and restarting the containers"
  # Keep the running version's images, so a failed deploy can go back to them.
  if docker image inspect materials-shop:latest materials-shop-api:latest >/dev/null 2>&1; then
    docker tag materials-shop:latest materials-shop:previous
    docker tag materials-shop-api:latest materials-shop-api:previous
    had_images=1
  fi
  if ! docker compose up -d --build --remove-orphans || ! healthy; then
    rollback "$before" "${out:-}"
  fi

  # ---- 4. Free disk space --------------------------------------------------------------------
  if [ "${SKIP_PRUNE:-}" = "1" ]; then
    step "Skipping the build cache prune (SKIP_PRUNE=1)"
  else
    step "Pruning unused images and the Docker build cache (volumes are never touched)"
    # Images first: with Docker's containerd image store the build cache backs the images, so
    # it stays "in use" (and unprunable) until the old images that hold it are removed.
    # -a removes every image no container uses (running or stopped), not just dangling ones.
    docker image prune -af
    docker builder prune -af
  fi
  docker system df

  step "Deployed $after"
}

# Live follows the branch the dashboard deploys. Only main (now) or prod (the old flow) can be live.
# Runs after the backup, so a switch that goes wrong still rolls back to that database.
follow_branch() {
  local want="$1" have
  [ -n "$want" ] || return 0
  case "$want" in main|prod) ;; *) die "Live can't follow the branch '$want' (only main)." ;; esac
  have="$(git rev-parse --abbrev-ref HEAD)"
  [ "$have" = "$want" ] && return 0
  [ -z "$(git status --porcelain --untracked-files=no)" ] || die "This folder has changed files; sort them out first (nothing was changed)."
  echo "This folder was on '$have'; switching it to follow '$want'."
  git fetch -q origin "+refs/heads/$want:refs/remotes/origin/$want"
  git checkout -q -B "$want" --track "origin/$want"
}

# This copy of the site is the UK's: its address, from the environment or .env, ends in .mr-salih.uk.
in_uk() {
  local origin="${APP_ORIGIN:-}"
  if [ -z "$origin" ] && [ -f .env ]; then origin="$(sed -n 's/^APP_ORIGIN=//p' .env | tail -n 1 | tr -d "\"' \r")"; fi
  case "${origin%/}" in *.mr-salih.uk) return 0 ;; *) return 1 ;; esac
}

step() { printf '\n==> %s\n' "$*"; }
die() { printf '\nDEPLOY FAILED: %s\n' "$*" >&2; exit 1; }

# The checks after a deploy (and after a rollback): the game, the API with its database, a key
# page, and that sign-in answers: it sends people to Keycloak, or back to the front page while UMS has
# school accounts off.
healthy() {
  wait_for "http://127.0.0.1:8081/healthz" "the game" &&
    wait_for "http://127.0.0.1:8081/api/health" "the API and its database" &&
    wait_for "http://127.0.0.1:8081/play" "the play page" &&
    sign_in_redirects
}

sign_in_redirects() {
  local code
  code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 http://127.0.0.1:8081/api/auth/login || true)"
  if [ "$code" = "302" ]; then echo "OK: sign-in answers with a redirect"; return 0; fi
  echo "Sign-in answered HTTP $code instead of a redirect."
  return 1
}

# Put the version that ran before this deploy back: its images, and the database as backed up in
# step 1 (the new version may have migrated it). With no copy (the UK) the database stays as it is, so a
# migration must leave a database the version before can still use. The code folder stays at the new commit, so the
# next deploy of a fixed release just pulls on top.
rollback() {
  local was="$1" backup="$2"
  step "ROLLING BACK to $was"
  docker compose logs --tail 40 || true
  [ "$had_images" = "1" ] || die "The new version failed its checks and there is no earlier version to go back to."
  docker compose stop api || true
  docker tag materials-shop:previous materials-shop:latest
  docker tag materials-shop-api:previous materials-shop-api:latest
  if [ -n "$backup" ] && [ -s "$backup" ]; then
    docker compose run --rm --no-deps -T --user root -v "$(dirname "$backup"):/in:ro" api sh -c \
      "cp '/in/$(basename "$backup")' /data/materials-shop.db && rm -f /data/materials-shop.db-wal /data/materials-shop.db-shm && chown node:node /data/materials-shop.db" \
      || die "Rollback: could not restore $backup. The API is stopped; restore it by hand (docs/DATABASE.md)."
    echo "Restored the database from $backup"
  fi
  docker compose up -d --no-build --remove-orphans || die "Rollback: the previous version did not start."
  healthy || die "Rollback: the previous version $was does not answer either."
  die "The new version failed its checks, so $was is running again."
}

wait_for() {
  local url="$1" what="$2" _
  for _ in $(seq 1 60); do
    if curl -fsS --max-time 3 "$url" >/dev/null 2>&1; then
      echo "OK: $what ($url)"
      return 0
    fi
    sleep 2
  done
  echo "FAILED: $what did not answer at $url after 2 minutes."
  docker compose ps
  return 1
}

# Everything runs from main, so bash has read the whole file before `git pull` can change it.
main "$@"
