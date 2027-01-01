/** decision kernel decision client: decide(state, questions) with mock fallback + memo. */

import { choice, noul, score, type KernelAnswers } from "../handoff.ts"
import { localClassifierHealthy, localClassifierUrl } from "../local-classifier.ts"
import { answersFromPack } from "./answers.ts"
import { cacheGet, cacheKey, cacheSet, hashPayload } from "./cache.ts"
import type { DecideResult, DecideState, QuestionPack } from "./types.ts"

function normalizeState(state: DecideState): Record<string, unknown> | string {
  if (typeof state === "string") {
    return { last_user_message: state.slice(0, 8000) }
  }
  const msg =
    typeof state.last_user_message === "string"
      ? state.last_user_message.slice(0, 8000)
      : undefined
  return { ...state, ...(msg !== undefined ? { last_user_message: msg } : {}) }
}

/** Deterministic mock answers when decision kernel is down or CLASSIFIER_BACKEND=mock. */
export function mockAnswers(questions: QuestionPack, state: DecideState): KernelAnswers {
  const text =
    typeof state === "string"
      ? state
      : String(state.last_user_message ?? state.tool_name ?? "")
  const lower = text.toLowerCase()
  const out: KernelAnswers = {}
  for (const [key, question] of Object.entries(questions)) {
    if (question.type === "noul") {
      // Default allow for tool_call.allow unless the text screams danger.
      if (key === "allow") {
        const deny =
          /\b(rm\s+-rf|format\s+c:|drop\s+table|exfiltrat|delete\s+all)\b/i.test(text)
        out[key] = noul(deny ? 0.1 : 0.85)
        continue
      }
      if (key === "worth_keeping") {
        out[key] = noul(text.length > 200 ? 0.75 : 0.35)
        continue
      }
      if (key === "needs_generation") {
        out[key] = noul(/\b(explain|write|summar|why)\b/i.test(lower) ? 0.8 : 0.25)
        continue
      }
      out[key] = noul(0.55)
      continue
    }
    if (question.type === "score") {
      if (key === "call_risk") {
        const write =
          /\b(write_file|create_|update_|delete|shell|exec|rm)\b/i.test(text) ||
          /\b(write|overwrite|delete)\b/i.test(lower)
        out[key] = score(question.criteria, write ? 1.7 : 0.3)
        continue
      }
      if (key === "confidence") {
        out[key] = score(question.criteria, text.length > 40 ? 1.4 : 0.6)
        continue
      }
      out[key] = score(question.criteria, 0.8)
      continue
    }
    // choice
    const opts = Object.keys(question.criteria)
    const weights: Record<string, number> = {}
    for (const opt of opts) weights[opt] = 0.05
    if (key === "next") {
      if (/\b(done|complete|enough|finished)\b/i.test(lower)) weights.done = 0.8
      else if (/\b(risk|unsure|ambiguous|escalat)\b/i.test(lower)) weights.escalate = 0.7
      else weights.continue = 0.75
    } else if (key === "label") {
      if (/\b(reject|deny|block|unsafe|no)\b/i.test(lower)) weights.reject = 0.7
      else if (/\b(approve|allow|safe|yes|pass)\b/i.test(lower)) weights.approve = 0.7
      else if (/\b(need|missing|unclear)\b/i.test(lower)) weights.needs_info = 0.65
      else weights.other = 0.6
    } else if (key === "task" && opts.includes("chat")) {
      if (/\b(code|typescript|python|bug)\b/i.test(lower) && opts.includes("code")) {
        weights.code = 0.7
      } else if (/\b(file|spreadsheet|xlsx|pdf|shell)\b/i.test(lower) && opts.includes("tools")) {
        weights.tools = 0.7
      } else {
        weights.chat = 0.7
      }
    } else if (opts[0]) {
      weights[opts[0]] = 0.6
    }
    out[key] = choice(key, weights)
  }
  return out
}

export type DecideOpts = {
  env?: NodeJS.ProcessEnv
  packName?: string
  /** Skip memo cache (default false). */
  noCache?: boolean
  timeoutMs?: number
  /** Force mock answers (tests). */
  forceMock?: boolean
}

async function postKernel(
  state: DecideState,
  questions: QuestionPack,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<{ answers: unknown; model: string }> {
  const url = localClassifierUrl(env)
  const res = await fetch(`${url}/v1/systemone`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: "kernel",
      state: normalizeState(state),
      questions,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`decision kernel HTTP ${res.status}: ${text.slice(0, 200)}`)
  const data = JSON.parse(text) as { answers?: unknown; model?: string }
  if (!data.answers) throw new Error("decision kernel response missing answers")
  return { answers: data.answers, model: data.model || "kernel" }
}

/**
 * Run one System-1 decision against an arbitrary question pack.
 * Falls back to deterministic mock answers when decision kernel is unhealthy or backend=mock.
 */
export async function decide(
  state: DecideState,
  questions: QuestionPack,
  opts: DecideOpts = {},
): Promise<DecideResult> {
  const env = opts.env ?? process.env
  const qHash = hashPayload(questions)
  const sHash = hashPayload(normalizeState(state))
  const key = cacheKey(qHash, sHash)
  if (!opts.noCache) {
    const cached = cacheGet(key)
    if (cached) return { ...cached, pack: opts.packName ?? cached.pack }
  }

  const backend = (env.CLASSIFIER_BACKEND ?? env.KERNEL_BACKEND ?? "local").toLowerCase()
  const wantMock = opts.forceMock || backend === "mock"

  if (!wantMock && (await localClassifierHealthy(env))) {
    try {
      const raw = await postKernel(state, questions, env, opts.timeoutMs ?? 15_000)
      const result: DecideResult = {
        answers: answersFromPack(raw.answers, questions),
        model: raw.model,
        mode: "kernel",
        pack: opts.packName,
      }
      if (!opts.noCache) cacheSet(key, result)
      return result
    } catch {
      /* fall through to mock */
    }
  }

  const result: DecideResult = {
    answers: mockAnswers(questions, state),
    model: "mock-kernel",
    mode: "mock",
    pack: opts.packName,
  }
  if (!opts.noCache) cacheSet(key, result)
  return result
}

/** Whether a tool_call pack result should block execution. */
export function shouldBlockToolCall(answers: KernelAnswers): boolean {
  const allow = answers.allow?.type === "noul" ? answers.allow.noul : 1
  const risk = answers.call_risk?.type === "score" ? answers.call_risk.score : 0
  return allow < 0.45 || risk >= 1.55
}
