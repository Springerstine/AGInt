/** Durable loop state outside the chat window. */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
} from "node:fs"
import { join } from "node:path"
import type { GateReport } from "./loop-gate.ts"

export type LoopState = {
  updatedAt: string
  lastTask: string
  lastHandler: string
  lastJobs: string
  lastGate: string
  lastGateOk: boolean | null
  lastVerify: string
  lastVerifyOk: boolean | null
  leftovers: string[]
  nextActions: string[]
  acceptedChanges: number
  gatePasses: number
  gateFails: number
  notes: string
}

export const DEFAULT_VISION = `# AGInt vision

Standing destination for long agent loops. Edit freely; STATE.md holds position.

## Destination

1. Local AI stack: decision kernel on CPU \`:18081\`, Bonsai 2 PTQ1_0 on CUDA \`:18080\`, classified front door on \`:8080\`.
2. \`npm run lint\`, \`npm run build\`, and \`npm run handoff:selftest\` stay green.
3. Smoke scripts (\`scripts/smoke-chat.sh\`, \`scripts/smoke-handoff.sh\`) pass after \`./deploy\`.
4. Mobile UI generation follows \`skills/mobile-ui-agent\` with exit-code evidence, not screenshot-only “done.”
5. Overnight work is loop-shaped only: recurring, auto-rejectable, budgeted, with a human review inbox for judgment calls.

## Not the destination

- Architecture rewrites, auth/payments, production deploys, or vague product work — keep those manual.
- Loading decision kernel or a second large local model onto the 4080 Super.
`

export const DEFAULT_STATE: LoopState = {
  updatedAt: "",
  lastTask: "",
  lastHandler: "",
  lastJobs: "",
  lastGate: "never",
  lastGateOk: null,
  lastVerify: "never",
  lastVerifyOk: null,
  leftovers: [],
  nextActions: ["Run ./setup && ./deploy once; then npm run handoff:selftest."],
  acceptedChanges: 0,
  gatePasses: 0,
  gateFails: 0,
  notes: "Fresh STATE.md. Position starts empty; VISION.md holds the destination.",
}

export function visionPath(root: string) {
  return join(root, "VISION.md")
}

export function statePath(root: string) {
  return join(root, "STATE.md")
}

export function loopLogDir(root: string) {
  return join(root, "logs", "loop")
}

export function errorLedgerPath(root: string) {
  return join(loopLogDir(root), "error-ledger.md")
}

export function metricsPath(root: string) {
  return join(loopLogDir(root), "metrics.jsonl")
}

export function ensureVision(root: string) {
  const path = visionPath(root)
  if (!existsSync(path)) writeFileSync(path, DEFAULT_VISION, "utf8")
  return path
}

export function readVision(root: string): string {
  ensureVision(root)
  return readFileSync(visionPath(root), "utf8")
}

function encodeList(items: string[]) {
  if (!items.length) return "(none)"
  return items.map((item) => `- ${item}`).join("\n")
}

function decodeList(block: string): string[] {
  return block
    .split("\n")
    .map((line) => line.replace(/^\s*-\s*/, "").trim())
    .filter((line) => line && line !== "(none)")
}

export function formatStateMarkdown(state: LoopState): string {
  return `# AGInt state

Updated: ${state.updatedAt || "(never)"}

## Last run

- task: ${state.lastTask || "(none)"}
- handler: ${state.lastHandler || "(none)"}
- jobs: ${state.lastJobs || "(none)"}
- gate: ${state.lastGate}${state.lastGateOk === null ? "" : state.lastGateOk ? " (pass)" : " (fail)"}
- verify: ${state.lastVerify}${state.lastVerifyOk === null ? "" : state.lastVerifyOk ? " (pass)" : " (fail)"}

## Counters

- accepted_changes: ${state.acceptedChanges}
- gate_passes: ${state.gatePasses}
- gate_fails: ${state.gateFails}
- cost_proxy: gate_pass_rate=${
    state.gatePasses + state.gateFails === 0
      ? "n/a"
      : (state.gatePasses / (state.gatePasses + state.gateFails)).toFixed(2)
  }

## Leftovers

${encodeList(state.leftovers)}

## Next actions

${encodeList(state.nextActions)}

## Notes

${state.notes || "(none)"}
`
}

