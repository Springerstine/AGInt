/**
 * LLM-as-judge for goal-success (promptfoo/agentevals pattern), graded locally
 * by Bonsai. The model call is injected so the judge is testable and offline.
 */

export type JudgeVerdict = {
  pass: boolean
  score: number
  reason: string
}

export type JudgeModel = (messages: { role: string; content: string }[]) => Promise<string>

const JUDGE_SYSTEM =
  "You are a strict evaluator for a local AI assistant. Given a user request, the assistant's reply, and a rubric, decide whether the reply satisfies the rubric. " +
  'Respond with ONLY a compact JSON object: {"pass": true|false, "score": 0..1, "reason": "one sentence"}. Do not add prose outside the JSON.'

export function buildJudgeMessages(input: {
  prompt: string
  reply: string
  rubric: string
}): { role: string; content: string }[] {
  return [
    { role: "system", content: JUDGE_SYSTEM },
    {
      role: "user",
      content: [
        `USER REQUEST:\n${input.prompt}`,
        `\nASSISTANT REPLY:\n${input.reply}`,
        `\nRUBRIC:\n${input.rubric}`,
        "\nReturn the JSON verdict now.",
      ].join("\n"),
    },
  ]
}

/** Parse a judge reply, tolerating fenced or surrounded JSON. */
export function parseJudgeVerdict(text: string): JudgeVerdict {
  const match = text.match(/\{[\s\S]*\}/)
  if (match) {
    try {
      const obj = JSON.parse(match[0]) as Partial<JudgeVerdict>
      const score = typeof obj.score === "number" ? Math.min(1, Math.max(0, obj.score)) : obj.pass ? 1 : 0
      return {
        pass: Boolean(obj.pass ?? score >= 0.6),
        score,
        reason: typeof obj.reason === "string" ? obj.reason : "",
      }
    } catch {
      /* fall through */
    }
  }
  // Last resort: look for an explicit pass/fail word.
  const pass = /\bpass(ed)?\b|\btrue\b|\bcorrect\b/i.test(text) && !/\bfail(ed)?\b|\bfalse\b/i.test(text)
  return { pass, score: pass ? 1 : 0, reason: "unparsed judge reply" }
}

export async function gradeGoalSuccess(
  input: { prompt: string; reply: string; rubric: string },
  callModel: JudgeModel,
): Promise<JudgeVerdict> {
  try {
    const text = await callModel(buildJudgeMessages(input))
    return parseJudgeVerdict(text)
  } catch (error) {
    return {
      pass: false,
      score: 0,
      reason: `judge error: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
}
