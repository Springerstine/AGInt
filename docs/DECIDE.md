# decision kernel decision kernel

AGInt calls [decision kernel](https://huggingface.co/convaiinnovations/laya) as a **job-typed System 1 kernel**: typed Choice / Score / Noul packs, not freeform chat. decision kernel stays on **CPU** (`CUDA_VISIBLE_DEVICES=-1`) so the 4080 Super keeps VRAM for Bonsai 2. Do not load decision kernel or a second large local model onto the GPU.

Implementation: [`src/decide/`](../src/decide/).

## Packs

| Pack | When |
| --- | --- |
| `route` | Front-door classify (`KERNEL_QUESTIONS`) |
| `classify` | Classify-only job — user-facing triage label |
| `tool_call` | Before each tool dispatch (allow / call_risk) |
| `observation` | After large or multi-turn tool results (continue / done / escalate) |
| `verify` | Fresh-context loop verifier |

`kernelPlan(decision)` turns these on from `task` / `allowTools` / env kill-switches.

## API

```bash
# Single
curl -s http://127.0.0.1:8080/handoff/decide \
  -H 'content-type: application/json' \
  -d '{"pack":"classify","state":{"last_user_message":"approve this"}}'

# Batch (bounded concurrency, default 4)
curl -s http://127.0.0.1:8080/handoff/decide \
  -H 'content-type: application/json' \
  -d '{"pack":"tool_call","concurrency":4,"states":[{"last_user_message":"list"},{"last_user_message":"write"}]}'
```

Inline `questions{}` overrides a named `pack`. Same session/loopback auth as other `/handoff/*` routes.

## Mid-run hooks

- **Tool guard** — when `allowTools`, decision kernel scores each call before dispatch (`ask_user` skipped). Blocked calls return a tool error so Bonsai can recover. `AGINT_TOOL_GUARD=0` disables.
- **Observation triage** — on `tools`/`code` after a large result or turn ≥ 2: `done` stops the tool loop; `escalate` injects a care note. `AGINT_OBS_TRIAGE=0` disables.
- **Memo cache** — identical `(questions, state)` within ~8s reuse the last answer (mode `cache`).

## Throughput

`decideMany(states, questions, { concurrency })` runs bounded parallel POSTs to decision kernel `/v1/systemone`. Use this for multi-row triage instead of one large local model call per row.

## Fallback

If the sidecar is down or `CLASSIFIER_BACKEND=mock`, the kernel returns deterministic mock answers (`mode: "mock"`). Route classify still prefers live decision kernel when healthy and falls back through the existing hub path.
