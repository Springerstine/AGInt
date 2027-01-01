/** Browser-local chat sessions (bonsai-2-style history). */

import type { GenerationTimings } from "./chat-metrics.ts"
import type { Answers, Questionnaire } from "./questions/types.ts"

export type ChatAttachment = {
  id: string
  name: string
  /** data: URL — kept local, sent as an OpenAI image_url part. */
  dataUrl: string
}

/** One generated answer. Regenerate appends a variant instead of overwriting. */
export type AssistantVariant = {
  content: string
  reasoning?: string
  logic?: string
  timings?: GenerationTimings
}

export type ChatSessionMessage = {
  id: string
  role: "user" | "assistant" | "system"
  content: string
  attachments?: ChatAttachment[]
  /** Alternative assistant answers; index 0 is the first generation. */
  variants?: AssistantVariant[]
  activeVariant?: number
  reasoning?: string
  logic?: string
  timings?: GenerationTimings
  createdAt?: number
  /** Paused ask_user card waiting for (or already holding) answers. */
  questionnaire?: Questionnaire
  answers?: Answers
  runId?: string
}

export type ChatSession = {
  id: string
  title: string
  /** True once the user renames it, so new turns stop retitling. */
  titlePinned?: boolean
  createdAt: number
  updatedAt: number
  messages: ChatSessionMessage[]
}

export type ChatSessionStore = {
  activeId: string
  sessions: ChatSession[]
}

export const CHAT_SESSIONS_KEY = "agint.chat.sessions.v1"

export function newSessionId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function titleFromMessages(messages: ChatSessionMessage[]) {
  const first = messages.find((m) => m.role === "user" && m.content.trim())
  if (!first) return "New chat"
  const line = first.content.trim().replace(/\s+/g, " ")
  return line.length > 48 ? `${line.slice(0, 45)}…` : line
}

export function emptySession(now = Date.now()): ChatSession {
  return {
    id: newSessionId(),
    title: "New chat",
    createdAt: now,
    updatedAt: now,
    messages: [],
  }
}

export function defaultStore(): ChatSessionStore {
  const session = emptySession()
  return { activeId: session.id, sessions: [session] }
}

/** Active answer for an assistant message (falls back to legacy flat fields). */
export function activeVariant(msg: ChatSessionMessage): AssistantVariant {
  const variants = msg.variants ?? []
  if (!variants.length) {
    return {
      content: msg.content,
      reasoning: msg.reasoning,
      logic: msg.logic,
      timings: msg.timings,
    }
  }
  const index = Math.min(Math.max(msg.activeVariant ?? 0, 0), variants.length - 1)
  return variants[index]!
}

export function withVariant(
  msg: ChatSessionMessage,
  variant: AssistantVariant,
): ChatSessionMessage {
  const variants = [...(msg.variants ?? [activeVariant(msg)]), variant]
  return {
    ...msg,
    variants,
    activeVariant: variants.length - 1,
    content: variant.content,
    reasoning: variant.reasoning,
    logic: variant.logic,
    timings: variant.timings,
  }
}

/**
 * Drop everything after `id`. Retrying a mid-thread reply invalidates the turns
 * below it — they answered a version of the conversation that no longer exists.
 */
export function truncateAfter(
  messages: ChatSessionMessage[],
  id: string,
): ChatSessionMessage[] {
  const index = messages.findIndex((msg) => msg.id === id)
  if (index < 0) return messages
  return messages.slice(0, index + 1)
}

export function switchVariant(msg: ChatSessionMessage, index: number): ChatSessionMessage {
  const variants = msg.variants ?? []
  if (index < 0 || index >= variants.length) return msg
  const picked = variants[index]!
  return {
    ...msg,
    activeVariant: index,
    content: picked.content,
    reasoning: picked.reasoning,
    logic: picked.logic,
    timings: picked.timings,
  }
}

function asAttachment(row: unknown): ChatAttachment | null {
  if (!row || typeof row !== "object") return null
  const att = row as Record<string, unknown>
  if (typeof att.dataUrl !== "string" || !att.dataUrl.startsWith("data:")) return null
  return {
    id: typeof att.id === "string" ? att.id : newSessionId(),
    name: typeof att.name === "string" ? att.name : "image",
    dataUrl: att.dataUrl,
  }
}

function asVariant(row: unknown): AssistantVariant | null {
  if (!row || typeof row !== "object") return null
  const v = row as Record<string, unknown>
  if (typeof v.content !== "string") return null
  return {
    content: v.content,
    reasoning: typeof v.reasoning === "string" ? v.reasoning : undefined,
    logic: typeof v.logic === "string" ? v.logic : undefined,
    timings: v.timings && typeof v.timings === "object" ? (v.timings as GenerationTimings) : undefined,
  }
}

