/**
 * Human-in-the-loop ask_user tool. Unlike file/memory tools, this does not
 * execute server-side — AGInt pauses the run and waits for the chat UI.
 */

import type { ToolSpec } from "../files/tools.ts"
import type { Answers, Question, QuestionAnswer, Questionnaire, QuestionOption } from "./types.ts"

export const ASK_USER_TOOL_NAME = "ask_user"

export const ASK_USER_TOOL: ToolSpec = {
  type: "function",
  function: {
    name: ASK_USER_TOOL_NAME,
    description:
      "Ask the user 1–4 multiple-choice questions when the request is ambiguous. AGInt pauses generation, shows a question card in chat, and resumes with the answers. Prefer this over guessing.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "Optional card title." },
        questions: {
          type: "array",
          description: "1–4 questions. Each has a prompt and 2–8 options.",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              prompt: { type: "string" },
              allowMultiple: { type: "boolean" },
              options: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    label: { type: "string" },
                  },
                  required: ["label"],
                },
              },
            },
            required: ["prompt", "options"],
          },
        },
      },
      required: ["questions"],
    },
  },
}

const MAX_QUESTIONS = 4
const MIN_OPTIONS = 2
const MAX_OPTIONS = 8

function slugId(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
  return cleaned || fallback
}

function uniqueId(base: string, used: Set<string>): string {
  let id = base
  let n = 2
  while (used.has(id)) {
    id = `${base}-${n}`
    n++
  }
  used.add(id)
  return id
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function normalizeOptions(raw: unknown, questionIndex: number): QuestionOption[] {
  if (!Array.isArray(raw)) return []
  const used = new Set<string>()
  const out: QuestionOption[] = []
  for (let i = 0; i < raw.length && out.length < MAX_OPTIONS; i++) {
    const item = raw[i]
    let label = ""
    let idHint = ""
    if (typeof item === "string") {
      label = item.trim()
    } else if (item && typeof item === "object") {
      const entry = item as Record<string, unknown>
      label = asString(entry.label) || asString(entry.text) || asString(entry.value)
      idHint = asString(entry.id)
    }
    if (!label) continue
    const base = slugId(idHint || label, `opt-${questionIndex + 1}-${i + 1}`)
    out.push({ id: uniqueId(base, used), label })
  }
  return out
}

function normalizeQuestion(raw: unknown, index: number, usedIds: Set<string>): Question | null {
  const entry = (raw ?? {}) as Record<string, unknown>
  const prompt = asString(entry.prompt) || asString(entry.question) || asString(entry.text)
  if (!prompt) return null
  const options = normalizeOptions(entry.options, index)
  if (options.length < MIN_OPTIONS) return null
  const base = slugId(asString(entry.id) || prompt, `q${index + 1}`)
  return {
    id: uniqueId(base, usedIds),
    prompt,
    options,
    allowMultiple: Boolean(entry.allowMultiple ?? entry.allow_multiple ?? entry.multi),
  }
}

/**
 * Normalize + clamp model args into a Questionnaire. Always permits an
 * implicit "Other" free-text at answer time (not listed as an option).
 */
export function parseQuestionnaire(args: Record<string, unknown>): Questionnaire | null {
  const rawQuestions = Array.isArray(args.questions) ? args.questions : []
  const used = new Set<string>()
  const questions: Question[] = []
  for (let i = 0; i < rawQuestions.length && questions.length < MAX_QUESTIONS; i++) {
    const q = normalizeQuestion(rawQuestions[i], i, used)
    if (q) questions.push(q)
  }
  if (!questions.length) return null
  const title = asString(args.title) || undefined
  return title ? { title, questions } : { questions }
}

export type AnswerValidation = { ok: true } | { ok: false; error: string }

/** Require every question to have at least one option id and/or non-empty other. */
export function validateAnswers(
  questionnaire: Questionnaire,
  answers: Answers,
): AnswerValidation {
  if (!answers || typeof answers !== "object") {
    return { ok: false, error: "answers must be an object keyed by question id" }
  }
  for (const question of questionnaire.questions) {
    const answer = answers[question.id]
    if (!answer || typeof answer !== "object") {
      return { ok: false, error: `missing answer for ${question.id}` }
    }
    const optionIds = Array.isArray(answer.optionIds)
      ? answer.optionIds.filter((id): id is string => typeof id === "string" && id.length > 0)
      : []
    const other = typeof answer.other === "string" ? answer.other.trim() : ""
    if (!optionIds.length && !other) {
      return { ok: false, error: `answer ${question.id} needs an option or Other text` }
    }
    const allowed = new Set(question.options.map((o) => o.id))
    for (const id of optionIds) {
      if (!allowed.has(id)) {
        return { ok: false, error: `unknown option ${id} for ${question.id}` }
      }
    }
    if (!question.allowMultiple && optionIds.length > 1) {
      return { ok: false, error: `question ${question.id} allows only one option` }
    }
  }
  return { ok: true }
}

function labelFor(question: Question, optionId: string): string {
  return question.options.find((o) => o.id === optionId)?.label ?? optionId
}

/** Compact string fed back as the ask_user tool result. */
export function formatAnswers(questionnaire: Questionnaire, answers: Answers): string {
  const lines: string[] = []
  if (questionnaire.title) lines.push(`Questionnaire: ${questionnaire.title}`)
  for (const question of questionnaire.questions) {
    const answer: QuestionAnswer = answers[question.id] ?? {}
    const optionIds = Array.isArray(answer.optionIds) ? answer.optionIds : []
    const picks = optionIds.map((id) => labelFor(question, id))
    const other = typeof answer.other === "string" ? answer.other.trim() : ""
    const parts: string[] = []
    if (picks.length) parts.push(picks.join(", "))
    if (other) parts.push(`Other: ${other}`)
    lines.push(`${question.prompt} → ${parts.join("; ") || "(no answer)"}`)
  }
  return lines.join("\n")
}
