import type { RouteDecision } from "../handoff.ts"

/**
 * Action Fusion (SoL-Pi): when the model is about to mutate a file and then
 * validate, prefer one observation (edit + then_run) over a wasted round trip.
 * AGInt cannot patch llama.cpp --agent tool schemas, so we inject the contract
 * into the plan system message for tools / code routes.
 */
export function actionFusionGuidance(decision: RouteDecision): string | null {
  if (!decision.allowTools && decision.task !== "tools" && decision.task !== "code") {
    return null
  }
  return [
    "Harness: Action Fusion (SoL-Pi / AGInt).",
    "When you edit or write a file and the next useful step is a deterministic check (test, typecheck, build, lint), fuse them:",
    "1) mutate the file",
    "2) immediately run the validation command in the same turn when the tool surface allows it",
    "3) return one observation that includes both the mutation result and the command output",
    "Do not spend a full model round trip just to choose `run` after a successful write.",
    "Keep inspection-only commands (cat, head, git diff) as separate actions when you still need their output to decide the next edit.",
  ].join("\n")
}
