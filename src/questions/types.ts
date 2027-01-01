/** Structured questionnaire the agent can ask the user mid-turn. */

export type QuestionOption = {
  id: string
  label: string
}

export type Question = {
  id: string
  prompt: string
  options: QuestionOption[]
  /** When true, the user may pick more than one option. */
  allowMultiple?: boolean
}

export type Questionnaire = {
  title?: string
  questions: Question[]
}

/** Per-question answer: selected option ids and/or free-text "Other". */
export type QuestionAnswer = {
  optionIds?: string[]
  other?: string
}

export type Answers = Record<string, QuestionAnswer>
