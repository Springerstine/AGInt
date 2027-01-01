---
name: run-bonsai2
description: >
  Run PrismML Ternary Bonsai 2 as the generation worker inside AGInt,
  the local AI orchestration program. Use when the user wants Bonsai 2,
  Ternary-Bonsai-2-27B, PTQ1_0, PQ2_0, or a large local model on NVIDIA
  (especially RTX 4080 Super 16 GB). Default bring-up is AGInt `./deploy`,
  not a standalone walkthrough. Do not use for ordinary GGUFs, Ollama, vLLM,
  or 1-bit Bonsai-27B / Ternary-Bonsai-27B v1.
---

# Run Bonsai 2 inside AGInt

AGInt is the local AI orchestration program. This skill covers the **generation worker**: PrismML Ternary Bonsai 2 on CUDA. decision kernel decides; this model writes (the `--agent` flag is the generation harness). Source of truth: **`Developer/AGInt`** (`./deploy`) with the PrismML runtime at **`AGInt/bonsai-2`**. An earlier walkthrough was only the outline for the skeleton — do not treat this repo as a tutorial site.

Vendor order after that:

1. [PrismML-Eng/Bonsai-demo AGENTS.md](https://github.com/PrismML-Eng/Bonsai-demo/blob/main/AGENTS.md)
2. [docs.prismml.com/bonsai-2](https://docs.prismml.com/bonsai-2-27b)
3. [prism-ml/Ternary-Bonsai-2-27B-gguf](https://huggingface.co/prism-ml/Ternary-Bonsai-2-27B-gguf)
4. This skill's references, for RTX 4080 Super defaults

If a llama.cpp flag here disagrees with Bonsai-demo, Bonsai-demo wins. If a path here disagrees with AGInt layout, AGInt wins.

## When this skill applies

- User names Bonsai 2, Bonsai-2-27B, Ternary-Bonsai-2, PTQ1_0, or PQ2_0
- User wants a large local model local reasoner on a 16 GB Ada GPU
- User asks an agent to install or debug that stack

## When it does not

- Ordinary Llama/Qwen/Gemma GGUFs → use a generic llama.cpp or Hugging Face local-models skill
- 1-bit `Bonsai-*-Q1_0.gguf` → recent **upstream** llama.cpp is enough
- Earlier ternary `*-Q2_0_g64.gguf` → upstream llama.cpp; this skill's fork still works
- Apple Silicon MLX → `prism-ml/Ternary-Bonsai-2-27B-mlx-2bit` on stock MLX, not this CUDA path

## Hard rules

1. **Never** run Bonsai 2 on stock `ggml-org/llama.cpp`, Homebrew llama.cpp, Ollama, koboldcpp, LM Studio GGUF, or llama-cpp-python wheels.
2. **Never** point a user at `Ternary-Bonsai-2-27B-Q2_0-prism-fork-required.gguf` from the `-gguf-dev` repo. It loads on mainline and prints gibberish.
3. Use binaries from [PrismML-Eng/llama.cpp](https://github.com/PrismML-Eng/llama.cpp) `prism` branch, release **prism-b10658 or newer**. The demo's `setup.sh` fetches them.
4. Confirm Hub filenames via the tree API. Do not invent quant names like Q4_K_M for this model.
5. Pin context. Do not pass llama.cpp `-c 0`. On a 4080 Super start at `BONSAI_CTX=32768` and `-np 1` (server default is 4 slots).
6. Do not expose `BONSAI_HOST=0.0.0.0` unless the user explicitly wants a trusted LAN bind. Never combine `0.0.0.0` with `--agent`.
7. A `C:\...>` prompt is **cmd.exe**. Emit `setup.ps1` and `set VAR=value`. Never `VAR=value ./setup.sh`.
8. **Windows Vulkan hang:** if the web UI sits at Processing 0% and the banner prints `bin\vulkan\llama-server.exe`, stop. `setup.ps1` falls back to Vulkan when `nvidia-smi` is missing from PATH. Install CUDA 12.4/13.3 zips into `bin\cuda`, then restart. Do not raise `--reasoning-budget` until TTFT works.
9. `start_llama_server.ps1` **ignores** `BONSAI_GGUF` and `BONSAI_MMPROJ`. Weights must live in `models\bonsai2-gguf\27B`. The launcher prefers `*-PQ2_0.gguf` over `*-PTQ1_0.gguf`. Park PQ2_0 to force PTQ1_0. Linux `start_llama_server.sh` does honor `BONSAI_GGUF`.
10. **Always pass `--agent`** and an empty MCP web UI config. Without `--agent` the built-in chat injects a browser-sandbox system prompt and the model will deny it is local. Start a new chat after enabling it. `--agent` gives the process read/write/shell on the host; keep `--host 127.0.0.1`.

## Decision tree

```
Need Bonsai 2 locally?
├─ Apple Silicon → MLX pack, stock mlx-lm / demo start_mlx_server.sh
└─ NVIDIA / Linux / Windows
   ├─ GPU is Ada 16 GB (4080 Super) → PTQ1_0 + 32K ctx (see references/4080-super.md)
   ├─ GPU is Blackwell / Hopper / A100, or prefill-heavy agents → PQ2_0
   └─ Runtime
      ├─ Default: AGInt (`Developer/AGInt`), nested `bonsai-2`, setup.sh / setup.ps1, then `./deploy` from AGInt
      ├─ Custom GGUF: Linux BONSAI_GGUF=... ; Windows: models\bonsai2-gguf\27B (env ignored)
      └─ Build from source only if no CUDA 12.4/12.8 prebuilt matches
```

## Default workflow (Windows CMD)

Prefer AGInt `./setup` from `Developer\AGInt`. It clones bonsai-2 if needed and downloads GGUFs with `scripts/download-gguf.py` (python + huggingface_hub). Do not activate `bonsai-2\.venv` and run `hf` on Windows — uv's `hf.exe` trampoline fails with `canonicalize script path`.

A `C:\...>` prompt is cmd.exe. Never emit `VAR=value ./setup.sh` — CMD prints `'VAR' is not recognized`. Manual overlay from `AGInt\bonsai-2`:

```bat
powershell -ExecutionPolicy Bypass -Command "$env:BONSAI_SKIP_GGUF='1'; $env:BONSAI_OPENWEBUI='0'; $env:BONSAI_CODE_INTERPRETER='0'; .\setup.ps1"
python %USERPROFILE%\Developer\AGInt\scripts\download-gguf.py models\bonsai2-gguf\27B Ternary-Bonsai-2-27B-PTQ1_0.gguf Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf
if exist models\bonsai2-gguf\27B\Ternary-Bonsai-2-27B-PQ2_0.gguf move /Y models\bonsai2-gguf\27B\Ternary-Bonsai-2-27B-PQ2_0.gguf models\bonsai2-gguf\27B\Ternary-Bonsai-2-27B-PQ2_0.gguf.parked
powershell -ExecutionPolicy Bypass -Command "@'{`"mcpServers`":`"[]`",`"showToolCallInProgress`":true}'@ | Set-Content -Encoding utf8 scripts\webui-local.json; Copy-Item -Force scripts\webui-local.json scripts\webui-config.json"
set BONSAI_CTX=32768
set BONSAI_NGL=99
powershell -ExecutionPolicy Bypass -File scripts\start_llama_server.ps1 --reasoning-budget 2048 -np 1 --agent --webui-config-file scripts\webui-local.json
```

## Default workflow (Linux / Git Bash)

```bash
cd ~/Developer/AGInt
git clone https://github.com/PrismML-Eng/Bonsai-demo.git bonsai-2
cd bonsai-2
BONSAI_SKIP_GGUF=1 BONSAI_OPENWEBUI=0 BONSAI_CODE_INTERPRETER=0 ./setup.sh
python3 ../scripts/download-gguf.py models/bonsai2-gguf/27B \
  Ternary-Bonsai-2-27B-PTQ1_0.gguf \
  Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf

export BONSAI_GGUF=models/bonsai2-gguf/27B/Ternary-Bonsai-2-27B-PTQ1_0.gguf
export BONSAI_MMPROJ=models/bonsai2-gguf/27B/Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf
export BONSAI_CTX=32768
export BONSAI_NGL=99
cat > scripts/webui-local.json <<'EOF'
{
  "mcpServers": "[]",
  "showToolCallInProgress": true
}
EOF
cp -f scripts/webui-local.json scripts/webui-config.json
./scripts/start_llama_server.sh --reasoning-budget 2048 -np 1 --agent --webui-config-file scripts/webui-local.json
```

Exact files (September 2026 Hub tree):

| File | Bytes | Role |
| --- | --- | --- |
| `Ternary-Bonsai-2-27B-PTQ1_0.gguf` | 5,946,648,928 | Language, Ada decode pick |
| `Ternary-Bonsai-2-27B-PQ2_0.gguf` | 7,206,168,928 | Language, faster prefill, demo default |
| `Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf` | 629,246,976 | Vision |
| `Ternary-Bonsai-2-27B-mmproj-BF16.gguf` | 931,145,856 | Vision reference; skip |
| `Ternary-Bonsai-2-27B-F16.gguf` | 53,808,408,928 | Do not download onto 16 GB cards |

## Sampling

From the model card / `generation_config.json`:

- Thinking (default): `temperature=1.0`, `top_p=0.95`, `top_k=20`
- Instruct / thinking off: `temperature=0.7`, `top_p=0.80`, `top_k=20`, `presence_penalty=1.5`
- Reasoning effort `xhigh` or `medium` only. `low` behaves like `xhigh`. Bound wall time with `thinking_budget_tokens` or `--reasoning-budget N`.

## Verify

```bash
nvidia-smi --query-gpu=name,memory.used --format=csv
curl -s http://127.0.0.1:8080/props | python3 -m json.tool | head
curl -s http://127.0.0.1:8080/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"bonsai","messages":[{"role":"user","content":"Say ready."}],"thinking_budget_tokens":0}'
```

Pass when: banner prints a **CUDA** binary (not Vulkan), all layers offloaded in the load log, used VRAM ~7–10 GB at 32K with `-np 1`, reply is coherent English, `timings.predicted_per_second` is tens of tok/s not 1–2. If the UI is stuck at Processing 0%, see [references/troubleshooting.md](references/troubleshooting.md).

## Done when (exit-code gates — not “looks good”)

A Bonsai install/serve change is finished only when these commands succeed. Prose self-review does not count.

| Gate | Command | Pass |
| --- | --- | --- |
| AGInt lint | `npm run lint` | exit 0 |
| AGInt build | `npm run build` | exit 0 |
| Handoff selftest | `npm run handoff:selftest` | exit 0 |
| Smoke chat (server up) | `./scripts/smoke-chat.sh "Say ready."` | prints coherent reply |
| Smoke handoff | `./scripts/smoke-handoff.sh` | prints `task` / `handler` |

Hard stop: respect `AGINT_MAX_AGENT_TURNS` and `AGINT_MAX_WALL_SEC` from `.env` / `./settings`. Do not keep retrying after the cap.

## Read next

- [references/4080-super.md](references/4080-super.md) — VRAM table, Ada packing, recommended flags
- [references/runtimes.md](references/runtimes.md) — why generic local-LLM skills fail here
- [references/troubleshooting.md](references/troubleshooting.md)
- [references/github-skills-survey.md](references/github-skills-survey.md) — skills this one was distilled from
- Sibling skill [kernel-bonsai-handoff](../kernel-bonsai-handoff/SKILL.md) — AGInt asks classifier to plan jobs; this model generates. Do not load classifier onto the GPU.
- Sibling skill [mobile-ui-agent](../mobile-ui-agent/SKILL.md) — Expo / iOS / SwiftUI generation bar distilled from five mobile skill packs.
