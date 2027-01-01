#!/usr/bin/env bash
# Point Chromium-based browsers and Firefox at the AGInt orchestrator.
set -euo pipefail
ACTION="${1:-status}"
URL="${AGINT_ORCHESTRATOR_URL:-http://127.0.0.1:8080/#chat}"
CONF="${XDG_CONFIG_HOME:-$HOME/.config}"
POLICY_JSON=$(cat <<EOF
{
  "HomepageLocation": "$URL",
  "HomepageIsNewTabPage": false,
  "RestoreOnStartup": 4,
  "RestoreOnStartupURLs": ["$URL"],
  "NewTabPageLocation": "$URL",
  "ShowHomeButton": true
}
EOF
)

write_policy() {
  local dir="$1"
  mkdir -p "$dir"
  printf '%s\n' "$POLICY_JSON" > "$dir/agint.json"
}

remove_policy() {
  rm -f "$1/agint.json"
}

firefox_home() {
  local ini="$HOME/.mozilla/firefox/profiles.ini"
  [[ -f "$ini" ]] || return 0
  local rel
  rel="$(awk -F= '/^Path=/{print $2; exit}' "$ini")"
  [[ -n "$rel" ]] || return 0
  local profile="$HOME/.mozilla/firefox/$rel"
  [[ -d "$profile" ]] || return 0
  local js="$profile/user.js"
  local tmp
  tmp="$(mktemp)"
  if [[ -f "$js" ]]; then
    grep -v 'browser.startup.homepage' "$js" | grep -v 'browser.startup.page' > "$tmp" || true
  fi
  cat >> "$tmp" <<EOF
user_pref("browser.startup.homepage", "$URL");
user_pref("browser.startup.page", 1);
EOF
  mv "$tmp" "$js"
}

case "$ACTION" in
  enable)
    write_policy "$CONF/google-chrome/policies/managed"
    write_policy "$CONF/chromium/policies/managed"
    write_policy "$CONF/microsoft-edge/policies/managed"
    firefox_home
    echo enabled
    ;;
  disable)
    remove_policy "$CONF/google-chrome/policies/managed"
    remove_policy "$CONF/chromium/policies/managed"
    remove_policy "$CONF/microsoft-edge/policies/managed"
    echo disabled
    ;;
  status)
    if grep -q "$URL" "$CONF/google-chrome/policies/managed/agint.json" 2>/dev/null \
      || grep -q "$URL" "$CONF/chromium/policies/managed/agint.json" 2>/dev/null; then
      echo enabled
    else
      echo disabled
    fi
    ;;
  *)
    echo "usage: agint-browser-home.sh enable|disable|status" >&2
    exit 2
    ;;
esac
