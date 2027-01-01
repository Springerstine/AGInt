# AGInt operator guide — Bonsai 2 on an RTX 4080 Super

AGInt is a **local AI orchestration program**: decision kernel decides, Bonsai 2 generates, AGInt compiles. A walkthrough was only the outline used to get this skeleton running. This file is the install/runbook.

**`Developer/AGInt`** is the source of truth. The PrismML clone lives at `AGInt/bonsai-2`. Vendor flags: [Bonsai-demo](https://github.com/PrismML-Eng/Bonsai-demo). If a llama.cpp flag conflicts, the vendor clone wins.

## 1. What you are installing

**Ternary Bonsai 2** is PrismML's flagship local model (September 2026):

- Base: Qwen3.8-27B hybrid attention (~75% linear / ~25% full)
- Weights: ternary `{−1, 0, +1}` with FP16 group scales and a Hadamard-rotated basis
- Quality: 98.2% of the FP16 benchmark average at ~1/9th the size
- Context: up to 262,144 tokens
- License: Apache 2.0
- Modalities: text + image in, text out

On disk (Hugging Face tree, `prism-ml/Ternary-Bonsai-2-27B-gguf`):

| File | Size | Role |
| --- | --- | --- |
| `Ternary-Bonsai-2-27B-PTQ1_0.gguf` | 5.95 GB | Language. **Use this on a 4080 Super.** |
| `Ternary-Bonsai-2-27B-PQ2_0.gguf` | 7.21 GB | Language. Faster prefill. Demo default. |
| `Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf` | 0.63 GB | Vision projector |
| `Ternary-Bonsai-2-27B-F16.gguf` | 53.8 GB | Do not download onto this card |

An RTX 4080 Super has 16 GB GDDR6X (Ada, sm_89, ~736 GB/s). The 6 GB language model fits with room for a 32K–100K KV cache. Full 262K needs 4-bit KV.

PTQ1_0 wins **decode** on Ada (PrismML: RTX 4090 91.1 vs 81.2 tok/s). PQ2_0 wins **prompt processing** on every NVIDIA GPU they published. Interactive chat on a 4080 Super should use PTQ1_0.

## 2. Hard rules

1. Use **PrismML-Eng/llama.cpp** (`prism` branch, release `prism-b10658` or newer). Stock llama.cpp refuses `PTQ1_0`/`PQ2_0`. A plain `Q2_0` file loads and prints **gibberish**.
2. Do not use Ollama, vLLM, SGLang, Homebrew llama.cpp, or LM Studio's GGUF runtime. LM Studio's Bonsai path is MLX on Apple Silicon.
3. Do not pass llama.cpp `-c 0`. That allocates the full 262K training context. Also pass `-np 1` on 16 GB: llama-server defaults to 4 unified slots.
4. Bind the server to `127.0.0.1`. There is no API auth.
5. On Windows, refuse `bin\vulkan\llama-server.exe`. That hang is **Processing 0%** in the web UI. The banner must print `bin\cuda\llama-server.exe`.
6. `start_llama_server.ps1` **ignores** `BONSAI_GGUF`. Put weights in `models\bonsai2-gguf\27B`. The launcher prefers PQ2_0 over PTQ1_0 if both exist.
7. Pass `--agent` and empty MCP config. Without it the chat UI tells the model it is a browser-only session. Start a new chat after enabling it. Keep `--host 127.0.0.1`.

## 3. Check the machine

```bash
chmod +x scripts/*.sh
./scripts/check-gpu.sh
```

Expect `NVIDIA GeForce RTX 4080 SUPER`, ~16376 MiB, driver new enough for CUDA 12.4/12.8 user-mode. You need ~12 GB free disk. 32 GB system RAM is comfortable. A CUDA toolkit is **not** required for prebuilt binaries.

Laptop 4080 (12 GB) is a different SKU: start at `BONSAI_CTX=8192`.

## 4. Install

Do **not** paste `BONSAI_SKIP_GGUF=1 ./setup.sh` into Command Prompt. That is bash. CMD reports `'BONSAI_SKIP_GGUF' is not recognized`. The clone can stay; run `setup.ps1` next.

### Windows Command Prompt (cmd.exe)

From `Developer\AGInt\bonsai-2` (skip `git clone` if `install-agint` already moved the leftover):

```bat
powershell -ExecutionPolicy Bypass -Command "$env:BONSAI_SKIP_GGUF='1'; $env:BONSAI_OPENWEBUI='0'; $env:BONSAI_CODE_INTERPRETER='0'; .\setup.ps1"
python %USERPROFILE%\Developer\AGInt\scripts\download-gguf.py models\bonsai2-gguf\27B Ternary-Bonsai-2-27B-PTQ1_0.gguf Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf
if exist models\bonsai2-gguf\27B\Ternary-Bonsai-2-27B-PQ2_0.gguf move /Y models\bonsai2-gguf\27B\Ternary-Bonsai-2-27B-PQ2_0.gguf models\bonsai2-gguf\27B\Ternary-Bonsai-2-27B-PQ2_0.gguf.parked
```

### Windows PowerShell

```powershell
cd $env:USERPROFILE\Developer\AGInt
./setup
```

That probes the GPU, writes `.env`, installs Node/Git/Python if needed, and puts llama.cpp + PTQ1_0 in `AGInt\bonsai-2`. Then `./deploy`. Manual overlay inside that demo folder (only if you skip `./setup`):

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
$env:BONSAI_SKIP_GGUF = "1"
$env:BONSAI_OPENWEBUI = "0"
$env:BONSAI_CODE_INTERPRETER = "0"
.\setup.ps1
python ..\scripts\download-gguf.py models\bonsai2-gguf\27B `
  Ternary-Bonsai-2-27B-PTQ1_0.gguf `
  Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf
$pq2 = "models\bonsai2-gguf\27B\Ternary-Bonsai-2-27B-PQ2_0.gguf"
if (Test-Path $pq2) { Move-Item -Force $pq2 "$pq2.parked" }
```

After `setup.ps1`, confirm `Test-Path .\bin\cuda\llama-server.exe` is True. If it is False you have Vulkan, and the chat UI will hang at Processing 0%. Run the recovery in section 9.

This program also ships `.\scripts\install-4080-super.ps1`.

### Linux / WSL / Git Bash

```bash
cd ~/Developer/AGInt
./setup
```

That clones PrismML-Eng/Bonsai-demo into `~/Developer/AGInt/bonsai-2`. Manual overlay (only if you skip `./setup`):

```bash
cd ~/Developer/AGInt/bonsai-2
BONSAI_SKIP_GGUF=1 BONSAI_OPENWEBUI=0 BONSAI_CODE_INTERPRETER=0 ./setup.sh
python3 ../scripts/download-gguf.py models/bonsai2-gguf/27B \
  Ternary-Bonsai-2-27B-PTQ1_0.gguf \
  Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf
```

`setup.sh` / `setup.ps1` install uv, a venv, and the CUDA llama.cpp binaries from the PrismML GitHub release. Re-running is safe.

To take the demo default (PQ2_0) instead, omit `BONSAI_SKIP_GGUF` and skip the extra `download-gguf.py` call.

Do not run `hf download` from `bonsai-2\.venv` on Windows. uv's `hf.exe` trampoline fails with `canonicalize script path`. AGInt `./setup` uses `scripts/download-gguf.py`.

## 5. Serve

### Wrappers

From AGInt:

```bash
./scripts/start-4080-super.sh
```

### Official scripts (Windows CMD)

Windows `start_llama_server.ps1` **ignores** `BONSAI_GGUF`. The banner must print `bin\cuda\llama-server.exe`. Pass `-np 1` so four default slots do not multiply KV. Pass `--agent` so the web UI does not tell the model it is a browser sandbox. Replace the demo MCP config (Hugging Face + DeepWiki are remote).

```bat
powershell -ExecutionPolicy Bypass -Command "@'{`"mcpServers`":`"[]`",`"showToolCallInProgress`":true}'@ | Set-Content -Encoding utf8 scripts\webui-local.json; Copy-Item -Force scripts\webui-local.json scripts\webui-config.json"
set BONSAI_CTX=32768
set BONSAI_NGL=99
powershell -ExecutionPolicy Bypass -File scripts\start_llama_server.ps1 --reasoning-budget 2048 -np 1 --agent --webui-config-file scripts\webui-local.json
```

### Official scripts (Windows PowerShell)

```powershell
@'
{
  "mcpServers": "[]",
  "showToolCallInProgress": true
}
'@ | Set-Content -Encoding utf8 .\scripts\webui-local.json
Copy-Item -Force .\scripts\webui-local.json .\scripts\webui-config.json
$env:BONSAI_CTX = "32768"
$env:BONSAI_NGL = "99"
.\scripts\start_llama_server.ps1 --reasoning-budget 2048 -np 1 --agent --webui-config-file scripts\webui-local.json
```

### Official scripts (Linux)

Linux honors `BONSAI_GGUF`:

```bash
cat > scripts/webui-local.json <<'EOF'
{
  "mcpServers": "[]",
  "showToolCallInProgress": true
}
EOF
cp -f scripts/webui-local.json scripts/webui-config.json
export BONSAI_GGUF=models/bonsai2-gguf/27B/Ternary-Bonsai-2-27B-PTQ1_0.gguf
export BONSAI_MMPROJ=models/bonsai2-gguf/27B/Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf
export BONSAI_CTX=32768
export BONSAI_NGL=99
./scripts/start_llama_server.sh --reasoning-budget 2048 -np 1 --agent --webui-config-file scripts/webui-local.json
```

This section is the **raw** PrismML llama-server path (Bonsai alone). Prefer **§6** (`./deploy`) so decision kernel classifies on the hub. If you started llama-server with the demo scripts above, open its UI on the port that script bound (often `:8080` when the hub is **not** running). Do **not** confuse that with the AGInt hub product at `http://127.0.0.1:8080/#chat` after `./deploy`.

### Smoke test (raw Bonsai only)

When the hub is running, use §6 smokes instead. For a standalone llama-server:

```bash
# Against raw Bonsai if you started it yourself on :18080:
PORT=18080 ./scripts/smoke-chat.sh "Reply with the word ready."
```

Pass criteria: coherent English, all layers offloaded, `nvidia-smi` shows ~7–10 GB used at 32K, `timings.predicted_per_second` in the tens not 1–2.

## 6. decision kernel + Bonsai 2 (AGInt CNS)

AGInt is the central nervous system (**orchestrator**). [decision kernel](https://huggingface.co/convaiinnovations/laya) is the open-source System 1 **decision engine** on CPU (`:18081`). It replaced hosted classifier. Bonsai 2 writes, codes, sees, and uses `--agent` tools (the **generation harness**). AGInt compiles in code. A harness wraps one generator with tools; an orchestrator owns the multi-worker job list. decision kernel is neither.

| Task | Workers | Thinking |
| --- | --- | --- |
| Classify / route / score | decision kernel only | — |
| Classify, then write | decision kernel + Bonsai 2 (compiled) | 512 |
| Destructive write/shell | decision kernel blocks | — |
| Chat / explain | Bonsai 2 | 512 |
| Code | Bonsai 2 | 2048 |
| Vision | Bonsai 2 + mmproj | 2048 |
| Local tools | Bonsai 2 after decision kernel gate | 2048 |
| Long reason | Bonsai 2 | 8192 |

Keep llama-server off the public port. From **Developer/AGInt**:

```bash
./scripts/install-agint.sh
cd ~/Developer/AGInt
./deploy
./scripts/smoke-handoff.sh
```

On Windows:

```powershell
.\scripts\install-agint.ps1
cd $env:USERPROFILE\Developer\AGInt
./deploy
```

Public OpenAI base URL: `http://127.0.0.1:8080/v1`. Product chat: `http://127.0.0.1:8080/#chat`. llama-server is internal on `:18080`; decision kernel on `:18081`. The hub also serves `POST /handoff/route`, `GET/PUT /handoff/settings`, and `#inbox` on the same origin. `./deploy` starts at sign-in and sets the browser home to `#chat`. `./settings` edits those knobs. Skill: `skills/kernel-bonsai-handoff/SKILL.md`.

Hub auth is on after deploy. Smoke scripts claim the host owner on loopback when needed (or pass `AGINT_SESSION_TOKEN`). LAN phones use `#pair` with an invite from Settings → Devices.

## 7. Sampling

From the model card:

| Mode | temperature | top_p | top_k | extra |
| --- | --- | --- | --- | --- |
| Thinking (default) | 1.0 | 0.95 | 20 | effort `xhigh` or `medium` |
| Instruct / no think | 0.7 | 0.80 | 20 | `presence_penalty=1.5` |

`low` effort is not supported and behaves like `xhigh`. Cap tokens instead.

Python client:

```python
from openai import OpenAI

client = OpenAI(base_url="http://127.0.0.1:8080/v1", api_key="not-needed")
print(client.chat.completions.create(
    model="bonsai",
    messages=[{"role": "user", "content": "What is KV cache growth?"}],
    extra_body={"thinking_budget_tokens": 2048},
).choices[0].message.content)
```

## 8. Stretch goals on 16 GB

| Goal | Flags |
| --- | --- |
| 64K–100K context | `BONSAI_CTX=65536` or `100000`. Close games / browsers using the GPU. |
| 262K context | `BONSAI_CTX=262144 BONSAI_KV4=1 BONSAI_MMPROJ_CPU=1` |
| Faster decode | `BONSAI_SPECULATIVE=1` (CUDA). Disables prompt-cache reuse; single slot. Skip for multi-turn UIs. |
| Text only | omit `BONSAI_MMPROJ` |
| Open WebUI | re-run setup without skip flags; `./scripts/start_openwebui.sh` (port 9090) |

KV is ~64 KiB/token FP16 and ~18 KiB/token with KV4. 100K FP16 KV is ~6.3 GB on top of the 6 GB weights — tight but possible. Full 262K FP16 is not.

CUDA vision is uncapped (good for OCR). Metal/CPU defaults cap images at ~1024 vision tokens; that does not apply here.

## 9. Build from source (only if needed)

Prebuilts cover Linux CUDA 12.4 and 12.8. If you must compile:

```bash
cd ~/Developer/AGInt/bonsai-2
./scripts/build_cuda_linux.sh
# or
git clone -b prism https://github.com/PrismML-Eng/llama.cpp
cd llama.cpp
cmake -B build -DCMAKE_BUILD_TYPE=Release -DGGML_CUDA=ON
cmake --build build -j 2   # cap jobs on 16 GB VRAM
```

Target architecture `89` for Ada. Compiling CUDA kernels with `-j$(nproc)` can OOM the card.

## 10. Troubleshooting

| Symptom | Fix |
| --- | --- |
| Web UI **Processing 0%**, banner says `bin\vulkan` | Vulkan prefill on large local model never moves, especially with 77K ctx and 4 slots. Ctrl+C. Install CUDA llama-server (section below). Restart `BONSAI_CTX=32768 -np 1 --agent`. |
| Model says it is a browser session, not local | Missing `--agent`. The UI injects a sandbox prompt. Demo MCP also calls Hugging Face / DeepWiki. Restart with `--agent` and empty MCP; open a **new** chat. |
| Unknown type PTQ1_0 / PQ2_0 | Wrong binary. Use the fork / demo `bin/`. |
| Gibberish | Q2_0 on stock llama.cpp. Stop. Replace binary. |
| OOM | `BONSAI_CTX=8192`, then 32768. Try `BONSAI_KV4=1`. Pass `-np 1`. |
| Slow chats, busy GPU | Cap thinking. Check the UI lightbulb. |
| Slow chats, idle GPU | CPU/Vulkan build or `-ngl 0`. Need CUDA `-ngl 99`. |
| Port 8080 busy | `kill $(lsof -ti TCP:8080)` or `--port 8090`. |
| `BONSAI_GGUF` set, wrong file still loads | Windows launcher ignores that env var. Files must be in `models\bonsai2-gguf\27B`. Park PQ2_0 to force PTQ1_0. |
| Handoff always calls Bonsai | Prompt looks like generation. Start with "Classify only". Live classifier needs `HOSTED_CLASSIFIER_API_KEY`. |
| Handoff generate returns 503 | classifier routed to Bonsai but the internal llama-server (`:18080` by default) is down. Classify-only still works. |
| `Waiting for Bonsai…` then `spawn EINVAL` | Node 20+ on Windows. `windowsHide` + inherit stdio, or spawning `npm.cmd` without a shell. `git pull` AGInt and rerun `./deploy`. |
| Agent in llama.cpp UI does not know classifier | That window is Bonsai `--agent` on `:18080`. classifier is not a file in `bonsai-2`. Chat at `http://127.0.0.1:8080` after `./deploy`. |

### Processing 0% recovery (Windows / 4080 Super)

`setup.ps1` falls back to Vulkan when `nvidia-smi` is not on PATH. Combined with a large `BONSAI_CTX` (77824 in one real log) and the server default of 4 unified slots, Vulkan pages KV into system RAM. The slot launches (`processing task`) and the UI never leaves 0%. `--reasoning-budget 8192` is not the cause; generation has not started.

From `Developer\AGInt`, Ctrl+C, then paste the PowerShell recovery on the console (`#stuck`) or run `.\scripts\fetch-cuda-windows.ps1` from AGInt. Restart with `./deploy`.

```powershell
@'
{
  "mcpServers": "[]",
  "showToolCallInProgress": true
}
'@ | Set-Content -Encoding utf8 .\scripts\webui-local.json
Copy-Item -Force .\scripts\webui-local.json .\scripts\webui-config.json
$env:BONSAI_CTX = "32768"
$env:BONSAI_NGL = "99"
.\scripts\start_llama_server.ps1 --reasoning-budget 2048 -np 1 --agent --webui-config-file scripts\webui-local.json
```

The banner **must** print `Binary: ...\bin\cuda\llama-server.exe`. Smoke-test with `thinking_budget_tokens: 0` before opening the web UI.

Full vendor FAQ: https://docs.prismml.com/resources/troubleshooting

## 11. Point coding agents here

AGInt is the program. These files describe the live orchestrator, not a tutorial:

- This repo: `skills/run-bonsai2/SKILL.md`, `skills/kernel-bonsai-handoff/SKILL.md`, `skills/mobile-ui-agent/SKILL.md`, `skills/agint-loop-discover/SKILL.md`, `VISION.md`, `STATE.md`, and `AGENTS.md`
- Cursor: already wired via `.cursor/skills/` and `.cursor/rules/bonsai2.mdc`
- Vendor runtime: https://github.com/PrismML-Eng/Bonsai-demo/blob/main/AGENTS.md

Generic Ollama / Q4_K_M skills are listed in [SOURCES.md](SOURCES.md). Do not follow their install commands for this model.
