# AGInt eval harness

Measure before adding complexity. The eval harness (`src/eval/`) is AGInt's yardstick for routing and reply quality, following the agentevals / promptfoo pattern: deterministic trajectory checks plus an LLM-as-judge for goal-success.

## What runs where

- **Routing accuracy (offline, gated):** `src/eval/datasets.ts` turns `SAMPLE_PROMPTS` plus regression scenarios (capability probe, deliverable asks, undecided classifier) into labeled goldens. `scoreRouting` checks `decideRoute` for task/handler/generate/classify/tools. This runs inside `npm run handoff:selftest` and must stay at 100%.
- **Trajectory (deterministic):** `src/eval/matchers.ts` — `trajectoryToolUsed`, `trajectoryToolArgsMatch`, `trajectoryToolSequence`, `trajectoryStepCount`. Fast, offline, cheap.
- **Goal-success (LLM-as-judge):** `src/eval/judge.ts` grades a reply against a rubric using Bonsai locally. The model call is injected, so the parser is unit-tested offline; grading only runs when a hub is up.

## Commands

- `npm run handoff:selftest` — includes `selftestEval()` (matchers, routing accuracy, judge parser, dataset seeds).
- `npm run eval -- --routing` — routing accuracy only, no model needed.
- `npm run eval` — routing plus trajectory + judge against a live hub (`AGINT_EVAL_HUB` or `HANDOFF_PORT`). Reports land in `logs/eval/`.

## Datasets

- `src/eval/datasets.ts` — authoritative routing goldens (TypeScript, gated).
- `src/eval/datasets/chat.jsonl`, `tools.jsonl` — seed cases with rubrics for the live judge. Add production failures here to grow the regression set.
