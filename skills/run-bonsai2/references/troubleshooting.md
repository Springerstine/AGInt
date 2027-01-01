# Troubleshooting

Official list: https://docs.prismml.com/resources/troubleshooting

| Symptom | Cause | Action |
| --- | --- | --- |
| `unknown type` / refuses PTQ1_0 or PQ2_0 | Stock llama.cpp | Install PrismML binaries `prism-b10658+` via bonsai-2 `setup.sh` |
| Coherent-looking nonsense | Q2_0 without Hadamard | Do not tune temperature. Switch binary. Never use the `-gguf-dev` Q2_0 file |
| CUDA OOM at load | Context too large, `-c 0`, mmproj + drafter + 100K | `BONSAI_CTX=8192`, then 32768. `BONSAI_KV4=1`. `BONSAI_MMPROJ_CPU=1` |
| Machine freeze at start | Full 262K context allocated | Never `-c 0`. Demo maps `BONSAI_CTX=0` to a RAM-tiered size; still pin 32768 on 16 GB |
| Slow but GPU at 100% | Unlimited thinking | `--reasoning-budget 2048` or UI effort Medium. Check the lightbulb picker (browser localStorage) |
| Slow and GPU idle | CPU layers | `-ngl 99`. Confirm CUDA binary, not Vulkan iGPU / CPU build |
| Port in use | Another server on 8080 | `kill $(lsof -ti TCP:8080)` or `--port 8090` |
| `GGUF model not found` | FAMILY/MODEL mismatch, SKIP_GGUF, or files not in `models/bonsai2-gguf/27B` | Linux: set `BONSAI_GGUF`. Windows: put the file in that folder (env var is ignored) |
| CUDA compile killed | `-j$(nproc)` on 16 GB | `build_cuda_linux.sh` already caps `-j 2`. Close other GPU apps |
| `uv trampoline failed to canonicalize script path` while downloading PTQ1_0 | `hf.exe` from a uv venv (bonsai-2 `.venv`) | Do not call `hf`. From AGInt: `python .\scripts\download-gguf.py <model-dir> Ternary-Bonsai-2-27B-PTQ1_0.gguf`. Then `./setup` again. |
| Windows scripts blocked | Execution policy | `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` |
| Web UI **Processing 0%**, log shows `bin\vulkan` | `setup.ps1` installed Vulkan; large local model prefill never reports progress. Worse with `BONSAI_CTX=77824` and default 4 slots | Ctrl+C. Install CUDA zip into `bin\cuda`. Restart `BONSAI_CTX=32768 -np 1 --agent`. Banner must print `bin\cuda\llama-server.exe` |
| Model says it is a browser session / cannot read local files | llama-server started without `--agent`; web UI injects a sandbox system prompt. Demo `webui-config.json` also enables Hugging Face and DeepWiki MCP | Restart with `--agent` and empty MCP (`scripts/webui-local.json`). **Open a new chat.** Keep `--host 127.0.0.1` |
| `BONSAI_GGUF` set, still loads `models\bonsai2-gguf\27B\*-PQ2_0.gguf` | `start_llama_server.ps1` ignores `BONSAI_GGUF` and prefers PQ2_0 | Put files in that folder. Park PQ2_0 to select PTQ1_0. Linux shell launcher does honor the env var |

## Processing 0% (Vulkan on NVIDIA)

The slot log `processing task, is_child = 0` then silence is hung prefill, not a disconnected UI. `--reasoning-budget 8192` is not involved until the first token. Typical Windows 4080 Super log:

- `Binary: ...\bin\vulkan\llama-server.exe`
- `n_slots = 4, n_ctx_slot = 77824, kv_unified = true`
- Qwen-VL image-token warning (harmless)

Vulkan pages that KV into system RAM instead of CUDA-OOM. Fix is CUDA binaries + 32K + one slot. PowerShell recovery: AGInt console `#stuck`, or this repo's `scripts/fetch-cuda-windows.ps1`.

## Thinking vs decode

On large local model, most "it is slow" reports are reasoning tokens. Probe with `thinking_budget_tokens: 0` and read `timings.predicted_per_second` in the JSON. If that number is ~60+ and uncapped chats feel slow, the budget is the issue.

## Security

`start_llama_server.sh` binds `127.0.0.1` with no auth. `BONSAI_HOST=0.0.0.0` is an unauthenticated network service. Only on a trusted LAN, or behind a proxy that authenticates.
