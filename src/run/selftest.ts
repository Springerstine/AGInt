import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { applyEvent, emptyRun, replayEvents } from "./reducer.ts"
import { beginRun, finishRun, pauseRun, recordToolCall } from "./recorder.ts"
import { listRuns, loadRun, summarize } from "./store.ts"
import type { RunEvent } from "./types.ts"

export function selftestRun(): string[] {
  const failures: string[] = []

  // Pure reducer: created → tool_call → reply.
  const events: RunEvent[] = [
    { type: "created", at: "t0", path: "/v1/chat/completions", task: "tools", handler: "bonsai" },
    { type: "tool_call", at: "t1", call: { name: "create_spreadsheet", ok: true, file: "a.xlsx" } },
    { type: "reply", at: "t2", finishReason: "stop", blocked: false, reply: "done" },
  ]
  const replayed = replayEvents("run-x", events)
  if (replayed.status !== "done") failures.push(`replay status ${replayed.status}`)
  if (replayed.toolCalls.length !== 1 || replayed.toolCalls[0]?.file !== "a.xlsx") {
    failures.push("replay tool calls")
  }
  if (replayed.task !== "tools" || replayed.handler !== "bonsai") failures.push("replay meta")
  if (replayed.reply !== "done") failures.push("replay reply")

  // Reducer is pure (input not mutated).
  const base = emptyRun("run-y", "t0")
  const after = applyEvent(base, { type: "error", at: "t1", message: "boom" })
  if (base.events.length !== 0) failures.push("reducer mutated input")
  if (after.status !== "error") failures.push("error status")

  // Blocked reply → blocked status.
  const blocked = replayEvents("run-b", [
    { type: "created", at: "t0", path: "/x", task: "code", handler: "bonsai" },
    { type: "reply", at: "t1", finishReason: "content_filter", blocked: true, reply: "no" },
  ])
  if (blocked.status !== "blocked") failures.push("blocked status")

  // Recorder + store round trip.
  const root = mkdtempSync(join(tmpdir(), "agint-runs-"))
  try {
    const handle = beginRun({
      root,
      path: "/v1/chat/completions",
      task: "tools",
      handler: "bonsai",
      messages: [{ role: "user", content: "hi" }],
    })
    if (handle.run.status !== "running") failures.push("begin status")
    recordToolCall(handle, { name: "create_csv", ok: true, file: "t.csv" })
    finishRun(handle, { reply: "here", finishReason: "stop", blocked: false })

    const loaded = loadRun(root, handle.run.id)
    if (!loaded || loaded.status !== "done") failures.push("persist round trip")
    if (loaded?.toolCalls[0]?.name !== "create_csv") failures.push("persist tool call")
    if (summarize(loaded!).toolCalls !== 1) failures.push("summary tool count")

    const runs = listRuns(root)
    if (runs.length !== 1 || runs[0]?.id !== handle.run.id) failures.push("list runs")
    if (loadRun(root, "../../etc/passwd")) failures.push("load must refuse traversal")

    // Pause with questionnaire pending.
    const pauseHandle = beginRun({
      root,
      path: "/v1/chat/completions",
      task: "tools",
      handler: "bonsai",
      messages: [{ role: "user", content: "which?" }],
      decision: { task: "tools" },
    })
    const questionnaire = {
      title: "Pick",
      questions: [
        {
          id: "os",
          prompt: "Which OS?",
          options: [
            { id: "win", label: "Windows" },
            { id: "linux", label: "Linux" },
          ],
        },
      ],
    }
    pauseRun(pauseHandle, {
      questionnaire,
      callId: "call_ask",
      messages: [
        { role: "user", content: "which?" },
        { role: "assistant", content: "", tool_calls: [{ id: "call_ask" }] },
      ],
    })
    const paused = loadRun(root, pauseHandle.run.id)
    if (!paused || paused.status !== "paused") failures.push("pause status")
    if (paused?.pending?.callId !== "call_ask") failures.push("pause pending callId")
    if (paused?.pending?.questionnaire.title !== "Pick") failures.push("pause questionnaire")
  } finally {
    rmSync(root, { recursive: true, force: true })
  }

  // Pure paused event carries questionnaire.
  const pausedReplay = replayEvents("run-p", [
    { type: "created", at: "t0", path: "/x", task: "tools", handler: "bonsai" },
    {
      type: "paused",
      at: "t1",
      callId: "c1",
      questionnaire: {
        questions: [
          {
            id: "q1",
            prompt: "A?",
            options: [
              { id: "y", label: "Yes" },
              { id: "n", label: "No" },
            ],
          },
        ],
      },
    },
  ])
  if (pausedReplay.status !== "paused" || pausedReplay.pending?.callId !== "c1") {
    failures.push("replay paused pending")
  }

  return failures
}
