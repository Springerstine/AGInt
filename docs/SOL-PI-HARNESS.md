# SoL-Pi harness (NVIDIA)

AGInt's generation path applies the four mechanisms that survived NVIDIA's
SoL-Pi auto-research loops ([arXiv:2609.20519](https://arxiv.org/abs/2609.20519),
[NVlabs/SoL-Pi](https://github.com/NVlabs/SoL-Pi)).

AGInt remains the **orchestrator**. Bonsai `--agent` remains the **tool loop**.
These mechanisms run in AGInt **before** messages hit llama-server, so they cut
KV traffic on the 4080 Super without patching PrismML's fork.

| SoL-Pi mechanism | AGInt module | What changes on `:8080` |
| --- | --- | --- |
| **Action Fusion** | `src/harness/action-fusion.ts` | **Guidance only.** Tools/code plans tell Bonsai to fuse edit + validate into one observation when possible. AGInt cannot fuse llama.cpp `--agent` tools itself; there is no AGInt-owned tool proxy yet. |
| **ObservationPack** | `src/harness/observation-pack.ts` | After two full sends, large tool/log blobs become a stable handle + head/tail excerpt. Originals land in `.agint/observations/`; retrieve via session-auth `GET /handoff/observations/:id`. |
| **Evidence-Preserving Reducer** | `src/harness/evidence-reducer.ts` | Long build/test logs become receipts whose every quote appears byte-for-byte in the source. Fail closed. Uses a deterministic extractor so decision kernel/Bonsai VRAM stay untouched. |
| **Online Context Compact** | `src/harness/context-compact.ts` | When estimated tokens exceed ~55% of `BONSAI_CTX` (or 85% for window protection), older turns collapse into a compact card. |

Master switch: `HARNESS_SOL_PI=0` disables all four. Per-mechanism flags are in `.env.example`.

Responses include `harness` stats and an `x-agint-harness` header (`pack=…;receipts=…;compact=…;fusion=…;tok=before->after`).

Selftest: `npm run handoff:selftest` (covers `src/harness/selftest.ts`).
