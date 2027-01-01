---
name: kernel-bonsai-handoff
description: >
  Orchestrate local AI with AGInt: decision kernel (open-source System 1) decides,
  PrismML Bonsai 2 generates, AGInt compiles. Use when the user mentions
  AGInt, decision kernel, classifier, System One, harness vs orchestrator, model handoff, typed
  routing, or wants classification/guardrails in front of Bonsai 2. This is the
  program, not a walkthrough.
---

# AGInt is the CNS. decision kernel decides. Bonsai 2 generates.

AGInt is the **local AI orchestration program** on this machine. An earlier walkthrough was only the outline used to get the skeleton running. This skill is for the live program: AGInt takes the prompt, asks **decision kernel** for a typed job list, dispatches decision kernel and/or Bonsai 2, then **compiles one reply in code**.

## Orchestrator vs harness vs decision engine

| Term | In this app | Job |
| --- | --- | --- |
| **Orchestrator** | **AGInt** | Multi-worker job graph: classify questions → job list → dispatch → compile. Code, not a model. |
| **Decision engine (System 1)** | **decision kernel** (`convaiinnovations/laya`) | Typed Choice / Score / Noul. Replaced hosted classifier. Cannot write, see, or use tools. |
| **Harness** | **Bonsai `--agent`** + **AGInt `src/harness/`** | Tool loop around **one** generator (read/write/shell, retries). AGInt applies SoL-Pi efficiency (ObservationPack, Evidence reducer, Online Compact, Action Fusion) before messages hit llama-server. |

A harness is not an orchestrator. LangChain's "harness with classifier" wrapped an LLM with a router/guardrail. Here that wrap is AGInt + decision kernel; `--agent` is the inner generation harness, and `src/harness/` is the SoL-Pi token-efficiency layer on the AGInt side. Do not make decision kernel the orchestrator — it has no job list and no compile step.

Do not download hosted classifier onto the 4080 Super. Do not put a second large local model next to Bonsai 2. Do not ask decision kernel or Bonsai to emit a workflow YAML.

## Who does what

| Job | Model | Why |
| --- | --- | --- |
| Route, classify, score, triage, yes/no | **decision kernel** (CPU `:18081`) | Tens of ms typed Choice / Score / Noul. Cannot hallucinate a schema. |
| Guardrail a tool call | **decision kernel** first | Score write/shell risk. Block before llama-server. |
| Chat, explanation, summary | **Bonsai 2** CUDA | decision kernel cannot write text. |
| Code / config | **Bonsai 2** with `--reasoning-budget 2048` | decision kernel cannot emit source. |
| Images / OCR | **Bonsai 2** + mmproj | decision kernel has no vision. |
| Local files and shell | **Bonsai 2** with `--agent` | decision kernel has no tools; it only says whether the call is too risky. |
| Compile the user-facing answer | **AGInt code** | Concatenate decision kernel facts (when requested) with Bonsai prose. No LLM-as-judge merge. |
| Mixed: classify then write | **decision kernel + Bonsai 2**, AGInt compiles | Stackable jobs, not an exclusive handler. |

Mid-run System 1 lives in `src/decide/`: named packs (`route`, `classify`, `tool_call`, `observation`, `verify`), `kernelPlan(decision)`, `decide` / `decideMany`, and `POST /handoff/decide`. Tool calls are guarded and large observations triaged without putting decision kernel on the GPU. See `docs/DECIDE.md`.

