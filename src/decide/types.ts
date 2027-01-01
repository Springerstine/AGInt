/** Shared types for the decision kernel decision kernel. */

import type { KernelAnswer, KernelAnswers, KernelQuestion } from "../handoff.ts"

export type { KernelAnswer, KernelAnswers, KernelQuestion }

export type DecideState =
  | string
  | {
      last_user_message?: string
      has_image?: boolean
      requested_tools?: boolean
      tool_name?: string
      tool_args?: string
      note?: string
      [key: string]: unknown
    }

export type DecideMode = "kernel" | "mock" | "cache"

export type DecideResult = {
  answers: KernelAnswers
  model: string
  mode: DecideMode
  pack?: string
}

export type QuestionPack = Record<string, KernelQuestion>

export type KernelPlan = {
  toolGuard: boolean
  observation: boolean
  verify: boolean
}
