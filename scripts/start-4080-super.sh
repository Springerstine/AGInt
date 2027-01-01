#!/usr/bin/env bash
# Start Bonsai 2 with 4080 Super defaults: PTQ1_0, 32K context, one slot, thinking cap.
# The runtime lives under ~/Developer/AGInt/bonsai-2.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=agint-home.sh
source "$(dirname "${BASH_SOURCE[0]}")/agint-home.sh"
DEMO="$(agint_bonsai2_dir "$ROOT")"
if [[ -f "$ROOT/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi
MODEL_DIR="$DEMO/models/bonsai2-gguf/27B"

if [[ ! -x "$DEMO/scripts/start_llama_server.sh" ]]; then
  echo "bonsai-2 is not installed. Run ./scripts/install-4080-super.sh first."
  exit 1
fi

cd "$DEMO"

if [[ -d "$DEMO/bin/vulkan" && ! -x "$DEMO/bin/cuda/llama-server" && ! -x "$DEMO/bin/cuda/llama-server.exe" ]]; then
  echo "Refusing to start: only the Vulkan binary is present."
  echo "The web UI will sit at Processing 0% on large local model. Install CUDA llama-server first."
  exit 1
fi

export BONSAI_GGUF="${BONSAI_GGUF:-$MODEL_DIR/Ternary-Bonsai-2-27B-PTQ1_0.gguf}"
export BONSAI_MMPROJ="${BONSAI_MMPROJ:-$MODEL_DIR/Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf}"
export BONSAI_CTX="${BONSAI_CTX:-32768}"
export BONSAI_NGL="${BONSAI_NGL:-99}"
export BONSAI_HOST="${BONSAI_HOST:-127.0.0.1}"
PORT="${BONSAI_PORT:-8080}"

if [[ "${AGINT_AGENT:-1}" != "0" ]]; then
  case "${BONSAI_HOST}" in
    127.0.0.1|localhost|::1) ;;
    *)
      echo "Refusing to start Bonsai --agent on BONSAI_HOST=${BONSAI_HOST}."
      echo "Agent tools must stay on loopback. Use the AGInt hub for LAN access."
      exit 1
      ;;
  esac
fi

if [[ ! -f "$BONSAI_GGUF" ]]; then
  echo "Missing $BONSAI_GGUF"
  echo "Run ./scripts/install-4080-super.sh or set BONSAI_GGUF to an absolute path."
  exit 1
fi

echo "GGUF     $BONSAI_GGUF"
echo "mmproj   $BONSAI_MMPROJ"
echo "context  $BONSAI_CTX"
echo "ngl      $BONSAI_NGL"
echo "listen   http://${BONSAI_HOST}:${PORT}"
echo

ROOT_UI="$ROOT/scripts/webui-local.json"
if [[ -f "$ROOT_UI" ]]; then
  cp -f "$ROOT_UI" "$DEMO/scripts/webui-local.json"
  cp -f "$ROOT_UI" "$DEMO/scripts/webui-config.json"
fi

IDENTITY="$ROOT/scripts/agint-identity.md"
if [[ -f "$IDENTITY" ]]; then
  cp -f "$IDENTITY" "$DEMO/AGINT.md"
  cp -f "$IDENTITY" "$DEMO/CLASSIFIER.md"
fi

port_args=()
if [[ " $* " != *" --port "* ]]; then
  port_args=(--port "$PORT")
fi

agent_args=()
if [[ "${AGINT_AGENT:-1}" != "0" ]]; then
  agent_args=(--agent)
fi

exec ./scripts/start_llama_server.sh --reasoning-budget "${BONSAI_REASONING_BUDGET:-2048}" -np 1 "${agent_args[@]}" --webui-config-file scripts/webui-local.json "${port_args[@]}" "$@"
