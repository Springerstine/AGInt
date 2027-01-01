# Agent questionnaire (`ask_user`)

Human-in-the-loop clarification for tool-enabled turns. When Bonsai needs a choice instead of guessing, it calls `ask_user`; AGInt pauses the run, the chat UI shows a VS Code-style question card, and the user's answers resume generation as the tool result.

## When it is available

- Only on **tool-enabled** turns (`decision.allowTools`). Plain chat keeps live token streaming and does not advertise `ask_user`.
- Advertised alongside file + memory tools in the hub tool loop.
- Plan message instructs the model to call `ask_user` (1–4 questions) when the request is ambiguous.

## Schema

Each call is a `Questionnaire`:

- optional `title`
- `questions[]` (clamped to **1–4**)
  - `prompt`, `options[]` (**2–8**, ids auto-generated if missing)
  - optional `allowMultiple`
- Answers always allow an implicit **Other** free-text field (not listed as an option)

Implementation: `src/questions/` (`parseQuestionnaire`, `validateAnswers`, `formatAnswers`).

## Flow

1. Model emits `ask_user` tool call.
2. Hub `runToolLoop` does **not** dispatch it — it pushes the assistant tool_call message and returns `pending`.
3. Run is paused (`pauseRun`) with `pending: { questionnaire, callId }` on the `RunRecord`.
4. Response includes top-level `questionnaire`, `run.id`, and `x-agint-pending: ask_user` (JSON even when the client asked for SSE).
5. Chat UI renders `QuestionCard` and persists `questionnaire` / `runId` on the session message.
6. `POST /handoff/runs/:id/answer` with `{ answers }` validates, appends a `tool` message (`formatAnswers`), continues the tool loop, and returns the follow-up (or another questionnaire).

## Endpoints

| Method | Path | Role |
| --- | --- | --- |
| (via) | `POST /v1/chat/completions` | May return `questionnaire` + paused `run` |
| `POST` | `/handoff/runs/:id/answer` | Submit answers; auto-continues |

Answers shape: `Record<questionId, { optionIds?: string[]; other?: string }>`.

## UI

`src/components/QuestionCard.tsx` — radios (single) or checkboxes (multi) plus Other; disabled/summarized once answered. Survives reload via `chat-sessions` localStorage.
