# AGENTS.md — AGInt (local AI orchestration)

You are helping someone run **AGInt**, the local AI orchestration program on this machine. decision kernel decides, PrismML Ternary Bonsai 2 generates on the RTX 4080 Super, AGInt compiles. **`Developer\AGInt`** is the source of truth. An earlier walkthrough was only the outline for the skeleton — this repo is the program.

Read these before proposing commands:

1. `skills/run-bonsai2/SKILL.md`
2. `skills/run-bonsai2/references/4080-super.md`
3. Upstream [Bonsai-demo/AGENTS.md](https://github.com/PrismML-Eng/Bonsai-demo/blob/main/AGENTS.md) (for flags; the clone lives at `AGInt\bonsai-2`)
4. For AGInt hub web UI/UX (operator HUD): `skills/agint-hub-ui/SKILL.md`
5. For Expo / React Native / iOS / SwiftUI UI work: `skills/mobile-ui-agent/SKILL.md`
6. For scheduled discovery / loop gates: `skills/agint-loop-discover/SKILL.md`, `VISION.md`, `STATE.md`
7. Before any UI, UX, visual, or user-facing text work, load `skills/ux-laws/SKILL.md`, `skills/ui-deslop/SKILL.md`, `skills/unslop/SKILL.md`, and `skills/agint-ui-ux/SKILL.md`. Cursor also loads the same folders through `.cursor/skills/*`.

## Layout

| Path | Role |
| --- | --- |
| `%USERPROFILE%\Developer\AGInt` | Orchestrator, decision kernel, skills, `./deploy` |
| `%USERPROFILE%\Developer\AGInt\bonsai-2` | llama.cpp CUDA binaries + large local model GGUF |
| `%USERPROFILE%\Developer\Bonsai-demo` | Leftover. `install-agint.ps1` renames it to `AGInt\bonsai-2`. |

## Non-negotiables

- Runtime is the **PrismML llama.cpp fork** (`prism` branch, `prism-b10658+`), usually via `PrismML-Eng/Bonsai-demo` nested under AGInt.
- Packing for this GPU is **PTQ1_0** (`Ternary-Bonsai-2-27B-PTQ1_0.gguf`), not Q4_K_M, not Ollama tags.
- Do not use stock llama.cpp, Ollama, vLLM, or LM Studio GGUF.
- Pin `BONSAI_CTX=32768`, `-np 1`, `--agent`, and `--reasoning-budget 2048` until measured.
- If output is gibberish, the binary is wrong. Do not retune sampling.
- If the Windows web UI sits at Processing 0%, the binary is Vulkan. Install CUDA (`scripts/fetch-cuda-windows.ps1`) from AGInt. `start_llama_server.ps1` ignores `BONSAI_GGUF`.
- If the model says it is a browser session, llama-server is missing `--agent`. Restart and open a new chat.
- **decision kernel** ([convaiinnovations/laya](https://huggingface.co/convaiinnovations/laya)) is the System 1 decision engine: Apache 2.0 ModernBERT 421M on CPU (`:18081`, `CUDA_VISIBLE_DEVICES=-1`) so the 4080 Super stays on Bonsai 2. It replaced hosted classifier. decision kernel is not the orchestrator and not a harness. See `skills/kernel-bonsai-handoff/SKILL.md`.
- Generation efficiency: AGInt applies SoL-Pi's four mechanisms (`src/harness/`, [docs/SOL-PI-HARNESS.md](docs/SOL-PI-HARNESS.md)) before Bonsai. Paper: [arXiv:2609.20519](https://arxiv.org/abs/2609.20519).
- **Git publish (GitHub only):** [github.com/Springerstine/AGInt](https://github.com/Springerstine/AGInt) is the source of truth. `./setup` runs `scripts/configure-git-remotes` so both `origin` and `github` point at GitHub (`remote.pushDefault=github`). After commits, push with normal git to GitHub. Do **not** publish only to `origin.cursor.com`. Cursor Origin is optional (`origin-cursor`) when `AGINT_PUSH_ORIGIN=1`. Open PRs with `gh` on GitHub. Auth: SSH deploy key, `gh auth login`, or `GITHUB_TOKEN`.

## This repo's helpers

Windows PowerShell — install program + AI into Developer\AGInt, then deploy from there:

```powershell
.\scripts\install-agint.ps1
cd $env:USERPROFILE\Developer\AGInt
./setup
./deploy
```

Windows CMD: never `VAR=value ./setup.sh`. Use `setup.ps1` inside `AGInt\bonsai-2` — see `skills/run-bonsai2/SKILL.md`.

Linux:

```bash
./scripts/install-agint.sh
cd ~/Developer/AGInt
./setup
./deploy
./scripts/smoke-chat.sh "Say ready."
./scripts/smoke-handoff.sh
```

`install-4080-super.sh` clones PrismML `Bonsai-demo` into `AGInt/bonsai-2` (gitignored) only if that folder is missing, skips the demo's PQ2_0 download, and pulls PTQ1_0 plus the Q8 mmproj only when those GGUFs are not already on disk.

`./setup` `pip install`s decision kernel into `.venv-kernel` and warms `convaiinnovations/laya`. `./deploy` starts that sidecar on CPU `:18081` (`CUDA_VISIBLE_DEVICES=-1`) so it does not steal VRAM from the large local model, then puts the **AGInt hub** (classified front door) on loopback **`:8080`** (plain HTTP). With Hub LAN on, the hub listens TLS on **`:443`** (fallback **`:8443`**) at `https://agint.local`.

`./deploy` is called from **`Developer\AGInt`**, never from a leftover `Developer\Bonsai-demo`. The first deploy registers an **AtLogOn** scheduled task (CUDA needs a signed-in session) and points Chrome/Edge/Firefox at the hub product page `http://127.0.0.1:8080/#chat`. `./settings` opens `#settings` on the same origin.

If Windows `./setup` prints its own source and dies with `weights is not recognized`, the checkout is old. `git pull` — PowerShell 5.1 treats a UTF-8 em-dash as a closing quote.

If Windows `./setup` dies with `uv trampoline failed to canonicalize script path` while fetching PTQ1_0, the checkout is old. `git pull` — GGUFs are fetched with `python.exe` + `huggingface_hub` (`scripts/download-gguf.py`), not the `hf` CLI. Do not activate `bonsai-2\.venv` just to run `hf`.

If Windows `./deploy` dies with `spawn EINVAL` after “Waiting for Bonsai…”, the checkout is old. `git pull` — Node 20+ cannot hide a console while inheriting stdio.

Port map (do not confuse these):

| Port | Service |
| --- | --- |
| `:8080` | AGInt hub (decision kernel classifies, Bonsai generates) — product `#chat` |
| `:18081` | decision kernel CPU sidecar |
| `:18080` | Bonsai llama-server (internal; not the product UI) |
| `:43173` | Optional Vite/console mirror for docs/dev |

Product routes on the hub SPA: `#chat`, `#home` (Home Assistant dashboard), `#orchestrator`, `#inbox`, `#settings`, `#docs`.

The llama.cpp UI on `:18080` is Bonsai only. decision kernel never sits on `:8080` — the hub does. If the large local model searches `bonsai-2` for “CLASSIFIER” and finds nothing, that session never hit AGInt.

## File tools

AGInt exposes file-creation tools to Bonsai (`src/files/`): `create_spreadsheet` (.xlsx), `create_csv`, `create_pdf`, `write_file`, `list_files`. The hub runs the tool locally, writes to `data/files/`, and serves downloads from `/handoff/files/<name>`; the chat UI renders them as download chips.

- Writers are dependency-free — `.xlsx` is OOXML over a small zip writer, `.pdf` is hand-built PDF 1.4.
- Tools turn on for the `tools` route and for any request that asks for a file (`wantsArtifact` in `src/handoff.ts`). Plain chat gets no tools.
- Tool turns are buffered, never live-streamed: the first upstream frame is `tool_calls` with no prose.

## Eval harness

`npm run handoff:selftest` includes routing-accuracy goldens (`src/eval/`) that must stay at 100%. `npm run eval` scores routing offline plus trajectory + LLM-as-judge against a live hub, writing to `logs/eval/`. See [docs/EVAL.md](docs/EVAL.md). Add production failures to `src/eval/datasets/*.jsonl` to grow the regression set.

## Run state and memory

Every classified generation is recorded as an event-sourced `RunRecord` under `data/runs/` (`src/run/`), with `/handoff/runs`, `/handoff/runs/:id`, `/handoff/runs/:id/resume`, and `/handoff/runs/:id/answer` (human answers for a paused `ask_user`). AGInt also has local hierarchical memory (`src/memory/`): always-in-context core blocks injected via the context pack, plus append-only archival notes recalled through the `remember` / `recall` / `update_core_memory` / `list_memory` tools and `POST /handoff/memory/search`. Memory defaults on (`AGINT_MEMORY=0` disables); embeddings prefer a decision kernel `/embed` endpoint and fall back to an offline hash. See [docs/MEMORY.md](docs/MEMORY.md). On tool turns the model may call `ask_user` to pause for a VS Code-style question card in chat; answers auto-continue. See [docs/QUESTIONS.md](docs/QUESTIONS.md).

## Decision kernel

decision kernel is also a reusable **decision kernel** (`src/decide/`): named Choice/Score/Noul packs (`route`, `classify`, `tool_call`, `observation`, `verify`) selected by job type via `kernelPlan`. Mid-run hooks guard tool calls and triage large observations; `POST /handoff/decide` supports single or batch states. decision kernel stays on CPU — do not load it or a second large local model onto the 4080 Super. See [docs/DECIDE.md](docs/DECIDE.md).

## MCP

AGInt is both an MCP client and server (`src/mcp/`). Set `AGINT_MCP=1` and list local stdio servers in `data/mcp.json` to merge their tools (namespaced `mcp__<server>__<tool>`, per-server `allow` lists) into the tool loop. `npm run mcp:server` exposes AGInt's own file + memory tools over MCP stdio for Cline/Cursor. Local stdio only, off by default. See [docs/MCP.md](docs/MCP.md).

## Roles and replan

Optional, default-off deliberation on the one Bonsai (`src/roles/`). `AGINT_ROLES=1` runs planner to worker to critic (sequential, clean scoped contexts, compact summaries) for `long_reason` / `code` / low-confidence no-tool turns. `AGINT_REPLAN=1` retries once when a reply is empty or fail-closed, compacting the failure into context. Gate both on `npm run eval` before keeping them. See [docs/ROLES.md](docs/ROLES.md).

decision kernel needs Python **3.10–3.12**. 3.13/3.14 may fail `pip install laya`.

**Cloud / Cursor agents:** [`.cursor/environment.json`](.cursor/environment.json) only starts the Vite hub UI mock (`npm run dev` on `:43173`). Do **not** claim `./deploy`, GPU smoke, or decision kernel/Bonsai readiness succeeded in that environment — there is no NVIDIA GPU and no llama-server.

Overnight loop entrypoint: `./scripts/agint-loop.sh` (optional schedule via Settings / `AGINT_LOOP_SCHEDULE=1`). Human review: hub `#inbox`.

## Home (Home Assistant)

When `AGINT_HA=1` (or `HA_URL` + `HA_TOKEN` are set), the hub proxies an existing Home Assistant instance: `#home` dashboard, `/handoff/home/{status,entities,call,stream}`, and `home_list_entities` / `home_get_state` / `home_call_service` chat tools. Token stays server-side; UI uses hub SSE (not browser→HA). Do not use `AGINT_HOME` for this flag — that env var is the program path. See [docs/HOME.md](docs/HOME.md).

## UI/UX

Before any UI, UX, visual, or user-facing text work (hub screens, floating shell, CLI output, HTTP errors, MCP text, docs, generated file labels), load ux-laws, ui-deslop, unslop, and agint-ui-ux. Those four skills live under `skills/` and are linked from `.cursor/skills/`. ux-laws, ui-deslop, and unslop are controlled copies. Do not edit them here. agint-ui-ux adds AGInt surfaces and never weakens the other three. Hub visual work still follows `skills/agint-hub-ui/SKILL.md`. Mobile generation still follows `skills/mobile-ui-agent/SKILL.md`.

## Ask the user only if needed

- Linux vs Windows (script family)
- Whether they want vision this session (`BONSAI_MMPROJ` vs text-only)
- Whether they already cloned Bonsai-demo (it will be renamed to `AGInt/bonsai-2`)
