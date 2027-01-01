/** Normalize raw decision kernel predict payloads into typed KernelAnswers for any pack. */

import { choice, noul, score, type KernelAnswers, type KernelQuestion } from "../handoff.ts"

function optionList(question: KernelQuestion): string[] {
  if (question.type === "choice") return Object.keys(question.criteria)
  if (question.type === "noul") return ["yes", "no"]
  return question.criteria.map((_label, index) => String(index))
}

/** Parse decision kernel/System-1 raw answers against an arbitrary question pack. */
export function answersFromPack(
  raw: unknown,
  questions: Record<string, KernelQuestion>,
): KernelAnswers {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
  const out: KernelAnswers = {}
  for (const [key, question] of Object.entries(questions)) {
    const hit = src[key]
    const row = hit && typeof hit === "object" ? (hit as Record<string, unknown>) : {}
    if (question.type === "noul") {
      const value = Number(row.noul ?? row.probability ?? 0)
      out[key] = noul(Number.isFinite(value) ? value : 0)
      continue
    }
    if (question.type === "score") {
      const value = Number(row.score ?? 0)
      out[key] = score(question.criteria, Number.isFinite(value) ? value : 0)
      continue
    }
    const probs = row.probabilities
    const weights: Record<string, number> = {}
    for (const opt of optionList(question)) weights[opt] = 0
    if (probs && typeof probs === "object") {
      for (const [opt, p] of Object.entries(probs as Record<string, unknown>)) {
        const n = Number(p)
        if (opt in weights && Number.isFinite(n)) weights[opt] = n
      }
    }
    if (!Object.values(weights).some((n) => n > 0) && typeof row.choice === "string") {
      const picked = row.choice
      if (picked in weights) weights[picked] = 1
    }
    out[key] = choice(key, weights)
  }
  return out
}

export function scoreOf(answers: KernelAnswers, key: string): number {
  const answer = answers[key]
  return answer?.type === "score" ? answer.score : 0
}

export function noulOf(answers: KernelAnswers, key: string): number {
  const answer = answers[key]
  return answer?.type === "noul" ? answer.noul : 0
}

export function choiceOf(answers: KernelAnswers, key: string): string {
  const answer = answers[key]
  return answer?.type === "choice" ? answer.choice : ""
}
