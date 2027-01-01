/** Event-sourced run records: unify execution and business state (12-factor 5/12). */

import type { Questionnaire } from "../questions/types.ts"

export type RunToolCall = {
  name: string
  args?: Record<string, unknown>
  ok: boolean
  /** Download name when the tool produced a file. */
  file?: string
}

export type RunPendingAsk = {
  questionnaire: Questionnaire
  callId: string
}

export type RunStatus = "running" | "done" | "blocked" | "error" | "paused"

export type RunEvent =
  | { type: "created"; at: string; path: string; task: string; handler: string }
  | { type: "tool_call"; at: string; call: RunToolCall }
  | { type: "reply"; at: string; finishReason: string; blocked: boolean; reply: string }
  | { type: "paused"; at: string; questionnaire: Questionnaire; callId: string }
  | { type: "error"; at: string; message: string }

export type RunRecord = {
  id: string
  createdAt: string
  updatedAt: string
  status: RunStatus
  path: string
  task: string
  handler: string
  /** Working message list as the tool loop built it (for resume/replay). */
  messages: unknown[]
  toolCalls: RunToolCall[]
  reply: string
  finishReason: string
  harness?: Record<string, unknown>
  metrics?: string
  /** Serialized RouteDecision so an interrupted run can be resumed. */
  decision?: unknown
  /** Present while status is paused waiting on ask_user. */
  pending?: RunPendingAsk
  events: RunEvent[]
}

export type RunSummary = {
  id: string
  createdAt: string
  updatedAt: string
  status: RunStatus
  task: string
  handler: string
  toolCalls: number
  finishReason: string
}
