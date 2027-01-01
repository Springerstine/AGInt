import {
  ASK_USER_TOOL_NAME,
  formatAnswers,
  parseQuestionnaire,
  validateAnswers,
} from "./tool.ts"

export function selftestQuestions(): string[] {
  const failures: string[] = []

  if (ASK_USER_TOOL_NAME !== "ask_user") failures.push("tool name")

  const parsed = parseQuestionnaire({
    title: "Clarify",
    questions: [
      {
        prompt: "Which OS?",
        options: [{ label: "Windows" }, { label: "Linux" }, { label: "macOS" }],
      },
      {
        id: "scope",
        prompt: "What do you need?",
        allowMultiple: true,
        options: [
          { id: "install", label: "Install" },
          { id: "debug", label: "Debug" },
          { label: "Both" },
        ],
      },
      // too few options — dropped
      { prompt: "Bad", options: [{ label: "Only one" }] },
      // extras beyond 4 — ignored after clamp
      {
        prompt: "Q3",
        options: [{ label: "A" }, { label: "B" }],
      },
      {
        prompt: "Q4",
        options: [{ label: "A" }, { label: "B" }],
      },
      {
        prompt: "Q5 overflow",
        options: [{ label: "A" }, { label: "B" }],
      },
    ],
  })
  if (!parsed) {
    failures.push("parse returned null")
    return failures
  }
  if (parsed.title !== "Clarify") failures.push("title")
  if (parsed.questions.length !== 4) {
    failures.push(`clamp questions ${parsed.questions.length}`)
  }
  const first = parsed.questions[0]!
  if (first.options.length !== 3) failures.push("option count")
  if (!first.id) failures.push("generated question id")
  if (first.options.some((o) => !o.id)) failures.push("generated option ids")

  const manyOpts = parseQuestionnaire({
    questions: [
      {
        prompt: "Pick",
        options: Array.from({ length: 12 }, (_, i) => ({ label: `Opt ${i + 1}` })),
      },
    ],
  })
  if ((manyOpts?.questions[0]?.options.length ?? 0) !== 8) {
    failures.push("clamp options to 8")
  }

  if (parseQuestionnaire({ questions: [] })) failures.push("empty must be null")
  if (parseQuestionnaire({ questions: [{ prompt: "x", options: [{ label: "a" }] }] })) {
    failures.push("one-option must be null")
  }

  const answers = {
    [first.id]: { optionIds: [first.options[0]!.id] },
    scope: { optionIds: ["install", "debug"], other: "Also docs" },
    [parsed.questions[2]!.id]: { other: "Something else" },
    [parsed.questions[3]!.id]: { optionIds: [parsed.questions[3]!.options[1]!.id] },
  }
  const ok = validateAnswers(parsed, answers)
  if (!ok.ok) failures.push(`validate ok: ${ok.error}`)

  const missing = validateAnswers(parsed, { [first.id]: { optionIds: [first.options[0]!.id] } })
  if (missing.ok) failures.push("validate must require all questions")

  const badOpt = validateAnswers(parsed, {
    ...answers,
    [first.id]: { optionIds: ["nope"] },
  })
  if (badOpt.ok) failures.push("validate must reject unknown option")

  const multiOnSingle = validateAnswers(parsed, {
    ...answers,
    [first.id]: { optionIds: [first.options[0]!.id, first.options[1]!.id] },
  })
  if (multiOnSingle.ok) failures.push("validate must reject multi on single-select")

  const formatted = formatAnswers(parsed, answers)
  if (!formatted.includes("Windows")) failures.push("format option label")
  if (!formatted.includes("Other: Also docs")) failures.push("format other")
  if (!formatted.includes("Questionnaire: Clarify")) failures.push("format title")

  return failures
}
