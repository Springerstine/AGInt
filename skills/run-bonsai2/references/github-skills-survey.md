# GitHub SKILL files this guide was distilled from

These are real agent skills for local LLMs. They are correct for typical GGUFs and **wrong as-is for Bonsai 2**. Steal structure; do not steal their default stack.

## Layout patterns to keep

From [addyosmani/agent-skills cursor-setup](https://github.com/addyosmani/agent-skills/blob/HEAD/docs/cursor-setup.md):

- One folder per skill: `SKILL.md` with YAML `name` + `description` (the description is how Cursor decides to load it)
- Put workflows in `.cursor/skills/<name>/`, not in always-on rules
- Keep a thin routing rule; put tables and commands in the skill and `references/`

From [huggingface/skills huggingface-local-models](https://github.com/huggingface/skills/blob/main/skills/huggingface-local-models/SKILL.md):

- Hub tree API is the filename source of truth
- Prefer exact `--hf-file` when names are non-standard (`PTQ1_0`, not `Q4_K_M`)
- Treat `mmproj-*.gguf` as projector weights, not the model

From [av/harbor run-llms](https://github.com/av/harbor/blob/main/skills/run-llms/SKILL.md):

- Backend decision tree before any install command
- Separate Ollama / llama.cpp / vLLM paths
- VRAM and GPU troubleshooting as a playbook, not a blog

From [NousResearch/hermes-agent llama-cpp](https://github.com/NousResearch/hermes-agent/blob/main/skills/mlops/inference/llama-cpp/SKILL.md) and [joecastelino/jay-skill-pack llama-cpp](https://github.com/joecastelino/jay-skill-pack/blob/main/skills/mlops/inference/llama-cpp/SKILL.md):

- `-ngl` as high as VRAM allows
- Context is a memory dial
- OpenAI-compatible `llama-server` as the integration surface
- Their Q4_K_M default does **not** apply here

From [tangzheng202202/hermes-skills local-llm-deployment](https://github.com/tangzheng202202/hermes-skills/blob/main/03-mlops/mlops/local-llm-deployment/SKILL.md):

- Detect GPU/VRAM first
- Emit a deployment script instead of improvising flags in chat

From [PrismML-Eng/Bonsai-demo AGENTS.md](https://github.com/PrismML-Eng/Bonsai-demo/blob/main/AGENTS.md):

- Vendor-specific knobs: `BONSAI_KV4`, `BONSAI_SPECULATIVE`, `BONSAI_MMPROJ_CPU`, reasoning budgets
- The stock-binary gibberish warning
- CUDA vs Metal speculative-decoding advice

## What to discard from generic skills

- `ollama pull …`
- `Q4_K_M` as the universal quant
- `brew install llama.cpp` / `winget install llama.cpp` for this model
- `llama-server -hf org/model:UD-Q4_K_M`
- Partial offload heuristics for 70B dense models (Bonsai 2 PTQ1_0 is ~6 GB; offload everything)
