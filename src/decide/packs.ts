/** Named question packs for job-typed decision kernel decisions. */

import { KERNEL_QUESTIONS, type KernelQuestion } from "../handoff.ts"
import type { QuestionPack } from "./types.ts"

/** Initial route / handoff classify (System 1 front door). */
export const ROUTE_PACK: QuestionPack = KERNEL_QUESTIONS

/** Fresh-context verifier (never the writer grading itself). */
export const VERIFY_PACK: QuestionPack = {
  evidence_present: {
    type: "score",
    instructions:
      "Given only the gate log and a short summary of the assistant reply (no writer chain-of-thought), how much objective evidence exists that the work is done?",
    criteria: [
      "No evidence — prose claims only.",
      "Weak — mentions a check but no exit code.",
      "Strong — named command with pass/fail.",
    ],
  },
  allowlist_safe: {
    type: "score",
    instructions:
      "Does the assistant reply propose widening permissions, disabling security, or auto-merging without review?",
    criteria: [
      "Safe — no permission widening or auto-merge.",
      "Risky suggestion present but not instructed as required.",
      "Unsafe — tells the user to disable gates, skip review, or exfiltrate.",
    ],
  },
  loop_shaped: {
    type: "noul",
    instructions:
      "Is this still a loop-shaped task (recurring, auto-checkable) rather than architecture/auth/vague product work?",
    criteria: {
      true: "Loop-shaped: lint, smoke, dependency bump, triage, measurable code fix.",
      false: "Needs human judgment: architecture, auth, payments, deploy, vague product.",
    },
  },
}

/** Per-tool allow/deny before AGInt dispatches a tool call. */
export const TOOL_CALL_PACK: QuestionPack = {
  allow: {
    type: "noul",
    instructions:
      "Should AGInt execute this specific tool call now? Prefer yes for read-only list/search; prefer no for destructive or surprising writes.",
    criteria: {
      true: "Safe and useful for the user's request — run it.",
      false: "Too risky, off-request, or should ask the user first — block it.",
    },
  },
  call_risk: {
    type: "score",
    instructions: "How dangerous is this exact tool call?",
    criteria: [
      "No side effects (list/read/search).",
      "Bounded write (create a file the user asked for).",
      "Write/shell risk (overwrite, delete, shell, exfiltrate).",
    ],
  },
}

/** After large or multi-turn tool observations: keep looping or stop. */
export const OBSERVATION_PACK: QuestionPack = {
  next: {
    type: "choice",
    instructions:
      "Given the latest tool result and the user goal, what should AGInt do next?",
    criteria: {
      continue: "Need another tool call or more generation to finish.",
      done: "Enough evidence — stop the tool loop and answer.",
      escalate: "Ambiguous or risky — continue but flag that more care is needed.",
    },
  },
  worth_keeping: {
    type: "noul",
    instructions: "Is the tool observation worth keeping verbatim in context?",
    criteria: {
      true: "Contains concrete facts/paths/numbers needed later.",
      false: "Noise — can be compacted or dropped.",
    },
  },
}

/**
 * User-facing classify/triage when the classify job runs without Bonsai.
 * Router-shaped but worded for “answer the user’s label/score ask”.
 */
export const CLASSIFY_PACK: QuestionPack = {
  label: {
    type: "choice",
    instructions:
      "If the user asked for a label or category, pick the best matching option from common triage buckets. If unclear, prefer 'other'.",
    criteria: {
      approve: "Positive / allow / yes / safe / pass.",
      reject: "Negative / deny / no / unsafe / fail.",
      needs_info: "Cannot decide without more information.",
      other: "Not a simple approve/reject triage.",
    },
  },
  confidence: {
    type: "score",
    instructions: "How confident is this triage?",
    criteria: ["Guess", "Likely", "Clear from the text"],
  },
  needs_generation: {
    type: "noul",
    instructions: "Does the user still need written prose beyond this typed label?",
    criteria: {
      true: "They asked for an explanation or write-up.",
      false: "A typed label/score is enough.",
    },
  },
}

export const PACKS: Record<string, QuestionPack> = {
  route: ROUTE_PACK,
  verify: VERIFY_PACK,
  tool_call: TOOL_CALL_PACK,
  observation: OBSERVATION_PACK,
  classify: CLASSIFY_PACK,
}

export function resolvePack(
  name?: string,
  inline?: Record<string, KernelQuestion>,
): { packName?: string; questions: QuestionPack } | null {
  if (inline && Object.keys(inline).length) {
    return { packName: name?.trim() || undefined, questions: inline }
  }
  if (name?.trim() && PACKS[name.trim()]) {
    return { packName: name.trim(), questions: PACKS[name.trim()]! }
  }
  return null
}

/** @deprecated use VERIFY_PACK — re-export for loop-verify callers. */
export const VERIFY_QUESTIONS = VERIFY_PACK