export function parseStateMarkdown(text: string): LoopState {
  const state: LoopState = { ...DEFAULT_STATE, leftovers: [], nextActions: [] }
  const updated = text.match(/^Updated:\s*(.+)$/m)
  if (updated) state.updatedAt = updated[1]!.trim()
  const pick = (key: string) => {
    const m = text.match(new RegExp(`^-\\s*${key}:\\s*(.+)$`, "m"))
    return m?.[1]?.trim() ?? ""
  }
  state.lastTask = pick("task")
  state.lastHandler = pick("handler")
  state.lastJobs = pick("jobs")
  const gateLine = pick("gate")
  state.lastGate = gateLine.replace(/\s*\((pass|fail)\)\s*$/i, "").trim() || "never"
  if (/\(pass\)/i.test(gateLine)) state.lastGateOk = true
  else if (/\(fail\)/i.test(gateLine)) state.lastGateOk = false
  const verifyLine = pick("verify")
  state.lastVerify = verifyLine.replace(/\s*\((pass|fail)\)\s*$/i, "").trim() || "never"
  if (/\(pass\)/i.test(verifyLine)) state.lastVerifyOk = true
  else if (/\(fail\)/i.test(verifyLine)) state.lastVerifyOk = false
  const num = (key: string) => {
    const m = text.match(new RegExp(`^-\\s*${key}:\\s*([0-9.]+)`, "m"))
    return m ? Number(m[1]) : 0
  }
  state.acceptedChanges = num("accepted_changes")
  state.gatePasses = num("gate_passes")
  state.gateFails = num("gate_fails")
  const leftovers = text.match(/## Leftovers\n([\s\S]*?)(?:\n## |\n*$)/)
  if (leftovers) state.leftovers = decodeList(leftovers[1]!)
  const next = text.match(/## Next actions\n([\s\S]*?)(?:\n## |\n*$)/)
  if (next) state.nextActions = decodeList(next[1]!)
  const notes = text.match(/## Notes\n([\s\S]*?)$/)
  if (notes) state.notes = notes[1]!.trim()
  return state
}

export function readState(root: string): LoopState {
  const path = statePath(root)
  if (!existsSync(path)) {
    const fresh = {
      ...DEFAULT_STATE,
      updatedAt: new Date().toISOString(),
      leftovers: [...DEFAULT_STATE.leftovers],
      nextActions: [...DEFAULT_STATE.nextActions],
    }
    writeFileSync(path, formatStateMarkdown(fresh), "utf8")
    return fresh
  }
  return parseStateMarkdown(readFileSync(path, "utf8"))
}

export function writeState(root: string, state: LoopState) {
  writeFileSync(statePath(root), formatStateMarkdown(state), "utf8")
}

export function recordLoopOutcome(
  root: string,
  input: {
    task: string
    handler: string
    jobs: string
    gate?: GateReport | null
    verifySummary?: string
    verifyOk?: boolean | null
    leftover?: string
    nextAction?: string
    accepted?: boolean
    note?: string
  },
) {
  ensureVision(root)
  const state = readState(root)
  state.updatedAt = new Date().toISOString()
  state.lastTask = input.task
  state.lastHandler = input.handler
  state.lastJobs = input.jobs
  if (input.gate?.ran) {
    state.lastGate = input.gate.summary
    state.lastGateOk = input.gate.ok
    if (input.gate.ok) state.gatePasses += 1
    else state.gateFails += 1
  }
  if (input.verifySummary) {
    state.lastVerify = input.verifySummary
    state.lastVerifyOk = input.verifyOk ?? null
  }
  if (input.leftover) {
    state.leftovers = [...new Set([...state.leftovers, input.leftover])].slice(-20)
  }
  if (input.nextAction) {
    state.nextActions = [...new Set([input.nextAction, ...state.nextActions])].slice(0, 12)
  }
  if (input.accepted) state.acceptedChanges += 1
  if (input.note) state.notes = input.note
  writeState(root, state)
  mkdirSync(loopLogDir(root), { recursive: true })
  appendFileSync(
    metricsPath(root),
    `${JSON.stringify({
      at: state.updatedAt,
      task: input.task,
      handler: input.handler,
      gateOk: input.gate?.ok ?? null,
      verifyOk: input.verifyOk ?? null,
      accepted: Boolean(input.accepted),
      gatePassRate:
        state.gatePasses + state.gateFails === 0
          ? null
          : state.gatePasses / (state.gatePasses + state.gateFails),
    })}\n`,
    "utf8",
  )
  return state
}

export function appendErrorLedger(root: string, entry: string) {
  mkdirSync(loopLogDir(root), { recursive: true })
  const path = errorLedgerPath(root)
  if (!existsSync(path)) {
    writeFileSync(path, "# AGInt loop error ledger\n\nAppend-only. Re-feed into skills on review.\n\n", "utf8")
  }
  appendFileSync(path, `- ${new Date().toISOString()} ${entry.trim()}\n`, "utf8")
}

export function loopSnapshot(root: string) {
  return {
    vision: readVision(root),
    state: readState(root),
    stateMarkdown: formatStateMarkdown(readState(root)),
    paths: {
      vision: visionPath(root),
      state: statePath(root),
      metrics: metricsPath(root),
      errorLedger: errorLedgerPath(root),
    },
  }
}

export type InboxItem = {
  id: string
  kind: "leftover" | "next_action"
  text: string
  createdAt: string
}

/** Human review inbox — leftovers + next actions awaiting accept/reject. */
export function inboxSnapshot(root: string) {
  const state = readState(root)
  const items: InboxItem[] = [
    ...state.leftovers.map((text, i) => ({
      id: `leftover-${i}`,
      kind: "leftover" as const,
      text,
      createdAt: state.updatedAt || "",
    })),
    ...state.nextActions.map((text, i) => ({
      id: `next-${i}`,
      kind: "next_action" as const,
      text,
      createdAt: state.updatedAt || "",
    })),
  ]
  return {
    items,
    counts: {
      leftovers: state.leftovers.length,
      nextActions: state.nextActions.length,
      acceptedChanges: state.acceptedChanges,
    },
    state,
  }
}

export function acceptInboxItem(root: string, id: string) {
  const state = readState(root)
  const leftoverMatch = /^leftover-(\d+)$/.exec(id)
  const nextMatch = /^next-(\d+)$/.exec(id)
  if (leftoverMatch) {
    const idx = Number(leftoverMatch[1])
    const [removed] = state.leftovers.splice(idx, 1)
    if (!removed) return { ok: false as const, message: "Unknown leftover id" }
    state.acceptedChanges += 1
    state.notes = `Accepted leftover: ${removed}`
    state.updatedAt = new Date().toISOString()
    writeState(root, state)
    return { ok: true as const, ...inboxSnapshot(root) }
  }
  if (nextMatch) {
    const idx = Number(nextMatch[1])
    const [removed] = state.nextActions.splice(idx, 1)
    if (!removed) return { ok: false as const, message: "Unknown next-action id" }
    state.acceptedChanges += 1
    state.notes = `Accepted next action: ${removed}`
    state.updatedAt = new Date().toISOString()
    writeState(root, state)
    return { ok: true as const, ...inboxSnapshot(root) }
  }
  return { ok: false as const, message: "Unknown inbox id" }
}

export function rejectInboxItem(root: string, id: string) {
  const state = readState(root)
  const leftoverMatch = /^leftover-(\d+)$/.exec(id)
  const nextMatch = /^next-(\d+)$/.exec(id)
  if (leftoverMatch) {
    const idx = Number(leftoverMatch[1])
    const [removed] = state.leftovers.splice(idx, 1)
    if (!removed) return { ok: false as const, message: "Unknown leftover id" }
    appendErrorLedger(root, `inbox reject leftover: ${removed}`)
    state.notes = `Rejected leftover: ${removed}`
    state.updatedAt = new Date().toISOString()
    writeState(root, state)
    return { ok: true as const, ...inboxSnapshot(root) }
  }
  if (nextMatch) {
    const idx = Number(nextMatch[1])
    const [removed] = state.nextActions.splice(idx, 1)
    if (!removed) return { ok: false as const, message: "Unknown next-action id" }
    appendErrorLedger(root, `inbox reject next: ${removed}`)
    state.notes = `Rejected next action: ${removed}`
    state.updatedAt = new Date().toISOString()
    writeState(root, state)
    return { ok: true as const, ...inboxSnapshot(root) }
  }
  return { ok: false as const, message: "Unknown inbox id" }
}

export function selftestLoopState(): string[] {
  const failures: string[] = []
  const sample: LoopState = {
    ...DEFAULT_STATE,
    updatedAt: "2026-01-01T00:00:00.000Z",
    lastTask: "code",
    lastHandler: "bonsai",
    lastJobs: "generate:bonsai:done",
    lastGate: "lint:pass",
    lastGateOk: true,
    leftovers: ["fix flaky smoke"],
    nextActions: ["rerun handoff:selftest"],
    acceptedChanges: 2,
    gatePasses: 3,
    gateFails: 1,
    notes: "ok",
  }
  const round = parseStateMarkdown(formatStateMarkdown(sample))
  if (round.lastTask !== "code") failures.push("parse task")
  if (round.lastGateOk !== true) failures.push("parse gate ok")
  if (!round.leftovers.includes("fix flaky smoke")) failures.push("parse leftovers")
  if (round.gatePasses !== 3 || round.acceptedChanges !== 2) failures.push("parse counters")
  return failures
}
