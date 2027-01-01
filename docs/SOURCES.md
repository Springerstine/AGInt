# Sources

AGInt is the local AI orchestration program. Vendor pages below are for the Bonsai 2 runtime nested under `AGInt/bonsai-2`. Checked September 2026. Prefer those pages if a llama.cpp flag has moved.

## PrismML / Bonsai 2

| Resource | URL |
| --- | --- |
| Bonsai 2 docs | https://docs.prismml.com/bonsai-2-27b |
| Quickstart | https://docs.prismml.com/get-started/quickstart |
| llama.cpp runtime | https://docs.prismml.com/run/llamacpp |
| Server | https://docs.prismml.com/run/server |
| Formats | https://docs.prismml.com/download/formats |
| Troubleshooting | https://docs.prismml.com/resources/troubleshooting |
| Docs index | https://docs.prismml.com/llms.txt |
| GGUF weights | https://huggingface.co/prism-ml/Ternary-Bonsai-2-27B-gguf |
| Demo repo | https://github.com/PrismML-Eng/Bonsai-demo |
| Demo AGENTS.md | https://github.com/PrismML-Eng/Bonsai-demo/blob/main/AGENTS.md |
| llama.cpp fork | https://github.com/PrismML-Eng/llama.cpp |

Hub filenames verified via `https://huggingface.co/api/models/prism-ml/Ternary-Bonsai-2-27B-gguf/tree/main`.

## GitHub SKILL files (local LLM / llama.cpp)

| Skill | Repo | URL |
| --- | --- | --- |
| huggingface-local-models | huggingface/skills | https://github.com/huggingface/skills/blob/main/skills/huggingface-local-models/SKILL.md |
| run-llms | av/harbor | https://github.com/av/harbor/blob/main/skills/run-llms/SKILL.md |
| llama-cpp | NousResearch/hermes-agent | https://github.com/NousResearch/hermes-agent/blob/main/skills/mlops/inference/llama-cpp/SKILL.md |
| llama-cpp | joecastelino/jay-skill-pack | https://github.com/joecastelino/jay-skill-pack/blob/main/skills/mlops/inference/llama-cpp/SKILL.md |
| local-llm-deployment | tangzheng202202/hermes-skills | https://github.com/tangzheng202202/hermes-skills/blob/main/03-mlops/mlops/local-llm-deployment/SKILL.md |
| local-models | glebis/claude-skills | https://github.com/glebis/claude-skills/blob/62602f8c/local-models/SKILL.md |
| Cursor skill layout | addyosmani/agent-skills | https://github.com/addyosmani/agent-skills/blob/HEAD/docs/cursor-setup.md |

How those skills were used: `skills/run-bonsai2/references/github-skills-survey.md`.

## GitHub SKILL files (iOS / mobile UI)

Catalog from [jaimintf status 2101017883870667052](https://x.com/jaimintf/status/2101017883870667052). Distilled into `skills/mobile-ui-agent` (Cursor: `.cursor/skills/mobile-ui-agent`).

| Skill | Repo | URL |
| --- | --- | --- |
| Expo skills (overview + leaves) | expo/skills | https://github.com/expo/skills |
| appllama-usage / appllama-app-design-skill | Appllama/appllama-skills | https://github.com/Appllama/appllama-skills |
| animate-expo (+ design/animation pack) | emilkowalski/skills | https://github.com/emilkowalski/skills |
| react-native-skills | vercel-labs/agent-skills | https://github.com/vercel-labs/agent-skills/tree/main/skills/react-native-skills |
| swiftui-pro | twostraws/SwiftUI-Agent-Skill | https://github.com/twostraws/SwiftUI-Agent-Skill |

How those skills were used: `skills/mobile-ui-agent/references/ios-skills-survey.md`.

## Loop engineering

Inspired by [polydao — Claude Loop Engineering](https://x.com/polydao/status/2083061585858158636). AGInt implements the shapes locally (not Claude cloud `/goal`/`/schedule`):

| Piece | Path |
| --- | --- |
| Destination | `VISION.md` |
| Position | `STATE.md` |
| Discovery skill | `skills/agint-loop-discover/SKILL.md` |
| Scheduled entry | `scripts/agint-loop.sh` / `scripts/agint-loop.ps1` |
| Exit-code gates | `src/loop-gate.ts` (`AGINT_LOOP_GATE`) |
| Fresh verifier | `src/loop-verify.ts` (`AGINT_LOOP_VERIFY`) |
| Context pack | `src/loop-context.ts` |
| Worktree isolation | `src/loop-worktree.ts` (`.agint-worktrees/`) |
| Metrics / error ledger | `logs/loop/` (gitignored) |

## decision kernel (System 1) and hosted classifier

Checked September 2026. AGInt's default classifier is [decision kernel](https://huggingface.co/convaiinnovations/laya) (Apache 2.0, ModernBERT 421M). A similar hosted classifier remains an optional API with no public GGUF.

| Resource | URL |
| --- | --- |
| decision kernel model card | https://huggingface.co/convaiinnovations/laya |
| decision kernel GitHub | https://github.com/NandhaKishorM/laya |
| decision kernel PyPI | https://pypi.org/project/laya/ |
| Hosted classifier API | Optional similar classifier. No public GGUF. |

decision kernel primitive: `agent.predict(state, questions)` with typed `noul` / `choice` / `score`. AGInt wraps that in `scripts/kernel-server.py` on `:18081`. It cannot generate text. Pair it with Bonsai 2 for anything that needs a written reply. AGInt is the orchestrator; Bonsai `--agent` is the generation harness.

## Harness efficiency (SoL-Pi)

| Resource | URL |
| --- | --- |
| SoL-Pi paper | https://arxiv.org/abs/2609.20519 |
| SoL-Pi code | https://github.com/NVlabs/SoL-Pi |
| SoL-Pi project page | https://nvlabs.github.io/SoL-Pi/ |
| AGInt mapping | [SOL-PI-HARNESS.md](SOL-PI-HARNESS.md) |

NVIDIA's search kept four mechanisms: Action Fusion, Online Context Compact, ObservationPack, Evidence-Preserving Reducer. AGInt ports them onto the orchestrator → Bonsai message path (`src/harness/`).
