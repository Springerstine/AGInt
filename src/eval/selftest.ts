import { parseJudgeVerdict, gradeGoalSuccess, buildJudgeMessages } from "./judge.ts"
import { scoreRouting, scoreTrajectory } from "./runner.ts"
import { routingGoldens, chatGoldens, toolGoldens } from "./datasets.ts"
import { formatRoutingReport } from "./report.ts"
import { selftestMatchers } from "./matchers.ts"

/** Routing accuracy is a hard gate: the goldens encode behaviors we already ship. */
export function selftestEval(): string[] {
  const failures = [...selftestMatchers()]

  const goldens = routingGoldens()
  if (goldens.length < 10) failures.push(`routing goldens too small (${goldens.length})`)
  const report = scoreRouting(goldens)
  if (report.accuracy < 1) {
    const misses = report.results.filter((r) => !r.ok).map((r) => `${r.id}:${r.mismatches.join("|")}`)
    failures.push(`routing accuracy ${(report.accuracy * 100).toFixed(1)}% — ${misses.join(" ; ")}`)
  }
  if (!formatRoutingReport(report).includes("accuracy")) failures.push("routing report format")

  // Trajectory scoring on a synthetic run.
  const traj = scoreTrajectory(
    "t",
    "Your workbook is ready.",
    [{ name: "create_spreadsheet", args: { filename: "x.xlsx" } }],
    ["create_spreadsheet"],
  )
  if (!traj.toolsOk || !traj.sequenceOk) failures.push("trajectory scoring")

  // Judge parser across shapes.
  const good = parseJudgeVerdict('{"pass": true, "score": 0.9, "reason": "ok"}')
  if (!good.pass || good.score !== 0.9) failures.push("judge parse json")
  const fenced = parseJudgeVerdict('```json\n{"pass": false, "score": 0.2, "reason": "no"}\n```')
  if (fenced.pass || fenced.score !== 0.2) failures.push("judge parse fenced")
  const messy = parseJudgeVerdict("The reply failed the rubric.")
  if (messy.pass) failures.push("judge parse fallback fail")
  if (buildJudgeMessages({ prompt: "p", reply: "r", rubric: "x" })[0]?.role !== "system") {
    failures.push("judge messages")
  }

  // JSONL seed datasets should parse (chat/tools sets exist for the CLI).
  if (chatGoldens().length < 1) failures.push("chat goldens seed missing")
  if (toolGoldens().length < 1) failures.push("tool goldens seed missing")

  return failures
}

/** Exercised only where a judge model is injected (CLI/tests), never in selftest. */
export async function selftestJudgeStub(): Promise<string[]> {
  const failures: string[] = []
  const verdict = await gradeGoalSuccess(
    { prompt: "p", reply: "r", rubric: "x" },
    async () => '{"pass": true, "score": 1, "reason": "stub"}',
  )
  if (!verdict.pass) failures.push("judge stub")
  return failures
}
