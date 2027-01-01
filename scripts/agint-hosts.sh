#!/usr/bin/env bash
# Map agint.local → 127.0.0.1 in /etc/hosts (may need sudo).
set -euo pipefail
ACTION="${1:-status}"
HOSTS="${AGINT_HOSTS_FILE:-/etc/hosts}"
MARKER="# agint-local-hub"
LINE="127.0.0.1 agint.local $MARKER"

mapped() {
  [[ -f "$HOSTS" ]] && grep -Eq '^[[:space:]]*127\.0\.0\.1[[:space:]]+agint\.local\b' "$HOSTS"
}

case "$ACTION" in
  status)
    if mapped; then echo enabled; else echo disabled; fi
    ;;
  enable)
    if mapped; then echo enabled; exit 0; fi
    if [[ -w "$HOSTS" ]]; then
      printf '%s\n' "$LINE" >> "$HOSTS"
    else
      echo "$LINE" | sudo tee -a "$HOSTS" >/dev/null
    fi
    if mapped; then echo enabled; else echo "hosts write failed" >&2; exit 1; fi
    ;;
  disable)
    if [[ -w "$HOSTS" ]]; then
      grep -v 'agint\.local' "$HOSTS" | grep -v "$MARKER" > "${HOSTS}.agint-tmp" || true
      mv "${HOSTS}.agint-tmp" "$HOSTS"
    else
      sudo sed -i '/agint\.local/d;/agint-local-hub/d' "$HOSTS"
    fi
    echo disabled
    ;;
  *)
    echo "usage: agint-hosts.sh enable|disable|status" >&2
    exit 2
    ;;
esac
