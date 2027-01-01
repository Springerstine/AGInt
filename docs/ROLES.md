# AGInt roles and replan

Two optional, default-off mechanisms for deliberate work, both respecting the single-GPU constraint (never a second model — roles run sequentially on the one Bonsai).

## Sequential roles (`AGINT_ROLES=1`)

Planner to worker to critic, each a separate Bonsai call with a clean, scoped context, each returning a compact summary (CrewAI roles / Anthropic subagents, adapted).

- `planner` outlines 3-6 terse steps.
- `worker` writes the full answer following the plan.
- `critic` reviews with a fresh context; replies `APPROVED` (keep the answer) or returns a corrected answer.

Applies only to deliberate, no-tool turns (`long_reason`, `code`, or low-confidence classifications) — see `rolesApply` in `src/handoff-server.ts`. Tool turns keep the buffered tool loop; roles turns are excluded from live streaming. Bounded by `AGINT_MAX_AGENT_TURNS` / `AGINT_MAX_WALL_SEC`. Planner/critic output is surfaced as `reasoning_content` (the Reasoning dropdown).

## Bounded replan (`AGINT_REPLAN=1`)

When a non-tool reply comes back empty or fail-closed, AGInt retries once with the failure compacted into context (12-factor factor 9: compact errors into the context window) instead of returning nothing. One retry only, then the original reply stands.

- `shouldReplan(finishReason, text)` triggers on empty replies, `content_filter`, or known failure markers.
- `buildReplanMessages(request, failedReply, reason)` carries the failed attempt (truncated) forward so the model does not repeat it.

Both are gated on the Phase 1 evals: enable, run `npm run eval`, and keep them only if they win. Modules: `src/roles/roles.ts`, `src/roles/replan.ts`.
