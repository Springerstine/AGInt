/**
 * `npm run eval` — routing accuracy runs offline; chat/tool trajectory + judge
 * need a live hub (Bonsai). Writes a report under logs/eval/.
 */

import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { loadDotEnv } from "./load-env.ts"
import { chatGoldens, toolGoldens } from "./eval/datasets.ts"
import { gradeGoalSuccess, type JudgeModel } from "./eval/judge.ts"
import { formatRoutingReport, writeEvalReport } from "./eval/report.ts"
import { scoreRouting, scoreTrajectory, trajectoryFromResponse } from "./eval/runner.ts"

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, "..")
loadDotEnv(root)

const hubBase = process.env.AGINT_EVAL_HUB ?? `http://127.0.0.1:${process.env.HANDOFF_PORT ?? 8080}`

async function completeViaHub(messages: { role: string; content: string }[]): Promise<{
  content: string
  data: Record<string, unknown>
}> {
  const res = await fetch(`${hubBase}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messages }),
  })
  const data = (await res.json()) as Record<string, unknown>
  const content =
    (data.choices as { message?: { content?: string } }[] | undefined)?.[0]?.message?.content ?? ""
  return { content, data }
}

const judge: JudgeModel = async (messages) => (await completeViaHub(messages)).content

async function main() {
  const onlyRouting = process.argv.includes("--routing")
  const routing = scoreRouting()
  const routingText = formatRoutingReport(routing)
  console.log(routingText.trim())

  let liveText = ""
  if (!onlyRouting) {
    const cases = [...toolGoldens(), ...chatGoldens()]
    const lines = ["", "# AGInt trajectory + judge eval", ""]
    let reachable = true
    try {
      await fetch(`${hubBase}/handoff/status`)
    } catch {
      reachable = false
    }
    if (!reachable) {
      lines.push(`hub not reachable at ${hubBase}; skipped live cases.`)
      console.log(`\nHub not reachable at ${hubBase}; ran routing only.`)
    } else {
      for (const testCase of cases) {
        try {
          const { content, data } = await completeViaHub([
            { role: "user", content: testCase.prompt },
          ])
          const traj = scoreTrajectory(
            testCase.id,
            content,
            trajectoryFromResponse(data),
            testCase.expectTools ?? [],
            testCase.expectSequence ?? [],
          )
          const verdict = testCase.rubric
            ? await gradeGoalSuccess(
                { prompt: testCase.prompt, reply: content, rubric: testCase.rubric },
                judge,
              )
            : { pass: traj.toolsOk, score: traj.toolsOk ? 1 : 0, reason: "no rubric" }
          const ok = traj.toolsOk && traj.sequenceOk && verdict.pass
          lines.push(
            `- ${ok ? "PASS" : "FAIL"} ${testCase.id} — tools:${traj.toolsOk} seq:${traj.sequenceOk} judge:${verdict.pass}(${verdict.score.toFixed(2)}) ${verdict.reason}`,
          )
          console.log(lines.at(-1))
        } catch (error) {
          lines.push(`- ERROR ${testCase.id} — ${error instanceof Error ? error.message : error}`)
        }
      }
    }
    liveText = lines.join("\n") + "\n"
  }

  const path = writeEvalReport(root, "eval", routingText + liveText)
  console.log(`\nReport: ${path}`)
  if (routing.accuracy < 1) process.exitCode = 1
}

await main()
