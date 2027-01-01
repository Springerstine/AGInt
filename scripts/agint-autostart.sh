#!/usr/bin/env bash
# Register / remove AGInt so ./deploy starts at graphical login.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ACTION="${1:-status}"
DESKTOP="${XDG_CONFIG_HOME:-$HOME/.config}/autostart/agint.desktop"

enable() {
  mkdir -p "$(dirname "$DESKTOP")" "$(dirname "$ROOT/logs/agint-boot.log")"
  cat > "$DESKTOP" <<EOF
[Desktop Entry]
Type=Application
Name=AGInt
Comment=Local AI orchestrator (classifier + Bonsai 2)
Exec=/bin/bash -lc '$ROOT/deploy >> "$ROOT/logs/agint-boot.log" 2>&1'
Path=$ROOT
X-GNOME-Autostart-enabled=true
Terminal=false
EOF
  chmod +x "$ROOT/deploy"
  echo enabled
}

disable() {
  rm -f "$DESKTOP"
  echo disabled
}

case "$ACTION" in
  enable) enable ;;
  disable) disable ;;
  status)
    if [[ -f "$DESKTOP" ]]; then echo enabled; else echo disabled; fi
    ;;
  *)
    echo "usage: agint-autostart.sh enable|disable|status" >&2
    exit 2
    ;;
esac
