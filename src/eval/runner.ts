/** Score routing goldens deterministically, and run trajectory cases against a live hub. */

import {
  decideRoute,
  mockClassify,
  runsClassify,
  runsGenerate,
  type KernelAnswers,
  type RouteDecision,
} from "../handoff.ts"
import { routingGoldens, type RoutingCase } from "./datasets.ts"
import {
  trajectoryToolSequence,
  trajectoryToolUsed,
  type ToolCallRecord,
} from "./matchers.ts"

export type RoutingResult = {
  id: string
  ok: boolean
  got: { task: string; handler: string; generate: boolean; classify: boolean; tools: boolean }
  mismatches: string[]
}

export type RoutingReport = {
  total: number
  passed: number
  accuracy: number
  results: RoutingResult[]
}

/** Classify + route one case. A caller may inject live decision kernel answers; default is the mock. */
export function routeCase(
  testCase: RoutingCase,
  answers?: KernelAnswers,
): RouteDecision {
  const resolved =
    answers ?? mockClassify({ text: testCase.prompt, hasImage: testCase.hasImage })
  return decideRoute(resolved, { classifierMode: "mock", model: "mock-classifier" }, { text: testCase.prompt })
}

export function scoreRouting(
  cases: RoutingCase[] = routingGoldens(),
  classify?: (c: RoutingCase) => KernelAnswers,
): RoutingReport {
  const results: RoutingResult[] = cases.map((testCase) => {
    const decision = routeCase(testCase, classify?.(testCase))
    const got = {
      task: decision.task,
      handler: decision.handler,
      generate: runsGenerate(decision),
      classify: runsClassify(decision),
      tools: decision.allowTools,
    }
    const mismatches: string[] = []
    const { expect } = testCase
    if (expect.task !== undefined && got.task !== expect.task) {
      mismatches.push(`task ${got.task}!=${expect.task}`)
    }
    if (expect.handler !== undefined && got.handler !== expect.handler) {
      mismatches.push(`handler ${got.handler}!=${expect.handler}`)
    }
    if (expect.generate !== undefined && got.generate !== expect.generate) {
      mismatches.push(`generate ${got.generate}!=${expect.generate}`)
    }
    if (expect.classify !== undefined && got.classify !== expect.classify) {
      mismatches.push(`classify ${got.classify}!=${expect.classify}`)
    }
    if (expect.tools !== undefined && got.tools !== expect.tools) {
      mismatches.push(`tools ${got.tools}!=${expect.tools}`)
    }
    return { id: testCase.id, ok: mismatches.length === 0, got, mismatches }
  })
  const passed = results.filter((r) => r.ok).length
  return {
    total: results.length,
    passed,
    accuracy: results.length ? passed / results.length : 1,
    results,
  }
}

export type TrajectoryOutcome = {
  id: string
  reply: string
  trajectory: ToolCallRecord[]
  toolsOk: boolean
  sequenceOk: boolean
}

/** Extract the tool calls AGInt reports for a completion (from the run trace when present). */
export function trajectoryFromResponse(data: Record<string, unknown>): ToolCallRecord[] {
  const run = data.run as { toolCalls?: ToolCallRecord[] } | undefined
  if (run?.toolCalls) return run.toolCalls
  const harness = data.harness as { toolCalls?: ToolCallRecord[] } | undefined
  if (harness?.toolCalls) return harness.toolCalls
  return []
}

export function scoreTrajectory(
  id: string,
  reply: string,
  trajectory: ToolCallRecord[],
  expectTools: string[] = [],
  expectSequence: string[] = [],
): TrajectoryOutcome {
  return {
    id,
    reply,
    trajectory,
    toolsOk: expectTools.every((name) => trajectoryToolUsed(trajectory, name)),
    sequenceOk: expectSequence.length ? trajectoryToolSequence(trajectory, expectSequence) : true,
  }
}
