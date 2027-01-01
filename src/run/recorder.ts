/** Thin recorder that folds events into a run and persists after each step. */

import type { Questionnaire } from "../questions/types.ts"
import { applyEvent, emptyRun } from "./reducer.ts"
import { newRunId, saveRun } from "./store.ts"
import type { RunRecord, RunToolCall } from "./types.ts"

export type RunHandle = {
  root: string
  run: RunRecord
}

/** Start a run (status running) and persist it, so a crash leaves a trace. */
export function beginRun(input: {
  root: string
  path: string
  task: string
  handler: string
  messages?: unknown[]
  decision?: unknown
}): RunHandle {
  const at = new Date().toISOString()
  let run = emptyRun(newRunId(), at)
  run = applyEvent(run, {
    type: "created",
    at,
    path: input.path,
    task: input.task,
    handler: input.handler,
  })
  if (input.messages) run = { ...run, messages: input.messages }
  if (input.decision !== undefined) run = { ...run, decision: input.decision }
  const handle = { root: input.root, run }
  saveRun(input.root, run)
  return handle
}

export function recordToolCall(handle: RunHandle, call: RunToolCall): void {
  handle.run = applyEvent(handle.run, { type: "tool_call", at: new Date().toISOString(), call })
  saveRun(handle.root, handle.run)
}

export function finishRun(
  handle: RunHandle,
  input: {
    reply: string
    finishReason: string
    blocked: boolean
    messages?: unknown[]
    harness?: Record<string, unknown>
    metrics?: string
  },
): RunRecord {
  if (input.messages) handle.run = { ...handle.run, messages: input.messages }
  if (input.harness) handle.run = { ...handle.run, harness: input.harness }
  if (input.metrics) handle.run = { ...handle.run, metrics: input.metrics }
  handle.run = applyEvent(handle.run, {
    type: "reply",
    at: new Date().toISOString(),
    finishReason: input.finishReason,
    blocked: input.blocked,
    reply: input.reply,
  })
  saveRun(handle.root, handle.run)
  return handle.run
}

export function failRun(handle: RunHandle, message: string): RunRecord {
  handle.run = applyEvent(handle.run, { type: "error", at: new Date().toISOString(), message })
  saveRun(handle.root, handle.run)
  return handle.run
}

/** Pause a run waiting on ask_user; persist questionnaire + working messages. */
export function pauseRun(
  handle: RunHandle,
  input: { questionnaire: Questionnaire; callId: string; messages?: unknown[] },
): RunRecord {
  if (input.messages) handle.run = { ...handle.run, messages: input.messages }
  handle.run = applyEvent(handle.run, {
    type: "paused",
    at: new Date().toISOString(),
    questionnaire: input.questionnaire,
    callId: input.callId,
  })
  saveRun(handle.root, handle.run)
  return handle.run
}
