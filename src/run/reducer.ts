/** Pure reducer over run events — the run is a stateless fold of its history. */

import type { RunEvent, RunRecord } from "./types.ts"

export function emptyRun(id: string, now = new Date().toISOString()): RunRecord {
  return {
    id,
    createdAt: now,
    updatedAt: now,
    status: "running",
    path: "",
    task: "",
    handler: "",
    messages: [],
    toolCalls: [],
    reply: "",
    finishReason: "",
    events: [],
  }
}

/** Fold one event into the run. Never mutates the input. */
export function applyEvent(run: RunRecord, event: RunEvent): RunRecord {
  const next: RunRecord = {
    ...run,
    updatedAt: event.at,
    events: [...run.events, event],
  }
  switch (event.type) {
    case "created":
      next.path = event.path
      next.task = event.task
      next.handler = event.handler
      next.status = "running"
      return next
    case "tool_call":
      next.toolCalls = [...run.toolCalls, event.call]
      return next
    case "reply":
      next.reply = event.reply
      next.finishReason = event.finishReason
      next.status = event.blocked ? "blocked" : "done"
      next.pending = undefined
      return next
    case "paused":
      next.status = "paused"
      next.pending = { questionnaire: event.questionnaire, callId: event.callId }
      return next
    case "error":
      next.status = "error"
      next.pending = undefined
      return next
    default:
      return next
  }
}

/** Re-derive a run purely from its event log (used for replay + tests). */
export function replayEvents(id: string, events: RunEvent[]): RunRecord {
  return events.reduce(applyEvent, emptyRun(id, events[0]?.at))
}
