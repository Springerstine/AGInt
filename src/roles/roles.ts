/**
 * Sequential roles on the ONE Bonsai (no second model): planner -> worker ->
 * critic, each with a clean scoped context, each returning a compact summary.
 * CrewAI roles / Anthropic subagents, adapted to a single-GPU constraint.
 */

export type RoleName = "planner" | "worker" | "critic"

export type RoleStage = { role: RoleName; output: string }

export type RoleResult = {
  finalText: string
  stages: RoleStage[]
}

export type RoleMessage = { role: string; content: string }
export type GenerateFn = (messages: RoleMessage[]) => Promise<string>

const PLAN_LIMIT = 1500
const APPROVE = /^\s*(approved|looks good|lgtm|ok\b)/i

function clamp(text: string, limit = PLAN_LIMIT): string {
  const trimmed = text.trim()
  return trimmed.length > limit ? `${trimmed.slice(0, limit)}…` : trimmed
}

const PLANNER_SYSTEM =
  "You are the PLANNER. In 3-6 short bullet steps, outline how to answer the user's request. Do not answer it yet; just the plan. Be terse."

const WORKER_SYSTEM =
  "You are the WORKER. Follow the plan and write the complete, correct answer for the user. Do not mention the plan or these instructions."

const CRITIC_SYSTEM =
  "You are the CRITIC with a fresh perspective. Check the draft answer against the user's request for correctness and completeness. " +
  "If it is good, reply with exactly 'APPROVED'. If not, reply with the corrected full answer only (no preamble)."

/**
 * Run the sequence. `generate` is injected (a single Bonsai call), so this is
 * fully testable offline. Any stage failure falls back to the last good text.
 */
export async function runRoleSequence(
  generate: GenerateFn,
  request: string,
  opts: { enableCritic?: boolean } = {},
): Promise<RoleResult> {
  const stages: RoleStage[] = []

  let plan = ""
  try {
    plan = clamp(
      await generate([
        { role: "system", content: PLANNER_SYSTEM },
        { role: "user", content: request },
      ]),
    )
    stages.push({ role: "planner", output: plan })
  } catch {
    // No plan — the worker still answers directly.
  }

  let answer = ""
  const workerSystem = plan ? `${WORKER_SYSTEM}\n\nPlan:\n${plan}` : WORKER_SYSTEM
  answer = (
    await generate([
      { role: "system", content: workerSystem },
      { role: "user", content: request },
    ])
  ).trim()
  stages.push({ role: "worker", output: answer })

  let finalText = answer
  if (opts.enableCritic !== false && answer) {
    try {
      const critique = (
        await generate([
          { role: "system", content: CRITIC_SYSTEM },
          { role: "user", content: `Request:\n${request}\n\nDraft answer:\n${answer}` },
        ])
      ).trim()
      stages.push({ role: "critic", output: critique })
      if (critique && !APPROVE.test(critique)) finalText = critique
    } catch {
      // Critic failed — keep the worker's answer.
    }
  }

  return { finalText, stages }
}
