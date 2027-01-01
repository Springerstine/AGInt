/** Deterministic context pack — rules decide facts before Bonsai writes. */

import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { inspectRuntime, formatRuntimeReport } from "./runtime.ts"
import { kernelReady, LOCAL_CLASSIFIER_MODEL } from "./local-classifier.ts"
import { maxAgentTurns, maxWallClockSec, loopGateEnabled } from "./loop-gate.ts"
import { readState, readVision } from "./loop-state.ts"
import { formatCoreBlocks, readCoreBlocks } from "./memory/index.ts"

export type ContextPack = {
  text: string
  facts: Record<string, string | number | boolean>
}

function bonsaiDemoDir(root: string) {
  return (
    process.env.BONSAI_DEMO_DIR?.trim() ||
    join(root, "bonsai-2")
  )
}

export function buildContextPack(root: string): ContextPack {
  const demo = bonsaiDemoDir(root)
  const runtime = inspectRuntime(demo)
  const state = readState(root)
  let visionHead = ""
  try {
    visionHead = readVision(root).split("\n").slice(0, 12).join("\n")
  } catch {
    visionHead = "(vision unread)"
  }
  const kernel = kernelReady(root)
  const facts: Record<string, string | number | boolean> = {
    gate_enabled: loopGateEnabled(),
    max_agent_turns: maxAgentTurns(),
    max_wall_sec: maxWallClockSec(),
    kernel_ready: kernel,
    kernel_model: LOCAL_CLASSIFIER_MODEL,
    bonsai_demo: demo,
    runtime_demo: runtime.demo,
    runtime_cuda: runtime.cuda,
    runtime_ptq: runtime.ptq,
    last_gate: state.lastGate,
    last_gate_ok: state.lastGateOk === null ? "n/a" : state.lastGateOk,
    leftovers: state.leftovers.length,
  }
  const envPath = join(root, ".env")
  const envHint = existsSync(envPath)
    ? `.env present (${readFileSync(envPath, "utf8").split("\n").filter((line) => line && !line.startsWith("#")).length} keys)`
    : ".env missing"
  const text = [
    "AGInt deterministic context (assembled in code — do not invent these facts):",
    formatRuntimeReport(demo, runtime),
    envHint,
    `decision kernel marker: ${kernel ? "ready" : "not ready"} (${LOCAL_CLASSIFIER_MODEL})`,
    `Loop caps: turns<=${maxAgentTurns()} wall_sec<=${maxWallClockSec()} gate=${loopGateEnabled() ? "on" : "off"}`,
    `STATE last gate: ${state.lastGate} leftovers=${state.leftovers.length}`,
    "VISION (head):",
    visionHead,
    formatCoreBlocks(readCoreBlocks(root)),
  ]
    .filter((line) => line.trim())
    .join("\n")
  return { text, facts }
}

export function selftestLoopContext(): string[] {
  const failures: string[] = []
  const pack = buildContextPack(process.cwd())
  if (!pack.text.includes("deterministic context")) failures.push("pack header")
  if (typeof pack.facts.max_agent_turns !== "number") failures.push("facts turns")
  return failures
}
