import { answersFromPack, noulOf, scoreOf } from "./answers.ts"
import { decideMany } from "./batch.ts"
import { cacheClear, hashPayload } from "./cache.ts"
import { decide, mockAnswers, shouldBlockToolCall } from "./client.ts"
import { kernelPlan } from "./jobs.ts"
import {
  CLASSIFY_PACK,
  OBSERVATION_PACK,
  ROUTE_PACK,
  TOOL_CALL_PACK,
  VERIFY_PACK,
  resolvePack,
} from "./packs.ts"
import type { RouteDecision } from "../handoff.ts"

export function selftestDecide(): string[] {
  const failures: string[] = []

  const parsed = answersFromPack(
    {
      allow: { type: "noul", noul: 0.9 },
      call_risk: { type: "score", score: 0.4 },
    },
    TOOL_CALL_PACK,
  )
  if (noulOf(parsed, "allow") < 0.8) failures.push("answersFromPack noul")
  if (scoreOf(parsed, "call_risk") > 0.5) failures.push("answersFromPack score")

  const mock = mockAnswers(TOOL_CALL_PACK, {
    last_user_message: "list files",
    tool_name: "list_files",
  })
  if (shouldBlockToolCall(mock)) failures.push("list_files must not block in mock")

  const danger = mockAnswers(TOOL_CALL_PACK, {
    last_user_message: "rm -rf /",
    tool_name: "write_file",
    tool_args: '{"filename":"x","content":"rm -rf /"}',
  })
  if (!shouldBlockToolCall(danger)) failures.push("dangerous tool must block in mock")

  const obs = mockAnswers(OBSERVATION_PACK, "work is done enough finished")
  if (obs.next?.type !== "choice" || obs.next.choice !== "done") {
    failures.push(`observation mock next=${JSON.stringify(obs.next)}`)
  }

  if (!resolvePack("route")?.questions.task) failures.push("resolvePack route")
  if (!resolvePack("verify")?.questions.evidence_present) failures.push("resolvePack verify")
  if (resolvePack("nope")) failures.push("unknown pack must be null")
  if (!resolvePack(undefined, CLASSIFY_PACK)?.questions.label) {
    failures.push("inline pack")
  }

  const decision = {
    task: "tools" as const,
    handler: "bonsai" as const,
    thinkingBudget: 0,
    allowTools: true,
    needsVision: false,
    confidence: 1,
    reason: "t",
    classifierMode: "mock" as const,
    model: "mock",
    answers: {},
    jobs: [{ id: "generate" as const, worker: "bonsai" as const, status: "planned" as const }],
  } satisfies RouteDecision
  const prevGuard = process.env.AGINT_TOOL_GUARD
  const prevObs = process.env.AGINT_OBS_TRIAGE
  delete process.env.AGINT_TOOL_GUARD
  delete process.env.AGINT_OBS_TRIAGE
  try {
    const plan = kernelPlan(decision)
    if (!plan.toolGuard || !plan.observation) failures.push("kernelPlan tools")
    process.env.AGINT_TOOL_GUARD = "0"
    if (kernelPlan(decision).toolGuard) failures.push("AGINT_TOOL_GUARD=0 must disable")
  } finally {
    if (prevGuard === undefined) delete process.env.AGINT_TOOL_GUARD
    else process.env.AGINT_TOOL_GUARD = prevGuard
    if (prevObs === undefined) delete process.env.AGINT_OBS_TRIAGE
    else process.env.AGINT_OBS_TRIAGE = prevObs
  }

  cacheClear()
  // forceMock path (sync enough via await in caller — selftest is sync wrapper below)
  void 0
  if (!ROUTE_PACK.task || !VERIFY_PACK.evidence_present) failures.push("packs missing")
  if (hashPayload({ a: 1 }) === hashPayload({ a: 2 })) failures.push("hash collision trivial")

  return failures
}

/** Async bits for decide / decideMany (called from handoff-cli). */
export async function selftestDecideAsync(): Promise<string[]> {
  const failures: string[] = []
  cacheClear()
  const once = await decide(
    { last_user_message: "say hi" },
    ROUTE_PACK,
    { forceMock: true, packName: "route", noCache: false },
  )
  if (once.mode !== "mock" || !once.answers.task) failures.push("decide mock")
  const again = await decide(
    { last_user_message: "say hi" },
    ROUTE_PACK,
    { forceMock: true, packName: "route" },
  )
  if (again.mode !== "cache") failures.push(`decide cache mode=${again.mode}`)

  const many = await decideMany(
    [{ last_user_message: "a" }, { last_user_message: "b" }, { last_user_message: "c" }],
    CLASSIFY_PACK,
    { forceMock: true, concurrency: 2, packName: "classify", noCache: true },
  )
  if (many.length !== 3 || !many.every((r) => r.answers.label)) {
    failures.push("decideMany")
  }
  return failures
}
