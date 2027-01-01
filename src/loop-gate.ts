/** Exit-code gates for loop engineering — no self-praise. */

import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { join } from "node:path"
import type { ChatMessage } from "./handoff.ts"
import { normalizeWindowsSpawn } from "./spawn-win.ts"

export type GateId = "lint" | "build" | "handoff_selftest"

export type GateResult = {
  id: GateId
  command: string
  ok: boolean
  code: number | null
  ms: number
  stdout: string
  stderr: string
}

export type GateReport = {
  ran: boolean
  ok: boolean
  results: GateResult[]
  summary: string
}

const GATE_COMMANDS: Record<GateId, { command: string; args: string[] }> = {
  lint: { command: "npm", args: ["run", "lint"] },
  build: { command: "npm", args: ["run", "build"] },
  handoff_selftest: { command: "npm", args: ["run", "handoff:selftest"] },
}

export function loopGateEnabled(): boolean {
  const raw = process.env.AGINT_LOOP_GATE?.trim().toLowerCase()
  // Default on so code/tools generations fail closed after deploy; set AGINT_LOOP_GATE=0 to opt out.
  if (raw === "0" || raw === "false" || raw === "off") return false
  if (raw === "1" || raw === "true" || raw === "on") return true
  return true
}

export function maxAgentTurns(): number {
  const n = Number(process.env.AGINT_MAX_AGENT_TURNS ?? "12")
  if (!Number.isFinite(n) || n < 1) return 12
  return Math.min(200, Math.floor(n))
}

export function maxWallClockSec(): number {
  const n = Number(process.env.AGINT_MAX_WALL_SEC ?? "600")
  if (!Number.isFinite(n) || n < 30) return 600
  return Math.min(86_400, Math.floor(n))
}

export function shouldGateTask(task: string): boolean {
  return task === "code" || task === "tools"
}

export function toolTurnCount(messages: ChatMessage[]): number {
  return messages.filter((m) => m.role === "tool" || m.role === "function").length
}

export function overAgentTurnCap(messages: ChatMessage[], maxTurns = maxAgentTurns()): boolean {
  return toolTurnCount(messages) >= maxTurns
}

function runOne(root: string, id: GateId, timeoutMs: number): GateResult {
  const spec = GATE_COMMANDS[id]
  const started = Date.now()
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm"
  const target = normalizeWindowsSpawn(npmCmd, spec.args, process.platform === "win32")
  const result = spawnSync(target.command, target.args, {
    cwd: root,
    encoding: "utf8",
    timeout: timeoutMs,
    shell: false,
    env: { ...process.env, FORCE_COLOR: "0" },
  })
  const code = result.status
  const ok = code === 0 && !result.error
  return {
    id,
    command: `${spec.command} ${spec.args.join(" ")}`,
    ok,
    code: code === null || code === undefined ? null : code,
    ms: Date.now() - started,
    stdout: (result.stdout ?? "").slice(0, 4000),
    stderr: ((result.stderr ?? "") || (result.error?.message ?? "")).slice(0, 4000),
  }
}

/** Run objective gates. Prefer the fast lint+selftest pair; include build when AGINT_LOOP_GATE_BUILD=1. */
export function runLoopGates(root: string, opts: { includeBuild?: boolean } = {}): GateReport {
  if (!existsSync(join(root, "package.json"))) {
    return {
      ran: false,
      ok: false,
      results: [],
      summary: "No package.json — gate skipped.",
    }
  }
  const includeBuild =
    opts.includeBuild ??
    (process.env.AGINT_LOOP_GATE_BUILD === "1" ||
      process.env.AGINT_LOOP_GATE_BUILD === "true")
  const ids: GateId[] = includeBuild
    ? ["lint", "build", "handoff_selftest"]
    : ["lint", "handoff_selftest"]
  const perGate = Math.max(30_000, Math.floor((maxWallClockSec() * 1000) / ids.length))
  const results = ids.map((id) => runOne(root, id, perGate))
  const ok = results.every((row) => row.ok)
  const summary = results
    .map((row) => `${row.id}:${row.ok ? "pass" : `fail(${row.code ?? "timeout"})`}`)
    .join(" ")
  return { ran: true, ok, results, summary }
}

export function formatGateSection(report: GateReport): string {
  if (!report.ran) return `## Gate\n${report.summary}`
  const lines = [
    "## Gate",
    report.ok ? "Objective checks passed (exit 0)." : "Objective checks failed — not done.",
    report.summary,
  ]
  for (const row of report.results.filter((r) => !r.ok)) {
    const tail = (row.stderr || row.stdout).trim().split("\n").slice(-8).join("\n")
    if (tail) lines.push(`### ${row.id}\n\`\`\`\n${tail}\n\`\`\``)
  }
  return lines.join("\n")
}

export function selftestLoopGate(): string[] {
  const failures: string[] = []
  if (!shouldGateTask("code") || shouldGateTask("chat")) {
    failures.push("shouldGateTask code/chat")
  }
  if (maxAgentTurns() < 1) failures.push("maxAgentTurns")
  if (maxWallClockSec() < 30) failures.push("maxWallClockSec")
  return failures
}
