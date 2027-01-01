# RTX 4080 Super (16 GB) profile

Ada Lovelace AD103, compute 8.9, 16,376 MiB advertised, ~736 GB/s. Desktop Windows often keeps 0.3–1 GB for the compositor. Treat **15.0–15.4 GB** as the real ceiling.

## Packing

| Packing | Disk | Ada decode | Prefill | Use |
| --- | --- | --- | --- | --- |
| **PTQ1_0** | 5.95 GB | Wins on Ada (4090: 91 vs 81 tok/s) | Slower | **Default on 4080 Super** |
| PQ2_0 | 7.21 GB | Slower on Ada | Wins everywhere | Long prompts, repo agents, demo default |

Expected interactive decode: about two-thirds of the 4090 numbers because of bandwidth, **~60–70 tok/s** with thinking capped. Unlimited `xhigh` thinking will dominate wall-clock time.

## Memory

KV cache (vendor): **64 KiB/token FP16**, ~**18 KiB/token** with `BONSAI_KV4=1`. Runtime overhead ~1.2 GB.

Rough peak, PTQ1_0, vision on GPU, FP16 KV, 0.6 GB display reserve:

| Context | KV | Estimated peak |
| --- | --- | --- |
| 8K | 0.5 GB | ~8.9 GB |
| 32K | 2.0 GB | ~10.4 GB |
| 64K | 4.0 GB | ~12.4 GB |
| 100K | 6.3 GB | ~14.7 GB tight |
| 131K | 8.2 GB | ~16.6 GB OOM unless KV4 |
| 262K | 16.4 GB | KV4 required (~11–12 GB) |

## Recommended flags

```bash
export BONSAI_GGUF=models/bonsai2-gguf/27B/Ternary-Bonsai-2-27B-PTQ1_0.gguf
export BONSAI_MMPROJ=models/bonsai2-gguf/27B/Ternary-Bonsai-2-27B-mmproj-Q8_0.gguf
export BONSAI_CTX=32768
export BONSAI_NGL=99
./scripts/start_llama_server.sh --reasoning-budget 2048 -np 1 --agent --webui-config-file scripts/webui-local.json
```

`./deploy` from **AGInt** (`Developer/AGInt`) is how this orchestration program comes up: classifier on `:8080`, llama-server internal on `:18080`. Use the flags above only when you want raw Bonsai without classifier.

On Windows do **not** set `BONSAI_GGUF` (ignored). Put the GGUF in `models\bonsai2-gguf\27B`, park PQ2_0 if you want PTQ1_0, and pass `-np 1 --agent`. Banner must print `bin\cuda`, never `bin\vulkan`. Without `--agent` the web UI tells the model it is a browser-only session.

Stretch:

- 100K chat: `BONSAI_CTX=100000`, close other GPU apps
- 262K: `BONSAI_CTX=262144 BONSAI_KV4=1 BONSAI_MMPROJ_CPU=1`
- Faster decode, worse multi-turn: `BONSAI_SPECULATIVE=1` (CUDA; disables prompt-cache reuse, `-np 1`)

CUDA images are uncapped. Leave `BONSAI_IMAGE_MAX_TOKENS` unset.

Do **not** also load classifier onto this GPU. classifier is hosted classifier's hosted System One API. See `skills/kernel-bonsai-handoff/SKILL.md`.

## Build notes

Prefer prebuilt CUDA 12.4 or 12.8 binaries from the PrismML llama.cpp release. Compiling on this card: cap parallelism (`-j 2`); the demo CUDA build script does this below 16 GB. Architectures: `89`.
