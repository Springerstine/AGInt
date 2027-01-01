#!/usr/bin/env bash
# Install this program and the local AI into ~/Developer/AGInt.
# That folder is the source of truth. Leftover ~/Developer/Bonsai-demo is renamed to AGInt/bonsai-2.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=agint-home.sh
source "$SCRIPT_DIR/agint-home.sh"
SRC="$(cd "$SCRIPT_DIR/.." && pwd)"
DEST="$(agint_home)"

mkdir -p "$(dirname "$DEST")"
mkdir -p "$DEST"

if [[ "$(cd "$SRC" && pwd)" == "$(cd "$DEST" && pwd)" ]]; then
  echo "Program already lives at $DEST"
else
  echo "Installing AGInt program -> $DEST"
  if command -v rsync >/dev/null 2>&1; then
    rsync -a --delete \
      --exclude node_modules \
      --exclude dist \
      --exclude Bonsai-demo \
      --exclude bonsai-2 \
      --exclude .venv \
      --exclude .git \
      "$SRC/" "$DEST/"
  else
    tar -C "$SRC" \
      --exclude=node_modules \
      --exclude=dist \
      --exclude=Bonsai-demo \
      --exclude=bonsai-2 \
      --exclude=.venv \
      --exclude=.git \
      -cf - . | tar -C "$DEST" -xf -
  fi
  chmod +x "$DEST/deploy" "$DEST/scripts/"*.sh 2>/dev/null || true
fi

DEMO="$(migrate_legacy_bonsai2_into_agint "$SRC")"
echo
echo "AGInt is the source of truth for local AI on this machine."
echo "  Program, classifier, skills, ./deploy : $DEST"
echo "  Bonsai 2 + llama.cpp           : $DEMO"
echo "Next: cd $DEST && ./setup && ./deploy"
