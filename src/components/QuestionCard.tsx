/** Interactive ask_user card — single/multi select plus optional Other free-text. */

import { useMemo, useState } from "react"
import type { Answers, Questionnaire } from "../questions/types.ts"

type Props = {
  questionnaire: Questionnaire
  answers?: Answers
  disabled?: boolean
  busy?: boolean
  onSubmit: (answers: Answers) => void
}

function emptyDraft(questionnaire: Questionnaire): Answers {
  const draft: Answers = {}
  for (const q of questionnaire.questions) {
    draft[q.id] = { optionIds: [], other: "" }
  }
  return draft
}

function isComplete(questionnaire: Questionnaire, answers: Answers): boolean {
  return questionnaire.questions.every((q) => {
    const a = answers[q.id]
    const ids = a?.optionIds?.filter(Boolean) ?? []
    const other = a?.other?.trim() ?? ""
    return ids.length > 0 || other.length > 0
  })
}

function summaryLine(questionnaire: Questionnaire, answers: Answers): string {
  return questionnaire.questions
    .map((q) => {
      const a = answers[q.id]
      const labels = (a?.optionIds ?? [])
        .map((id) => q.options.find((o) => o.id === id)?.label ?? id)
        .filter(Boolean)
      const other = a?.other?.trim()
      const parts = [...labels, other ? `Other: ${other}` : ""].filter(Boolean)
      return `${q.prompt}: ${parts.join(", ") || "—"}`
    })
    .join(" · ")
}

export function QuestionCard({ questionnaire, answers, disabled, busy, onSubmit }: Props) {
  const answered = Boolean(answers && Object.keys(answers).length)
  const [draft, setDraft] = useState<Answers>(() => answers ?? emptyDraft(questionnaire))

  const canSubmit = useMemo(
    () => !answered && !disabled && !busy && isComplete(questionnaire, draft),
    [answered, disabled, busy, questionnaire, draft],
  )

  function toggleOption(questionId: string, optionId: string, multi: boolean) {
    if (answered || disabled || busy) return
    setDraft((current) => {
      const prev = current[questionId] ?? { optionIds: [], other: "" }
      const ids = new Set(prev.optionIds ?? [])
      if (multi) {
        if (ids.has(optionId)) ids.delete(optionId)
        else ids.add(optionId)
      } else {
        ids.clear()
        ids.add(optionId)
      }
      return {
        ...current,
        [questionId]: { ...prev, optionIds: [...ids] },
      }
    })
  }

  function setOther(questionId: string, other: string) {
    if (answered || disabled || busy) return
    setDraft((current) => ({
      ...current,
      [questionId]: { ...(current[questionId] ?? { optionIds: [] }), other },
    }))
  }

  if (answered && answers) {
    return (
      <div className="rounded-md rounded-bl-sm border border-line/80 bg-panel/80 px-3.5 py-2.5">
        {questionnaire.title ? (
          <p className="mb-1 font-mono text-[11px] text-paper">{questionnaire.title}</p>
        ) : null}
        <p className="text-sm leading-6 text-muted">{summaryLine(questionnaire, answers)}</p>
        <p className="mt-1 font-mono text-[10px] text-moss">Answered</p>
      </div>
    )
  }

  return (
    <div className="rounded-md rounded-bl-sm border border-moss/40 bg-panel/90 px-3.5 py-3">
      {questionnaire.title ? (
        <p className="mb-2 font-display text-base tracking-wide text-paper uppercase">
          {questionnaire.title}
        </p>
      ) : (
        <p className="mb-2 font-mono text-[10px] tracking-wide text-muted uppercase">
          Question
        </p>
      )}
      <div className="flex flex-col gap-4">
        {questionnaire.questions.map((question) => {
          const current = draft[question.id] ?? { optionIds: [], other: "" }
          const selected = new Set(current.optionIds ?? [])
          return (
            <fieldset key={question.id} className="min-w-0 border-0 p-0">
              <legend className="mb-2 text-sm text-paper">{question.prompt}</legend>
              <div className="flex flex-col gap-1.5">
                {question.options.map((option) => {
                  const checked = selected.has(option.id)
                  return (
                    <label
                      key={option.id}
                      className={`flex cursor-pointer items-start gap-2 rounded-md border px-2.5 py-1.5 text-sm ${
                        checked
                          ? "border-moss/50 bg-moss/10 text-paper"
                          : "border-line/70 text-muted hover:border-line hover:text-paper"
                      }`}
                    >
                      <input
                        type={question.allowMultiple ? "checkbox" : "radio"}
                        name={`q-${question.id}`}
                        className="mt-0.5"
                        checked={checked}
                        disabled={disabled || busy}
                        onChange={() =>
                          toggleOption(question.id, option.id, Boolean(question.allowMultiple))
                        }
                      />
                      <span>{option.label}</span>
                    </label>
                  )
                })}
                <label className="mt-1 flex flex-col gap-1">
                  <span className="font-mono text-[10px] text-muted uppercase">Other</span>
                  <input
                    type="text"
                    value={current.other ?? ""}
                    disabled={disabled || busy}
                    placeholder="Type your own answer…"
                    className="rounded-md border border-line/70 bg-ink-2 px-2.5 py-1.5 text-sm text-paper outline-none focus:border-moss/50"
                    onChange={(event) => setOther(question.id, event.target.value)}
                  />
                </label>
              </div>
            </fieldset>
          )
        })}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          disabled={!canSubmit}
          className="rounded-md border border-moss/50 bg-moss/15 px-3 py-1.5 text-sm text-paper disabled:cursor-not-allowed disabled:opacity-40"
          onClick={() => onSubmit(draft)}
        >
          {busy ? "Continuing…" : "Submit"}
        </button>
      </div>
    </div>
  )
}