function asQuestionnaire(row: unknown): Questionnaire | null {
  if (!row || typeof row !== "object") return null
  const q = row as Record<string, unknown>
  if (!Array.isArray(q.questions) || !q.questions.length) return null
  const questions = q.questions
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null
      const item = entry as Record<string, unknown>
      if (typeof item.id !== "string" || typeof item.prompt !== "string") return null
      if (!Array.isArray(item.options)) return null
      const options = item.options
        .map((opt) => {
          if (!opt || typeof opt !== "object") return null
          const o = opt as Record<string, unknown>
          if (typeof o.id !== "string" || typeof o.label !== "string") return null
          return { id: o.id, label: o.label }
        })
        .filter((o): o is { id: string; label: string } => Boolean(o))
      if (options.length < 2) return null
      return {
        id: item.id,
        prompt: item.prompt,
        options,
        allowMultiple: item.allowMultiple === true ? true : undefined,
      }
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
  if (!questions.length) return null
  return {
    title: typeof q.title === "string" ? q.title : undefined,
    questions,
  }
}

function asAnswers(row: unknown): Answers | undefined {
  if (!row || typeof row !== "object") return undefined
  const out: Answers = {}
  for (const [key, value] of Object.entries(row as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue
    const entry = value as Record<string, unknown>
    const optionIds = Array.isArray(entry.optionIds)
      ? entry.optionIds.filter((id): id is string => typeof id === "string")
      : undefined
    const other = typeof entry.other === "string" ? entry.other : undefined
    out[key] = {
      ...(optionIds?.length ? { optionIds } : {}),
      ...(other !== undefined ? { other } : {}),
    }
  }
  return Object.keys(out).length ? out : undefined
}

function asMessage(row: unknown): ChatSessionMessage | null {
  if (!row || typeof row !== "object") return null
  const msg = row as Record<string, unknown>
  if (typeof msg.id !== "string" || typeof msg.content !== "string") return null
  if (msg.role !== "user" && msg.role !== "assistant" && msg.role !== "system") return null
  const out: ChatSessionMessage = {
    id: msg.id,
    role: msg.role,
    content: msg.content,
  }
  if (typeof msg.reasoning === "string" && msg.reasoning.trim()) out.reasoning = msg.reasoning
  if (typeof msg.logic === "string" && msg.logic.trim()) out.logic = msg.logic
  if (msg.timings && typeof msg.timings === "object") {
    out.timings = msg.timings as GenerationTimings
  }
  if (typeof msg.createdAt === "number") out.createdAt = msg.createdAt
  if (typeof msg.runId === "string" && msg.runId.trim()) out.runId = msg.runId
  const questionnaire = asQuestionnaire(msg.questionnaire)
  if (questionnaire) out.questionnaire = questionnaire
  const answers = asAnswers(msg.answers)
  if (answers) out.answers = answers
  if (Array.isArray(msg.attachments)) {
    const list = msg.attachments.map(asAttachment).filter((a): a is ChatAttachment => Boolean(a))
    if (list.length) out.attachments = list
  }
  if (Array.isArray(msg.variants)) {
    const list = msg.variants.map(asVariant).filter((v): v is AssistantVariant => Boolean(v))
    if (list.length) {
      out.variants = list
      const idx = Number(msg.activeVariant)
      out.activeVariant = Number.isFinite(idx) ? Math.min(Math.max(idx, 0), list.length - 1) : 0
    }
  }
  return out
}

export function parseChatSessionStore(raw: string | null): ChatSessionStore | null {
  if (!raw) return null
  try {
    const data = JSON.parse(raw) as Partial<ChatSessionStore>
    if (!Array.isArray(data.sessions) || data.sessions.length === 0) return null
    const sessions = data.sessions
      .filter((row): row is ChatSession => Boolean(row && typeof row.id === "string"))
      .map((row) => ({
        id: row.id,
        title: typeof row.title === "string" && row.title.trim() ? row.title : "New chat",
        titlePinned: row.titlePinned === true,
        createdAt: Number(row.createdAt) || Date.now(),
        updatedAt: Number(row.updatedAt) || Date.now(),
        messages: Array.isArray(row.messages)
          ? row.messages.map(asMessage).filter((m): m is ChatSessionMessage => Boolean(m))
          : [],
      }))
    if (!sessions.length) return null
    const activeId =
      typeof data.activeId === "string" && sessions.some((s) => s.id === data.activeId)
        ? data.activeId
        : sessions[0]!.id
    return { activeId, sessions }
  } catch {
    return null
  }
}

export function loadChatSessionStore(): ChatSessionStore {
  if (typeof localStorage === "undefined") return defaultStore()
  return parseChatSessionStore(localStorage.getItem(CHAT_SESSIONS_KEY)) ?? defaultStore()
}

export function saveChatSessionStore(store: ChatSessionStore) {
  if (typeof localStorage === "undefined") return
  localStorage.setItem(CHAT_SESSIONS_KEY, JSON.stringify(store))
}

export function sortSessions(sessions: ChatSession[]) {
  return [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)
}

export function searchSessions(sessions: ChatSession[], query: string): ChatSession[] {
  const q = query.trim().toLowerCase()
  if (!q) return sessions
  return sessions.filter((session) => {
    if (session.title.toLowerCase().includes(q)) return true
    return session.messages.some((msg) => msg.content.toLowerCase().includes(q))
  })
}

/** Day buckets for the sidebar, like current assistant apps. */
export function groupSessionsByDay(
  sessions: ChatSession[],
  now = Date.now(),
): { label: string; sessions: ChatSession[] }[] {
  const day = 24 * 60 * 60 * 1000
  const buckets: { label: string; sessions: ChatSession[] }[] = [
    { label: "Today", sessions: [] },
    { label: "Yesterday", sessions: [] },
    { label: "Previous 7 days", sessions: [] },
    { label: "Older", sessions: [] },
  ]
  for (const session of sortSessions(sessions)) {
    const age = now - session.updatedAt
    if (age < day) buckets[0]!.sessions.push(session)
    else if (age < 2 * day) buckets[1]!.sessions.push(session)
    else if (age < 7 * day) buckets[2]!.sessions.push(session)
    else buckets[3]!.sessions.push(session)
  }
  return buckets.filter((bucket) => bucket.sessions.length > 0)
}

export function renameSession(
  store: ChatSessionStore,
  id: string,
  title: string,
): ChatSessionStore {
  const trimmed = title.trim()
  if (!trimmed) return store
  return {
    ...store,
    sessions: store.sessions.map((session) =>
      session.id === id ? { ...session, title: trimmed, titlePinned: true } : session,
    ),
  }
}

export function exportSessionMarkdown(session: ChatSession): string {
  const lines = [`# ${session.title}`, ""]
  for (const msg of session.messages) {
    if (msg.role === "system") continue
    lines.push(msg.role === "user" ? "**You**" : "**AGInt**", "")
    lines.push(activeVariant(msg).content.trim(), "")
  }
  return lines.join("\n").trim() + "\n"
}

export function upsertActiveMessages(
  store: ChatSessionStore,
  messages: ChatSessionMessage[],
): ChatSessionStore {
  const now = Date.now()
  const sessions = store.sessions.map((session) => {
    if (session.id !== store.activeId) return session
    return {
      ...session,
      messages,
      title: session.titlePinned ? session.title : titleFromMessages(messages),
      updatedAt: now,
    }
  })
  return { ...store, sessions }
}

export function selectSession(store: ChatSessionStore, id: string): ChatSessionStore {
  if (!store.sessions.some((s) => s.id === id)) return store
  return { ...store, activeId: id }
}

/** Start a fresh thread. Reuses an existing empty active session when possible. */
export function startNewSession(store: ChatSessionStore): ChatSessionStore {
  const active = store.sessions.find((s) => s.id === store.activeId)
  if (active && active.messages.length === 0) {
    return { ...store, activeId: active.id }
  }
  const empty = store.sessions.find((s) => s.messages.length === 0)
  if (empty) return { ...store, activeId: empty.id }
  const session = emptySession()
  return { activeId: session.id, sessions: [session, ...store.sessions] }
}

export function deleteSession(store: ChatSessionStore, id: string): ChatSessionStore {
  const sessions = store.sessions.filter((s) => s.id !== id)
  if (!sessions.length) {
    const session = emptySession()
    return { activeId: session.id, sessions: [session] }
  }
  const activeId = store.activeId === id ? sessions[0]!.id : store.activeId
  return { activeId, sessions }
}

export function selftestChatSessions(): string[] {
  const failures: string[] = []
  const raw = JSON.stringify({
    activeId: "a",
    sessions: [
      {
        id: "a",
        title: "Hello world",
        createdAt: 1,
        updatedAt: 2,
        messages: [{ id: "m1", role: "user", content: "Hello world from AGInt" }],
      },
    ],
  })
  const parsed = parseChatSessionStore(raw)
  if (!parsed || parsed.activeId !== "a") failures.push("parse active")
  if (titleFromMessages(parsed?.sessions[0]?.messages ?? []) !== "Hello world from AGInt") {
    failures.push("title")
  }
  let store = parsed ?? defaultStore()
  store = startNewSession(store)
  if (store.sessions.length < 2) failures.push("new session")

  const renamed = renameSession(store, "a", "Pinned name")
  const pinned = renamed.sessions.find((s) => s.id === "a")
  if (pinned?.title !== "Pinned name" || !pinned.titlePinned) failures.push("rename")
  const keptAfterTurn = upsertActiveMessages(
    { ...renamed, activeId: "a" },
    [{ id: "m9", role: "user", content: "different opener" }],
  ).sessions.find((s) => s.id === "a")
  if (keptAfterTurn?.title !== "Pinned name") failures.push("pinned title must survive new turns")

  const base: ChatSessionMessage = { id: "r1", role: "assistant", content: "first" }
  const branched = withVariant(base, { content: "second" })
  if (branched.variants?.length !== 2 || branched.content !== "second") {
    failures.push("regenerate must branch, not overwrite")
  }
  const back = switchVariant(branched, 0)
  if (back.content !== "first" || back.activeVariant !== 0) failures.push("switch variant")
  if (activeVariant(back).content !== "first") failures.push("activeVariant")

  const thread: ChatSessionMessage[] = [
    { id: "u1", role: "user", content: "q1" },
    { id: "a1", role: "assistant", content: "r1" },
    { id: "u2", role: "user", content: "q2" },
    { id: "a2", role: "assistant", content: "r2" },
  ]
  const trimmed = truncateAfter(thread, "a1")
  if (trimmed.map((m) => m.id).join(",") !== "u1,a1") {
    failures.push(`retry must drop later turns, got ${trimmed.map((m) => m.id).join(",")}`)
  }
  if (truncateAfter(thread, "missing").length !== thread.length) {
    failures.push("unknown id must not truncate")
  }

  const found = searchSessions(
    [
      { id: "s1", title: "Ports", createdAt: 1, updatedAt: 1, messages: [] },
      {
        id: "s2",
        title: "Other",
        createdAt: 1,
        updatedAt: 1,
        messages: [{ id: "m", role: "user", content: "needle inside body" }],
      },
    ],
    "needle",
  )
  if (found.length !== 1 || found[0]?.id !== "s2") failures.push("search body")

  const groups = groupSessionsByDay(
    [
      { id: "t", title: "t", createdAt: 1, updatedAt: Date.now(), messages: [] },
      {
        id: "o",
        title: "o",
        createdAt: 1,
        updatedAt: Date.now() - 30 * 24 * 60 * 60 * 1000,
        messages: [],
      },
    ],
  )
  if (groups[0]?.label !== "Today" || groups.at(-1)?.label !== "Older") {
    failures.push(`day groups ${groups.map((g) => g.label).join(",")}`)
  }

  const md = exportSessionMarkdown({
    id: "x",
    title: "Export me",
    createdAt: 1,
    updatedAt: 1,
    messages: [
      { id: "u", role: "user", content: "hi" },
      { id: "a", role: "assistant", content: "hello" },
    ],
  })
  if (!md.includes("# Export me") || !md.includes("hello")) failures.push("export markdown")

  store = deleteSession(store, store.activeId)
  if (!store.sessions.length) failures.push("delete left empty")
  if (parseChatSessionStore("{")) failures.push("bad json should null")

  const withAsk = parseChatSessionStore(
    JSON.stringify({
      activeId: "q",
      sessions: [
        {
          id: "q",
          title: "Ask",
          createdAt: 1,
          updatedAt: 2,
          messages: [
            {
              id: "aq",
              role: "assistant",
              content: "Which OS?",
              runId: "run-1",
              questionnaire: {
                title: "Clarify",
                questions: [
                  {
                    id: "os",
                    prompt: "Which OS?",
                    options: [
                      { id: "win", label: "Windows" },
                      { id: "linux", label: "Linux" },
                    ],
                  },
                ],
              },
              answers: { os: { optionIds: ["win"], other: "" } },
            },
          ],
        },
      ],
    }),
  )
  const askMsg = withAsk?.sessions[0]?.messages[0]
  if (!askMsg?.questionnaire || askMsg.runId !== "run-1") {
    failures.push("questionnaire must round-trip in sessions")
  }
  if (askMsg?.answers?.os?.optionIds?.[0] !== "win") {
    failures.push("answers must round-trip in sessions")
  }

  return failures
}
