#!/usr/bin/env bash
# Move an existing Bonsai-demo / bonsai-2 clone into ~/Developer/AGInt/bonsai-2.
# Usage: ./scripts/install-demo-deploy.sh [/path/to/Bonsai-demo]
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
# shellcheck source=agint-home.sh
source "$SCRIPT_DIR/agint-home.sh"

"$SCRIPT_DIR/install-agint.sh"
HOME_AGINT="$(agint_home)"
DEST="$HOME_AGINT/bonsai-2"

if [[ -n "${1:-}" ]]; then
  DEMO="$1"
  if ! is_bonsai_2 "$DEMO"; then
    echo "Not a bonsai-2 folder: $DEMO" >&2
    exit 1
  fi
  if ! is_bonsai_2 "$DEST"; then
    echo "Moving local AI $DEMO -> $DEST" >&2
    mkdir -p "$HOME_AGINT"
    mv "$DEMO" "$DEST"
  elif [[ "$(cd "$DEMO" && pwd)" != "$(cd "$DEST" && pwd)" ]]; then
    echo "AGInt already has $DEST — not moving $DEMO" >&2
  fi
else
  migrate_legacy_bonsai2_into_agint "$ROOT" >/dev/null
fi

echo "AGInt is the source of truth for local AI."
echo "Next: cd $HOME_AGINT && ./deploy"
