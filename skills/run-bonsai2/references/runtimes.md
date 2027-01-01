# Runtimes that do not run Bonsai 2

Generic local-LLM skills optimize for Q4_K_M GGUFs and Ollama. Bonsai 2 is a custom ggml type plus an activation Hadamard transform.

| Runtime | Bonsai 2 |
| --- | --- |
| PrismML llama.cpp `prism` / demo `bin/` | Required. Native PTQ1_0 and PQ2_0 kernels. |
| ggml-org/llama.cpp (recent) | Refuses PTQ1_0/PQ2_0. Loads a plain Q2_0 as garbage. OK for 1-bit Q1_0 and ternary `*_g64.gguf` only. |
| Ollama | Bundles stock llama.cpp. Cannot run Bonsai 2. |
| LM Studio GGUF | Stock llama.cpp. LM Studio Bonsai docs are **MLX on Apple Silicon**. |
| vLLM / SGLang / TGI | Wrong weight format. Do not convert this GGUF into safetensors to "make vLLM work". |
| llama-cpp-python wheels | Stock kernels. |
| Hugging Face `llama-cli -hf repo:Q4_K_M` | Wrong file. There is no Q4_K_M of Bonsai 2. |

## How to tell the binary is right

Load log should mention the PrismML / fork build, accept `PTQ1_0` or `PQ2_0`, and offload every layer with `-ngl 99`. Memory during inference should stay near weights + KV, not jump toward FP16 (~54 GB).

If generation is "fine" but VRAM is 20+ GB equivalent on a 16 GB card, the runtime is dequantizing. Stop and replace the binary.
