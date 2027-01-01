#!/usr/bin/env bash
# Schedule the single overnight loop entrypoint: scripts/agint-loop.sh
# Uses user crontab when available; otherwise writes a systemd --user timer hint.
set -euo pipefail
ACTION="${1:-status}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOOP="$ROOT/scripts/agint-loop.sh"
MARKER="# agint-loop-schedule"
CRON_LINE="0 */6 * * * AGINT_SKIP_DESKTOP=1 \"$LOOP\" >>\"$ROOT/logs/loop/schedule.log\" 2>&1 $MARKER"

mkdir -p "$ROOT/logs/loop"

case "$ACTION" in
  enable)
    if command -v crontab >/dev/null 2>&1; then
      existing="$(crontab -l 2>/dev/null || true)"
      filtered="$(printf '%s\n' "$existing" | grep -v "$MARKER" || true)"
      printf '%s\n%s\n' "$filtered" "$CRON_LINE" | crontab -
      echo enabled
    else
      echo "crontab unavailable — run ./scripts/agint-loop.sh manually or install cron" >&2
      echo disabled
      exit 1
    fi
    ;;
  disable)
    if command -v crontab >/dev/null 2>&1; then
      existing="$(crontab -l 2>/dev/null || true)"
      filtered="$(printf '%s\n' "$existing" | grep -v "$MARKER" || true)"
      printf '%s\n' "$filtered" | crontab -
    fi
    echo disabled
    ;;
  status)
    if command -v crontab >/dev/null 2>&1 && crontab -l 2>/dev/null | grep -q "$MARKER"; then
      echo enabled
    else
      echo disabled
    fi
    ;;
  *)
    echo "usage: agint-loop-schedule.sh enable|disable|status" >&2
    exit 2
    ;;
esac
