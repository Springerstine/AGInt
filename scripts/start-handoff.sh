#!/usr/bin/env bash
# Start the classifier front door only (no llama-server). Prefer ./deploy
# so Bonsai starts on an internal port and :8080 is classified automatically.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ ! -d node_modules ]]; then
  echo "Installing AGInt dependencies…"
  npm install
fi

export HANDOFF_PORT="${HANDOFF_PORT:-8080}"
export HANDOFF_HOST="${HANDOFF_HOST:-127.0.0.1}"
export HANDOFF_PROXY="${HANDOFF_PROXY:-1}"
export BONSAI_URL="${BONSAI_URL:-http://127.0.0.1:${BONSAI_INTERNAL_PORT:-18080}}"

echo "classifier front door only. For the full stack run: ./deploy"
if [[ -z "${HOSTED_CLASSIFIER_API_KEY:-}" ]]; then
  echo "HOSTED_CLASSIFIER_API_KEY is unset — using the local mock classifier."
fi
echo "Public:  http://${HANDOFF_HOST}:${HANDOFF_PORT}"
echo "Bonsai:  ${BONSAI_URL}"
echo

exec npm run handoff
