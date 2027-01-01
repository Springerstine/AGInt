#!/usr/bin/env bash
set -euo pipefail

echo "== Bonsai 2 / 4080 Super GPU check =="

if ! command -v nvidia-smi >/dev/null 2>&1; then
  echo "FAIL: nvidia-smi not found. Install an NVIDIA driver before the CUDA llama.cpp binaries."
  exit 1
fi

nvidia-smi --query-gpu=index,name,memory.total,driver_version,compute_cap --format=csv

echo
if command -v nvidia-smi >/dev/null 2>&1; then
  mapfile -t names < <(nvidia-smi --query-gpu=name --format=csv,noheader)
  mapfile -t vram < <(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits)
  found=0
  for i in "${!names[@]}"; do
    name="${names[$i]}"
    mem="${vram[$i]}"
    echo "GPU $i: $name (${mem} MiB)"
    if [[ "$name" == *"4080"* ]]; then
      found=1
      if (( mem < 15000 )); then
        echo "WARN: expected ~16376 MiB on a 4080 Super. Laptop 4080 parts are 12 GB — pin BONSAI_CTX=8192."
      else
        echo "OK: 16 GB class card. Recommended packing PTQ1_0, BONSAI_CTX=32768, -ngl 99."
      fi
    fi
  done
  if (( found == 0 )); then
    echo "WARN: no GPU name contained '4080'. AGInt still applies to other 16 GB Ada cards; re-check VRAM."
  fi
fi

echo
echo "Disk in $PWD:"
df -h "$PWD" | tail -1
echo "Need ~12 GB free for PTQ1_0 + mmproj + demo venv."

if command -v nvcc >/dev/null 2>&1; then
  echo
  echo "nvcc: $(nvcc --version | tail -1)"
  echo "CUDA toolkit is optional. Prebuilt PrismML binaries only need a recent driver."
fi
