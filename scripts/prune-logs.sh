#!/usr/bin/env bash
# Deletes log lines older than 14 days from this project's Docker containers (the game's web server
# and the API), so the server keeps its logs only as long as the privacy page says (/privacy,
# src/app/legal.ts `logDays`). They hold no IP addresses: nginx keeps no access log and the API logs
# none (docs/DATA-RULES.md M11), but older lines written before that may.
#
# Docker keeps each container's output in json-file logs (one JSON object per line with a "time"
# field) under /var/lib/docker, which only root can change, so run this as root. Lines are kept
# when their time is within the last KEEP_DAYS days; the file is rewritten in place (Docker
# appends, so it carries on writing to it). compose.yml also caps each log's size.
#
# Usage:
#   sudo ./scripts/prune-logs.sh                  prune now (prints what it removed)
#   sudo ./scripts/prune-logs.sh --install-cron   add a daily run (03:30), once: root's crontab, or a
#                                                 systemd timer where there is no crontab
#   ./scripts/prune-logs.sh --file <path>         prune one json-file log (for testing)
# Settings: KEEP_DAYS=14

set -euo pipefail

KEEP_DAYS="${KEEP_DAYS:-14}"
CONTAINERS=(materials-shop-web materials-shop-api)

cutoff() { date -u -d "$KEEP_DAYS days ago" +%Y-%m-%dT%H:%M:%S; }

# Keeps the lines of $1 whose "time" is at or after the cutoff; a line without a time is kept.
prune_file() {
  local file="$1" cut tmp before after
  [ -s "$file" ] || return 0
  cut="$(cutoff)"
  tmp="$(mktemp)"
  awk -v cut="$cut" '
    match($0, /"time":"[^"]*"/) { t = substr($0, RSTART + 8, 19); if (t < cut) next }
    { print }
  ' "$file" >"$tmp"
  before="$(wc -l <"$file")"
  after="$(wc -l <"$tmp")"
  if [ "$after" -lt "$before" ]; then
    cat "$tmp" >"$file" # same file, same inode: Docker keeps appending to it
    echo "$file: removed $((before - after)) of $before lines older than $KEEP_DAYS days"
  fi
  rm -f "$tmp"
}

install_cron() {
  local script
  script="$(cd "$(dirname "$0")" && pwd)/$(basename "$0")"
  if command -v crontab >/dev/null 2>&1; then
    [ "$(id -u)" -eq 0 ] || { echo "Run as root (sudo) so the job goes in root's crontab." >&2; exit 1; }
    local line existing
    line="30 3 * * * $script >> /var/log/materials-shop-prune-logs.log 2>&1"
    # `crontab -l` fails when root has no crontab yet: that is an empty one, not an error.
    existing="$(crontab -l 2>/dev/null || true)"
    if grep -Fq "$script" <<<"$existing"; then
      echo "Already in root's crontab:"
    else
      printf '%s\n' "$existing" "$line" | sed '/^$/d' | crontab -
      grep -Fq "$script" <<<"$(crontab -l 2>/dev/null || true)" || { echo "Writing root's crontab failed." >&2; exit 1; }
      echo "Added to root's crontab (daily at 03:30):"
    fi
    crontab -l | grep -F "$script"
    echo "Check it: sudo crontab -l; after a run: cat /var/log/materials-shop-prune-logs.log"
  elif command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
    # No cron: a systemd timer instead (daily at 03:30; Persistent catches up a run missed while off).
    [ "$(id -u)" -eq 0 ] || { echo "Run as root (sudo) to install the systemd timer." >&2; exit 1; }
    cat >/etc/systemd/system/materials-shop-prune-logs.service <<UNIT
[Unit]
Description=Delete Materials Shop container log lines older than $KEEP_DAYS days

[Service]
Type=oneshot
Environment=KEEP_DAYS=$KEEP_DAYS
ExecStart=$script
UNIT
    cat >/etc/systemd/system/materials-shop-prune-logs.timer <<UNIT
[Unit]
Description=Daily Materials Shop log clean-up

[Timer]
OnCalendar=*-*-* 03:30:00
Persistent=true

[Install]
WantedBy=timers.target
UNIT
    systemctl daemon-reload
    systemctl enable --now materials-shop-prune-logs.timer
    echo "No crontab here, so installed a systemd timer (daily 03:30): materials-shop-prune-logs.timer"
    echo "Check it: systemctl list-timers materials-shop-prune-logs.timer; logs: journalctl -u materials-shop-prune-logs"
  else
    echo "Can't schedule the clean-up: this server has neither crontab nor systemd." >&2
    echo "Install cron (sudo apt install cron) and run this again." >&2
    exit 1
  fi
}

main() {
  case "${1:-}" in
    --file) prune_file "${2:?--file needs a path}"; return ;;
    --install-cron) install_cron; return ;;
    "") ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
  [ "$(id -u)" -eq 0 ] || { echo "Run as root (sudo): Docker's log files belong to root." >&2; exit 1; }
  local name path f
  for name in "${CONTAINERS[@]}"; do
    path="$(docker inspect --format '{{.LogPath}}' "$name" 2>/dev/null || true)"
    [ -n "$path" ] || { echo "$name: no container, skipped"; continue; }
    for f in "$path" "$path".*; do
      [ -f "$f" ] && prune_file "$f"
    done
  done
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) logs pruned (keeping $KEEP_DAYS days)"
}

main "$@"