Sources: [decision kernel on Hugging Face](https://huggingface.co/convaiinnovations/laya), [decision kernel GitHub](https://github.com/NandhaKishorM/laya). A similar hosted classifier remains an optional fallback (`HOSTED_CLASSIFIER_API_KEY` + `CLASSIFIER_BACKEND=hosted`).

## Local wiring on 16 GB

Call `./deploy` from **`%USERPROFILE%\Developer\AGInt`**. That folder is the source of truth for local AI. The large local model lives in `AGInt\bonsai-2`.

```powershell
cd $env:USERPROFILE\Developer\AGInt
./setup
./deploy
```

`install-agint.ps1` copies this program into AGInt and **moves** a leftover `Developer\Bonsai-demo` to `Developer\AGInt\bonsai-2`. CUDA llama-server starts on `127.0.0.1:18080`, decision kernel on `127.0.0.1:18081`, and the public front door on `http://127.0.0.1:8080`. Every public `POST /v1/chat/completions` is planned by decision kernel before Bonsai runs.

The llama.cpp UI on `:18080` is Bonsai `--agent`. It will search `bonsai-2` and miss decision kernel (separate Python process). Chat at `:8080`.

If bonsai-2, CUDA llama-server, or PTQ1_0 is missing, `./setup` (or deploy) runs `install-4080-super` and skips anything already on disk.

If `./deploy` prints `spawn EINVAL` after waiting for Bonsai, pull AGInt and rerun. Node 20+ on Windows cannot hide a console while inheriting stdio, and cannot spawn `npm.cmd` without a shell.

The AGInt console at `http://127.0.0.1:43173` serves `/handoff/route`, `/handoff/settings`, and the orchestrator playground. `./deploy` is the production front door on `:8080`. It also starts AGInt at sign-in and opens new browser tabs to `#handoff`. Change knobs with `./settings`.

Raw Bonsai without decision kernel: `./scripts/start-4080-super.sh` (binds `:8080` directly). Stop that before deploy, or deploy cannot bind the public port.

decision kernel needs Python **3.10–3.12**. Keep `CUDA_VISIBLE_DEVICES=-1` and `USE_TF=0`. Do not preload the multilingual + typed-decisions checkpoints unless you need them.

## Questions AGInt asks decision kernel

Defined in `src/handoff.ts` (`KERNEL_QUESTIONS`):

- `task` Choice: `classify_only` | `chat` | `code` | `vision` | `tools` | `long_reason`
- `needs_generation` Noul
- `needs_vision` Noul
- `run_classify` Noul — include a typed label in the user-facing reply
- `tool_risk` Score: none / read-only / write-or-shell
- `thinking_need` Score: none / light / medium / heavy

Code (not decision kernel) then builds a **job list** (`classify` and/or `generate`), sets Bonsai's `thinking_budget_tokens`, and compiles the reply. Write/shell risk ≥ 1.6 never reaches llama-server.

## SoL-Pi harness (token / KV efficiency)

Before Bonsai sees a multi-turn tools or long-log prompt, AGInt runs the four mechanisms from NVIDIA's SoL-Pi paper ([arXiv:2609.20519](https://arxiv.org/abs/2609.20519)):

1. **Action Fusion** — system guidance to fuse edit + validate into one observation.
2. **ObservationPack** — large tool blobs become handles after two full sends (`.agint/observations/`).
3. **Evidence-Preserving Reducer** — long build/test logs → verified quote receipts (deterministic; fail closed).
4. **Online Context Compact** — collapse older turns when estimated tokens approach `BONSAI_CTX`.

Details: `docs/SOL-PI-HARNESS.md`. Disable with `HARNESS_SOL_PI=0`.

## Live vs local vs mock

- Local (default): `./setup` installs decision kernel into `.venv-kernel` and marks `models/kernel/.ready`. `./deploy` starts `scripts/kernel-server.py` on `127.0.0.1:18081` on CPU so the large local model keeps the GPU.
- hosted classifier hosted: `HOSTED_CLASSIFIER_API_KEY=tsk_...` and `CLASSIFIER_BACKEND=hosted` (or `auto` if decision kernel is down). There are **no classifier GGUF weights**.
- Mock: heuristic answers of the same schema when decision kernel is not running.
- If a live/local call fails, the router falls back and labels `classifierMode: mock-fallback` or `local-fallback`.

## Do not

- Ask decision kernel to "write a function" or "explain KV cache". It will not generate.
- Ask Bonsai to classify a million tickets one by one. That is decision kernel's job.
- Ask decision kernel or Bonsai to emit a workflow or to merge the final reply. AGInt compiles in code.
- Load decision kernel onto the 4080 Super. It stays on CPU.
- Combine `BONSAI_HOST=0.0.0.0` with `--agent`.
- Ask the writer (Bonsai) to grade its own output as “done.” AGInt’s exit-code gate + fresh verifier do that.

## Done when (exit-code gates — not “looks good”)

Orchestrator / handoff changes are finished only when these succeed:

| Gate | Command | Pass |
| --- | --- | --- |
| Lint | `npm run lint` | exit 0 |
| Build | `npm run build` | exit 0 |
| Router selftest | `npm run handoff:selftest` | exit 0 |
| Smoke handoff | `./scripts/smoke-handoff.sh` | exit 0 + prints task/handler |

Optional after `./deploy`: `./scripts/smoke-chat.sh "Say ready."` against `:8080`.

Loop controls (settings / `.env`): `AGINT_LOOP_GATE=1` runs the gate after `code`/`tools` generations; `AGINT_MAX_AGENT_TURNS` and `AGINT_MAX_WALL_SEC` are hard stops. State lives in `STATE.md`; destination in `VISION.md`.

## Mobile UI generation

When decision kernel routes a job to `code` / `generate` and the prompt is Expo, React Native, iOS, SwiftUI, onboarding, paywalls, or motion polish, Bonsai should load [mobile-ui-agent](../mobile-ui-agent/SKILL.md). decision kernel still only classifies; it does not design screens.

Sibling: [agint-loop-discover](../agint-loop-discover/SKILL.md) for scheduled discovery of leftover/failing work.
