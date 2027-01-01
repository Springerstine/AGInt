#!/usr/bin/env bash
# Install PrismML Bonsai 2 for an RTX 4080 Super.
# Puts llama.cpp + weights in ~/Developer/AGInt/bonsai-2 (source of truth).
# Skips clone / vendor setup / Hugging Face if those files already exist.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=agint-home.sh
source "$SCRIPT_DIR/agint-home.sh"
"$SCRIPT_DIR/install-agint.sh"
ROOT="$(agint_home)"
migrate_legacy_bonsai2_into_agint "$(cd "$SCRIPT_DIR/.." && pwd)" >/dev/null
DEMO="${BONSAI_DEMO_DIR:-$ROOT/bonsai-2}"
FAMILY="${BONSAI_FAMILY:-bonsai2}"
MODEL="${BONSAI_MODEL:-large local model}"
MODEL_DIR="$DEMO/models/bonsai2-gguf/27B"
PTQ="$MODEL_DIR/Ternary-Bonsai-2-27B-PTQ1_0.gguf"
MMPROJ="$MODEL_DIR/Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf"
FORCE="${AGINT_FORCE:-0}"
PTQ_MIN=5000000000
MMPROJ_MIN=400000000

file_ok() {
  local f="$1" min="$2"
  [[ -f "$f" ]] || return 1
  local sz
  sz="$(wc -c < "$f" | tr -d ' ')"
  [[ "$sz" -ge "$min" ]]
}

cuda_ok() {
  [[ -x "$DEMO/bin/cuda/llama-server" || -x "$DEMO/bin/cuda/llama-server.exe" ]]
}

demo_ok() {
  [[ -f "$DEMO/scripts/start_llama_server.sh" || -f "$DEMO/scripts/start_llama_server.ps1" ]]
}

echo "== Installing Bonsai 2 (PTQ1_0) =="
echo "Demo dir: $DEMO"
if [[ "$FORCE" == "1" ]]; then
  echo "Re-download: yes (--force)"
else
  echo "Re-download: no - skip files already on disk"
fi

if ! demo_ok; then
  echo "Cloning PrismML Bonsai-demo into $DEMO"
  git clone https://github.com/PrismML-Eng/Bonsai-demo.git "$DEMO"
else
  echo "bonsai-2 already present — skipping git clone"
fi

cd "$DEMO"
export BONSAI_FAMILY="$FAMILY"
export BONSAI_MODEL="$MODEL"
export BONSAI_SKIP_GGUF="${BONSAI_SKIP_GGUF:-1}"
export BONSAI_OPENWEBUI="${BONSAI_OPENWEBUI:-0}"
export BONSAI_CODE_INTERPRETER="${BONSAI_CODE_INTERPRETER:-0}"

if [[ "$FORCE" == "1" ]] || ! cuda_ok; then
  echo "Installing CUDA llama-server via vendor setup.sh"
  chmod +x ./setup.sh
  ./setup.sh
else
  echo "CUDA llama-server already present — skipping vendor setup.sh"
fi

if [[ ! -x "$DEMO/bin/cuda/llama-server" && ! -x "$DEMO/bin/cuda/llama-server.exe" ]]; then
  echo "[WARN] CUDA llama-server missing after setup. On Windows that means Vulkan will hang at Processing 0%."
fi

NEED_WEIGHTS=()
if [[ "$FORCE" == "1" ]] || ! file_ok "$PTQ" "$PTQ_MIN"; then
  NEED_WEIGHTS+=(Ternary-Bonsai-2-27B-PTQ1_0.gguf)
else
  echo "PTQ1_0 already present — skipping download"
fi
if [[ "$FORCE" == "1" ]] || ! file_ok "$MMPROJ" "$MMPROJ_MIN"; then
  NEED_WEIGHTS+=(Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf)
else
  echo "mmproj already present — skipping download"
fi

find_python() {
  local candidates=()
  [[ -x "$DEMO/.venv/bin/python" ]] && candidates+=("$DEMO/.venv/bin/python")
  [[ -x "$ROOT/.venv/bin/python" ]] && candidates+=("$ROOT/.venv/bin/python")
  if command -v python3 >/dev/null 2>&1; then
    candidates+=("$(command -v python3)")
  fi
  if command -v python >/dev/null 2>&1; then
    candidates+=("$(command -v python)")
  fi
  local exe
  for exe in "${candidates[@]}"; do
    if "$exe" -c "import sys" >/dev/null 2>&1; then
      printf '%s\n' "$exe"
      return 0
    fi
    echo "Skipping $exe (interpreter would not start)" >&2
  done
  return 1
}

weight_ok() {
  local name="$1"
  case "$name" in
    *PTQ*|*PQ2*) file_ok "$MODEL_DIR/$name" "$PTQ_MIN" ;;
    *mmproj*|*MMPROJ*) file_ok "$MODEL_DIR/$name" "$MMPROJ_MIN" ;;
    *) [[ -f "$MODEL_DIR/$name" ]] ;;
  esac
}

if ((${#NEED_WEIGHTS[@]})); then
  # Do not `source .venv/bin/activate`. uv's `hf` trampoline breaks on Windows
  # and is unnecessary here: download-gguf.py talks to huggingface_hub directly.
  PY="$(find_python)" || {
    echo "Python is required to download GGUFs. Install python3, then rerun ./setup." >&2
    exit 1
  }
  DOWNLOADER="$SCRIPT_DIR/download-gguf.py"
  if [[ ! -f "$DOWNLOADER" ]]; then
    echo "Missing GGUF helper: $DOWNLOADER" >&2
    exit 1
  fi
  mkdir -p "$MODEL_DIR"
  echo "Downloading ${NEED_WEIGHTS[*]} with $PY (huggingface_hub, not hf CLI)"
  "$PY" "$DOWNLOADER" "$MODEL_DIR" "${NEED_WEIGHTS[@]}"
  for f in "${NEED_WEIGHTS[@]}"; do
    if ! weight_ok "$f"; then
      echo "GGUF still missing or too small after download: $MODEL_DIR/$f" >&2
      exit 1
    fi
  done
else
  echo "GGUFs already on disk — skipping Hugging Face"
fi

if [[ -f "$MODEL_DIR/Ternary-Bonsai-2-27B-PQ2_0.gguf" ]]; then
  echo "Parking PQ2_0 so a Windows re-run of the official launcher still picks PTQ1_0."
  mv -f "$MODEL_DIR/Ternary-Bonsai-2-27B-PQ2_0.gguf" \
    "$MODEL_DIR/Ternary-Bonsai-2-27B-PQ2_0.gguf.parked"
fi

echo
echo "Local AI lives under AGInt: $ROOT"
echo "Next: cd $ROOT && ./deploy"
