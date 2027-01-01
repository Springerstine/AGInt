#!/usr/bin/env bash
# Start decision kernel (open-source System 1) on CPU. hosted classifier is not used.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -f "$ROOT/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi

PY="$ROOT/.venv-kernel/bin/python"
if [[ ! -x "$PY" ]]; then
  echo "Missing $PY. Run ./setup to install decision kernel." >&2
  exit 1
fi
SERVER="$(dirname "${BASH_SOURCE[0]}")/kernel-server.py"

export KERNEL_HOST="${KERNEL_HOST:-${LOCAL_CLASSIFIER_HOST:-127.0.0.1}}"
export KERNEL_PORT="${KERNEL_PORT:-${LOCAL_CLASSIFIER_PORT:-18081}}"
export KERNEL_DEVICE="${KERNEL_DEVICE:-cpu}"
export CUDA_VISIBLE_DEVICES="${CUDA_VISIBLE_DEVICES:--1}"
export USE_TF="${USE_TF:-0}"
export HF_HUB_DISABLE_SYMLINKS_WARNING="${HF_HUB_DISABLE_SYMLINKS_WARNING:-1}"

echo "decision kernel System 1 (not hosted classifier, not an orchestrator)"
echo "  python  $PY"
echo "  device  $KERNEL_DEVICE (CPU so Bonsai keeps the GPU)"
echo "  listen  http://${KERNEL_HOST}:${KERNEL_PORT}"

exec "$PY" "$SERVER"
