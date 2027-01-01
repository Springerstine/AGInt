import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { SAMPLE_PROMPTS } from "../handoff.ts"
import { Markdown } from "./Markdown"
import { QuestionCard } from "./QuestionCard"
import { HudArc, HudStreamWave } from "./hud"
import {
  formatTimingsLine,
  parseTimings,
  type GenerationTimings,
} from "../chat-metrics.ts"
import type { Answers, Questionnaire } from "../questions/types.ts"
import {
  activeVariant,
  deleteSession,
  exportSessionMarkdown,
  groupSessionsByDay,
  loadChatSessionStore,
  renameSession,
  saveChatSessionStore,
  searchSessions,
  selectSession,
  startNewSession,
  switchVariant,
  truncateAfter,
  upsertActiveMessages,
  withVariant,
  type AssistantVariant,
  type ChatAttachment,
  type ChatSession,
  type ChatSessionMessage,
  type ChatSessionStore,
} from "../chat-sessions.ts"

type ChatMessage = ChatSessionMessage

type RouteMeta = {
  task?: string
  handler?: string
  classifierMode?: string
  thinkingBudget?: number
  jobs?: { id?: string; worker?: string }[]
}

type AuthStatus = {
  ownerClaimed?: boolean
  hubAuth?: boolean
}

type ReplyParts = {
  content: string
  reasoning: string
  timings: GenerationTimings | null
  handoff?: RouteMeta
  finish?: string
  questionnaire?: Questionnaire
  runId?: string
}

const MAX_ATTACHMENT_BYTES = 6 * 1024 * 1024

function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function makeMessage(msg: Omit<ChatMessage, "id" | "createdAt">): ChatMessage {
  return { ...msg, id: newId(), createdAt: Date.now() }
}

function formatSessionTime(ts: number) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(ts))
  } catch {
    return ""
  }
}

function logicFromHandoff(handoff?: RouteMeta | null): string {
  if (!handoff) return ""
  return [
    "AGInt compiled this turn.",
    handoff.handler ? `handler: ${handoff.handler}` : "",
    handoff.task ? `task: ${handoff.task}` : "",
    handoff.classifierMode ? `classifier: ${handoff.classifierMode}` : "",
    handoff.thinkingBudget !== undefined
      ? `thinking_budget_tokens: ${handoff.thinkingBudget}`
      : "",
    handoff.jobs?.length
      ? `jobs: ${handoff.jobs.map((j) => `${j.id ?? "?"}:${j.worker ?? "?"}`).join(", ")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n")
}

/** OpenAI content parts so Bonsai's mmproj sees attached images. */
function wireContent(msg: ChatMessage): unknown {
  if (!msg.attachments?.length) return msg.content
  return [
    { type: "text", text: msg.content },
    ...msg.attachments.map((att) => ({
      type: "image_url",
      image_url: { url: att.dataUrl },
    })),
  ]
}

async function readSseReply(
  res: Response,
  onDelta: (text: string) => void,
): Promise<ReplyParts> {
  const ctype = res.headers.get("content-type") ?? ""
  const runHeader = res.headers.get("x-agint-run") ?? undefined
  if (!ctype.includes("text/event-stream")) {
    const data = (await res.json()) as {
      error?: { message?: string }
      handoff?: RouteMeta
      timings?: unknown
      questionnaire?: Questionnaire
      run?: { id?: string }
      choices?: {
        message?: { content?: string; reasoning_content?: string }
        finish_reason?: string
      }[]
    }
    if (!res.ok) throw new Error(data.error?.message ?? `Chat HTTP ${res.status}`)
    const content = data.choices?.[0]?.message?.content?.trim() || "(Empty reply from AGInt.)"
    if (!data.questionnaire) onDelta(content)
    return {
      content,
      reasoning: data.choices?.[0]?.message?.reasoning_content?.trim() || "",
      timings: parseTimings(data.timings),
      handoff: data.handoff,
      finish: data.choices?.[0]?.finish_reason,
      questionnaire: data.questionnaire,
      runId: data.run?.id || runHeader,
    }
  }
  const reader = res.body?.getReader()
  if (!reader) throw new Error("No stream body")
  const decoder = new TextDecoder()
  let buffer = ""
  let content = ""
  let reasoning = ""
  let timings: GenerationTimings | null = null
  let handoff: RouteMeta | undefined
  let finish = "stop"
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const parts = buffer.split("\n\n")
    buffer = parts.pop() ?? ""
    for (const part of parts) {
      const line = part.split("\n").find((row) => row.startsWith("data: "))
      if (!line) continue
      const payload = line.slice(6).trim()
      if (payload === "[DONE]") continue
      try {
        const chunk = JSON.parse(payload) as {
          handoff?: RouteMeta
          timings?: unknown
          choices?: {
            delta?: { content?: string; reasoning_content?: string }
            finish_reason?: string | null
          }[]
        }
        if (chunk.handoff) handoff = chunk.handoff
        const parsedTimings = parseTimings(chunk.timings)
        if (parsedTimings) timings = parsedTimings
        const delta = chunk.choices?.[0]?.delta
        if (delta?.content) {
          content += delta.content
          onDelta(content)
        }
        if (delta?.reasoning_content) reasoning += delta.reasoning_content
        const fr = chunk.choices?.[0]?.finish_reason
        if (fr) finish = fr
      } catch {
        /* ignore partial */
      }
    }
  }
  return {
    content: content.trim() || "(Empty reply from AGInt.)",
    reasoning: reasoning.trim(),
    timings,
    handoff,
    finish,
    runId: runHeader,
  }
}

function questionnaireMessage(parts: ReplyParts): ChatMessage {
  const q = parts.questionnaire!
  const content =
    q.title?.trim() ||
    q.questions[0]?.prompt ||
    "Please answer the questions."
  return makeMessage({
    role: "assistant",
    content,
    questionnaire: q,
    runId: parts.runId,
    logic: logicFromHandoff(parts.handoff) || undefined,
  })
}

function assistantMessage(variant: AssistantVariant): ChatMessage {
  return makeMessage({
    role: "assistant",
    content: variant.content,
    reasoning: variant.reasoning,
    logic: variant.logic,
    timings: variant.timings,
    variants: [variant],
    activeVariant: 0,
  })
}

function IconButton({
  label,
  onClick,
  children,
  disabled,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="rounded px-1.5 py-1 font-mono text-[10px] text-muted hover:bg-panel hover:text-paper disabled:opacity-40"
    >
      {children}
    </button>
  )
}

function ThoughtDropdown({ label, body }: { label: string; body: string }) {
  if (!body.trim()) return null
  return (
    <details className="group mb-2 rounded-sm border border-line/70 bg-ink/40 open:bg-ink/60">
      <summary className="cursor-pointer list-none px-3 py-2 font-mono text-[11px] tracking-wide text-copper select-none [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2">
          <span className="text-muted transition group-open:rotate-90">▸</span>
          {label}
        </span>
      </summary>
      <pre className="max-h-64 overflow-y-auto border-t border-line/60 px-3 py-2 font-mono text-[12px] leading-5 whitespace-pre-wrap text-muted">
        {body}
      </pre>
    </details>
  )
}

function AssistantMessage({
  msg,
  busy,
  onCopy,
  onRegenerate,
  onSwitchVariant,
  onAnswer,
}: {
  msg: ChatMessage
  busy: boolean
  onCopy: (text: string) => void
  onRegenerate: () => void
  onSwitchVariant: (index: number) => void
  onAnswer?: (answers: Answers) => void
}) {
  const variant: AssistantVariant = activeVariant(msg)
  const variants = msg.variants ?? []
  const index = Math.min(Math.max(msg.activeVariant ?? 0, 0), Math.max(variants.length - 1, 0))
  const metrics = formatTimingsLine(variant.timings)

  if (msg.questionnaire) {
    return (
      <div className="group mr-4 self-start md:mr-16">
        <p className="mb-1 font-mono text-[10px] tracking-wide text-muted uppercase">AGInt</p>
        <ThoughtDropdown label="Logic" body={msg.logic ?? ""} />
        <QuestionCard
          questionnaire={msg.questionnaire}
          answers={msg.answers}
          busy={busy}
          disabled={Boolean(msg.answers) || !onAnswer}
          onSubmit={(answers) => onAnswer?.(answers)}
        />
      </div>
    )
  }

  return (
    <div className="group mr-4 self-start md:mr-16">
      <p className="mb-1 font-mono text-[10px] tracking-wide text-muted uppercase">AGInt</p>
      <ThoughtDropdown label="Reasoning" body={variant.reasoning ?? ""} />
      <ThoughtDropdown label="Logic" body={variant.logic ?? ""} />
      <div className="rounded-md rounded-bl-sm border border-line/80 bg-panel/80 px-3.5 py-2.5">
        <Markdown text={variant.content} />
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        {variants.length > 1 ? (
          <span className="flex items-center gap-0.5 rounded border border-line/70 px-1">
            <IconButton
              label="Previous answer"
              disabled={index === 0}
              onClick={() => onSwitchVariant(index - 1)}
            >
              ‹
            </IconButton>
            <span className="font-mono text-[10px] text-muted tabular-nums">
              {index + 1} of {variants.length}
            </span>
            <IconButton
              label="Next answer"
              disabled={index >= variants.length - 1}
              onClick={() => onSwitchVariant(index + 1)}
            >
              ›
            </IconButton>
          </span>
        ) : null}
        <span className="flex items-center gap-0.5 opacity-60 transition group-hover:opacity-100 focus-within:opacity-100">
          <IconButton label="Copy reply" onClick={() => onCopy(variant.content)}>
            copy
          </IconButton>
          <IconButton label="Regenerate reply" disabled={busy} onClick={onRegenerate}>
            retry
          </IconButton>
        </span>
        {metrics ? (
          <span className="ml-auto font-mono text-[10px] text-moss/90 tabular-nums">
            {metrics}
          </span>
        ) : null}
      </div>
    </div>
  )
}

function UserMessage({
  msg,
  busy,
  onCopy,
  onEdit,
}: {
  msg: ChatMessage
  busy: boolean
  onCopy: (text: string) => void
  onEdit: (text: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(msg.content)

  if (editing) {
    return (
      <div className="ml-8 w-full max-w-xl self-end md:ml-24">
        <textarea
          value={draft}
          rows={3}
          onChange={(event) => setDraft(event.target.value)}
          className="w-full resize-none rounded-md border border-moss/40 bg-ink px-3.5 py-2.5 text-[15px] text-paper outline-none"
        />
        <div className="mt-1 flex justify-end gap-2">
          <button
            type="button"
            className="rounded-md border border-line px-2.5 py-1 text-[11px] text-muted hover:text-paper"
            onClick={() => {
              setEditing(false)
              setDraft(msg.content)
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!draft.trim()}
            className="rounded-md bg-moss px-2.5 py-1 text-[11px] text-ink disabled:opacity-40"
            onClick={() => {
              setEditing(false)
              onEdit(draft.trim())
            }}
          >
            Send
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="group ml-8 self-end md:ml-24">
      <div className="rounded-md rounded-br-sm bg-moss/20 px-3.5 py-2.5 text-[15px] leading-7 text-paper">
        {msg.attachments?.length ? (
          <div className="mb-2 flex flex-wrap gap-2">
            {msg.attachments.map((att) => (
              <img
                key={att.id}
                src={att.dataUrl}
                alt={att.name}
                className="h-20 w-20 rounded-lg border border-line object-cover"
              />
            ))}
          </div>
        ) : null}
        <p className="whitespace-pre-wrap">{msg.content}</p>
      </div>
      <div className="mt-1 flex justify-end gap-0.5 opacity-60 transition group-hover:opacity-100 focus-within:opacity-100">
        <IconButton label="Copy message" onClick={() => onCopy(msg.content)}>
          copy
        </IconButton>
        <IconButton
          label="Edit and resend"
          disabled={busy}
          onClick={() => {
            setDraft(msg.content)
            setEditing(true)
          }}
        >
          edit
        </IconButton>
      </div>
    </div>
  )
}

function ChatSessionsRail({
  store,
  open,
  onClose,
  onNew,
  onSelect,
  onDelete,
  onRename,
  onExport,
}: {
  store: ChatSessionStore
  open: boolean
  onClose: () => void
  onNew: () => void
  onSelect: (id: string) => void
  onDelete: (id: string) => void
  onRename: (id: string, title: string) => void
  onExport: (id: string) => void
}) {
  const [query, setQuery] = useState("")
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState("")

  const groups = useMemo(
    () => groupSessionsByDay(searchSessions(store.sessions, query)),
    [store.sessions, query],
  )

  return (
    <>
      {open ? (
        <button
          type="button"
          aria-label="Close chat history"
          className="fixed inset-0 z-30 bg-ink/60 md:hidden"
          onClick={onClose}
        />
      ) : null}
      <aside
        className={[
          "z-40 flex w-[min(16.5rem,86vw)] shrink-0 flex-col border-line bg-ink-2",
          "fixed inset-y-0 left-0 border-r pt-14 transition-transform md:static md:h-full md:min-h-0 md:translate-x-0 md:rounded-md md:border md:pt-0",
          open ? "translate-x-0" : "-translate-x-full md:translate-x-0",
        ].join(" ")}
      >
        <div className="border-b border-line/80 p-2">
          <button
            type="button"
            onClick={onNew}
            className="w-full rounded-sm bg-moss/15 px-2.5 py-2 text-left font-mono text-[12px] tracking-wide text-moss hover:bg-moss/25"
          >
            + New chat
          </button>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search chats…"
            aria-label="Search chats"
            className="mt-2 w-full rounded-sm border border-line bg-ink px-2.5 py-1.5 text-[12px] text-paper outline-none placeholder:text-muted/70 focus:border-moss/40"
          />
        </div>
        <div className="flex-1 overflow-y-auto p-1.5">
          {groups.length === 0 ? (
            <p className="px-2 py-3 text-[12px] text-muted">No chats match.</p>
          ) : null}
          {groups.map((group) => (
            <div key={group.label} className="mb-2">
              <p className="px-2 py-1 font-mono text-[10px] tracking-[0.15em] text-muted/70 uppercase">
                {group.label}
              </p>
              <ul className="space-y-0.5">
                {group.sessions.map((session: ChatSession) => {
                  const active = session.id === store.activeId
                  if (renamingId === session.id) {
                    return (
                      <li key={session.id} className="px-1">
                        <input
                          autoFocus
                          value={renameDraft}
                          aria-label="Rename chat"
                          onChange={(event) => setRenameDraft(event.target.value)}
                          onBlur={() => {
                            onRename(session.id, renameDraft)
                            setRenamingId(null)
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              onRename(session.id, renameDraft)
                              setRenamingId(null)
                            }
                            if (event.key === "Escape") setRenamingId(null)
                          }}
                          className="w-full rounded-md border border-moss/40 bg-ink px-2 py-1.5 text-[13px] text-paper outline-none"
                        />
                      </li>
                    )
                  }
                  return (
                    <li key={session.id}>
                      <div
                        className={
                          active
                            ? "group flex items-start gap-1 rounded-lg bg-moss/15 px-2 py-1.5"
                            : "group flex items-start gap-1 rounded-lg px-2 py-1.5 hover:bg-panel"
                        }
                      >
                        <button
                          type="button"
                          className="min-w-0 flex-1 text-left"
                          onClick={() => {
                            onSelect(session.id)
                            onClose()
                          }}
                        >
                          <span
                            className={
                              active
                                ? "block truncate text-[13px] text-paper"
                                : "block truncate text-[13px] text-muted group-hover:text-paper"
                            }
                          >
                            {session.title}
                          </span>
                          <span className="mt-0.5 block font-mono text-[10px] text-muted/70">
                            {formatSessionTime(session.updatedAt)}
                          </span>
                        </button>
                        <span className="flex shrink-0 items-center opacity-60 transition group-hover:opacity-100 focus-within:opacity-100">
                          <IconButton
                            label="Rename chat"
                            onClick={() => {
                              setRenameDraft(session.title)
                              setRenamingId(session.id)
                            }}
                          >
                            ✎
                          </IconButton>
                          <IconButton
                            label="Export chat as markdown"
                            onClick={() => onExport(session.id)}
                          >
                            ↓
                          </IconButton>
                          <IconButton
                            label={`Delete ${session.title}`}
                            onClick={() => onDelete(session.id)}
                          >
                            ×
                          </IconButton>
                        </span>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      </aside>
    </>
  )
}

export function ChatPanel() {
  const [store, setStore] = useState<ChatSessionStore>(() => loadChatSessionStore())
  const [input, setInput] = useState("")
  const [attachments, setAttachments] = useState<ChatAttachment[]>([])
  const [busy, setBusy] = useState(false)
  const [streamText, setStreamText] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [lastRoute, setLastRoute] = useState<RouteMeta | null>(null)
  const [lastTimings, setLastTimings] = useState<GenerationTimings | null>(null)
  const [auth, setAuth] = useState<AuthStatus | null>(null)
  const [mockMode, setMockMode] = useState(false)
  const [railOpen, setRailOpen] = useState(false)
  const [atBottom, setAtBottom] = useState(true)
  const [copiedAt, setCopiedAt] = useState(0)

  const bottomRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const active = store.sessions.find((s) => s.id === store.activeId) ?? store.sessions[0]!
  const messages = active.messages

  useEffect(() => {
    saveChatSessionStore(store)
  }, [store])

  // Auto-scroll only while the user is already parked at the bottom.
  // Scroll the message pane directly — scrollIntoView can walk ancestors and
  // push the page/rail off-screen when the outer document is scrollable.
  useEffect(() => {
    if (!atBottom) return
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" })
  }, [messages, streamText, busy, store.activeId, atBottom])

  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [input])

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      fetch("/handoff/devices/status", { credentials: "include" }).then((res) =>
        res.ok ? res.json() : null,
      ),
      fetch("/handoff/status", { credentials: "include" }).then((res) =>
        res.ok ? res.json() : null,
      ),
    ]).then(([devices, status]) => {
      if (cancelled) return
      setAuth((devices as AuthStatus) ?? null)
      const st = status as {
        classifier?: { mockFallback?: boolean; mode?: string }
        kernel?: { mockFallback?: boolean }
      } | null
      setMockMode(Boolean(st?.kernel?.mockFallback || st?.classifier?.mockFallback || st?.classifier?.mode === "mock"))
    })
    return () => {
      cancelled = true
    }
  }, [])

  const copy = useCallback((text: string) => {
    void navigator.clipboard
      .writeText(text)
      .then(() => setCopiedAt(Date.now()))
      .catch(() => setCopiedAt(0))
  }, [])

  function setMessages(next: ChatMessage[] | ((current: ChatMessage[]) => ChatMessage[])) {
    setStore((current) => {
      const session = current.sessions.find((s) => s.id === current.activeId)
      const prev = session?.messages ?? []
      return upsertActiveMessages(current, typeof next === "function" ? next(prev) : next)
    })
  }

  function stop() {
    abortRef.current?.abort()
    abortRef.current = null
  }

  async function generate(history: ChatMessage[]): Promise<ReplyParts | null> {
    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setStreamText("")
    try {
      const res = await fetch("/v1/chat/completions", {
        method: "POST",
        credentials: "include",
        signal: controller.signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          stream: true,
          messages: history
            .filter((m) => m.role === "user" || m.role === "assistant")
            .map((m) => ({ role: m.role, content: wireContent(m) })),
        }),
      })
      if (res.status === 401 || res.status === 403) {
        throw new Error("Session required. Open #pair with an invite, or claim owner on the host.")
      }
      const mode = res.headers.get("x-kernel-mode") || res.headers.get("x-agint-classifier")
      if (mode === "mock" || mode === "mock-fallback" || mode === "local-fallback") {
        setMockMode(true)
      }
      const parts = await readSseReply(res, setStreamText)
      setLastRoute(parts.handoff ?? null)
      setLastTimings(parts.timings)
      return parts
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError(null)
        return null
      }
      setError(err instanceof Error ? err.message : "Chat failed.")
      return null
    } finally {
      abortRef.current = null
      setBusy(false)
      setStreamText("")
    }
  }

  function variantFrom(parts: ReplyParts): AssistantVariant {
    const suffix =
      parts.finish === "content_filter"
        ? "\n\n_(AGInt blocked this reply — gate/verify fail-closed.)_"
        : ""
    return {
      content: parts.content + suffix,
      reasoning: parts.reasoning || undefined,
      logic: logicFromHandoff(parts.handoff) || undefined,
      timings: parts.timings ?? undefined,
    }
  }

  async function send(textOverride?: string) {
    const text = (textOverride ?? input).trim()
    if ((!text && !attachments.length) || busy) return
    if (auth?.hubAuth && auth.ownerClaimed === false) {
      setError("Claim ownership on this host (Settings → Devices) before chatting.")
      return
    }
    setInput("")
    setError(null)
    const userMsg = makeMessage({
      role: "user",
      content: text,
      ...(attachments.length ? { attachments } : {}),
    })
    setAttachments([])
    const history = [...messages, userMsg]
    setMessages(history)
    const parts = await generate(history)
    if (!parts) return
    if (parts.questionnaire && parts.runId) {
      setMessages((current) => [...current, questionnaireMessage(parts)])
      return
    }
    setMessages((current) => [...current, assistantMessage(variantFrom(parts))])
  }

  async function answerQuestionnaire(messageId: string, answers: Answers) {
    if (busy) return
    const msg = messages.find((m) => m.id === messageId)
    if (!msg?.questionnaire || !msg.runId || msg.answers) return
    setMessages((current) =>
      current.map((row) => (row.id === messageId ? { ...row, answers } : row)),
    )
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/handoff/runs/${encodeURIComponent(msg.runId)}/answer`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ answers }),
      })
      const data = (await res.json()) as {
        error?: { message?: string }
        handoff?: RouteMeta
        timings?: unknown
        questionnaire?: Questionnaire
        run?: { id?: string }
        choices?: {
          message?: { content?: string; reasoning_content?: string }
          finish_reason?: string
        }[]
      }
      if (!res.ok) throw new Error(data.error?.message ?? `Answer HTTP ${res.status}`)
      if (data.questionnaire && (data.run?.id || msg.runId)) {
        const nextParts: ReplyParts = {
          content:
            data.choices?.[0]?.message?.content?.trim() ||
            data.questionnaire.title ||
            "Please answer the questions.",
          reasoning: "",
          timings: null,
          handoff: data.handoff,
          questionnaire: data.questionnaire,
          runId: data.run?.id || msg.runId,
        }
        setMessages((current) => [...current, questionnaireMessage(nextParts)])
        return
      }
      const parts: ReplyParts = {
        content: data.choices?.[0]?.message?.content?.trim() || "(Empty reply from AGInt.)",
        reasoning: data.choices?.[0]?.message?.reasoning_content?.trim() || "",
        timings: parseTimings(data.timings),
        handoff: data.handoff,
        finish: data.choices?.[0]?.finish_reason,
        runId: data.run?.id,
      }
      setLastRoute(parts.handoff ?? null)
      setLastTimings(parts.timings)
      setMessages((current) => [...current, assistantMessage(variantFrom(parts))])
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit answers.")
      // Allow retry by clearing the optimistic answers stamp.
      setMessages((current) =>
        current.map((row) =>
          row.id === messageId ? { ...row, answers: undefined } : row,
        ),
      )
    } finally {
      setBusy(false)
    }
  }

  async function regenerate(messageId: string) {
    if (busy) return
    const index = messages.findIndex((m) => m.id === messageId)
    if (index < 0) return
    const history = messages.slice(0, index)
    // Turns below this reply answered a thread that is about to change.
    setMessages(truncateAfter(messages, messageId))
    const parts = await generate(history)
    if (!parts) return
    if (parts.questionnaire && parts.runId) {
      setMessages((current) =>
        current.map((msg) =>
          msg.id === messageId
            ? {
                ...msg,
                ...questionnaireMessage(parts),
                id: messageId,
                answers: undefined,
                variants: undefined,
                activeVariant: undefined,
              }
            : msg,
        ),
      )
      return
    }
    const variant = variantFrom(parts)
    setMessages((current) =>
      current.map((msg) => (msg.id === messageId ? withVariant(msg, variant) : msg)),
    )
  }

  async function editAndResend(messageId: string, text: string) {
    if (busy) return
    const index = messages.findIndex((m) => m.id === messageId)
    if (index < 0) return
    const edited: ChatMessage = { ...messages[index]!, content: text }
    const history = [...messages.slice(0, index), edited]
    setMessages(history)
    const parts = await generate(history)
    if (!parts) return
    if (parts.questionnaire && parts.runId) {
      setMessages((current) => [...current, questionnaireMessage(parts)])
      return
    }
    setMessages((current) => [...current, assistantMessage(variantFrom(parts))])
  }

  function attachFiles(files: FileList | null) {
    if (!files?.length) return
    for (const file of Array.from(files)) {
      if (!file.type.startsWith("image/")) {
        setError("Only image attachments are supported (Bonsai mmproj vision).")
        continue
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setError(`${file.name} is larger than 6 MB.`)
        continue
      }
      const reader = new FileReader()
      reader.onload = () => {
        const dataUrl = String(reader.result ?? "")
        if (!dataUrl.startsWith("data:")) return
        setAttachments((current) => [
          ...current,
          { id: newId(), name: file.name, dataUrl },
        ])
      }
      reader.readAsDataURL(file)
    }
  }

  function exportSession(id: string) {
    const session = store.sessions.find((s) => s.id === id)
    if (!session) return
    const blob = new Blob([exportSessionMarkdown(session)], { type: "text/markdown" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `${session.title.replace(/[^\w.-]+/g, "-").slice(0, 60) || "agint-chat"}.md`
    link.click()
    URL.revokeObjectURL(url)
  }

  const needsPair = Boolean(auth?.hubAuth && auth.ownerClaimed && error?.includes("Session"))
  const needsClaim = Boolean(auth?.hubAuth && auth.ownerClaimed === false)
  const statusLine = formatTimingsLine(lastTimings)
  const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3 md:flex-row md:items-stretch">
      <ChatSessionsRail
        store={store}
        open={railOpen}
        onClose={() => setRailOpen(false)}
        onNew={() => {
          if (busy) return
          setStore(startNewSession(store))
          setError(null)
          setLastRoute(null)
          setLastTimings(null)
          setRailOpen(false)
        }}
        onSelect={(id) => {
          if (busy) return
          setStore(selectSession(store, id))
          setError(null)
          setLastRoute(null)
        }}
        onDelete={(id) => {
          if (busy) return
          setStore(deleteSession(store, id))
        }}
        onRename={(id, title) => setStore(renameSession(store, id, title))}
        onExport={exportSession}
      />

      <div className="hud-panel hud-brackets relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-ink-2/50">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line/70 px-3 py-2.5 md:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <HudArc size="sm" active={!busy} title={busy ? "Thinking" : "Online"} />
            <div className="min-w-0">
              <p className="truncate font-mono text-[11px] tracking-wide text-paper uppercase">
                {active.title}
              </p>
              <p className="mt-0.5 truncate font-mono text-[10px] text-muted">
                <span className={busy ? "text-copper" : "text-moss"}>
                  {busy ? "THINKING" : "ONLINE"}
                </span>
                {" · "}
                {lastRoute
                  ? `${lastRoute.handler ?? "agint"}${lastRoute.task ? ` · ${lastRoute.task}` : ""}${
                      lastRoute.thinkingBudget !== undefined
                        ? ` · think ${lastRoute.thinkingBudget}`
                        : ""
                    }`
                  : "decision kernel · Bonsai · AGInt"}
                {statusLine ? ` · ${statusLine}` : ""}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {copiedAt ? (
              <span className="font-mono text-[10px] text-moss">copied</span>
            ) : null}
            <button
              type="button"
              className="rounded-sm border border-line px-2.5 py-1.5 font-mono text-[11px] text-muted md:hidden"
              onClick={() => setRailOpen(true)}
            >
              Chats
            </button>
          </div>
        </header>

        {mockMode ? (
          <p className="border-b border-copper/30 bg-copper/10 px-3 py-1.5 font-mono text-[10px] text-copper">
            Classifier mock-fallback — routing heuristics, not live decision kernel.
          </p>
        ) : null}

        {needsClaim ? (
          <div className="border-b border-line px-4 py-3 text-sm">
            <p className="text-paper">This hub has no owner yet.</p>
            <a href="#settings" className="mt-1 inline-block text-moss">
              Open Devices →
            </a>
          </div>
        ) : null}

        {needsPair ? (
          <div className="border-b border-line px-4 py-3 text-sm">
            <p className="text-paper">This device is not paired.</p>
            <a href="#pair" className="mt-1 inline-block text-moss">
              Enter invite code →
            </a>
          </div>
        ) : null}

        <div
          ref={scrollRef}
          onScroll={(event) => {
            const el = event.currentTarget
            setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80)
          }}
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-4 md:px-5"
        >
          {messages.length === 0 ? (
            <div className="mx-auto flex max-w-lg flex-col gap-3 py-10 text-center">
              <p className="font-display text-2xl font-semibold tracking-[0.14em] text-paper uppercase">
                AGInt
              </p>
              <p className="text-sm leading-6 text-muted">
                Systems online. Markdown replies with copyable code, stop mid-generation,
                edit a prompt, and regenerate into branches you can flip between.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {SAMPLE_PROMPTS.slice(0, 4).map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    className="rounded-sm border border-line px-3 py-1.5 text-left font-mono text-[11px] text-muted hover:border-moss/40 hover:text-paper"
                    onClick={() => void send(sample.prompt)}
                  >
                    {sample.id}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {messages.map((msg) =>
            msg.role === "user" ? (
              <UserMessage
                key={msg.id}
                msg={msg}
                busy={busy}
                onCopy={copy}
                onEdit={(text) => void editAndResend(msg.id, text)}
              />
            ) : (
              <AssistantMessage
                key={msg.id}
                msg={msg}
                busy={busy}
                onCopy={copy}
                onRegenerate={() => void regenerate(msg.id)}
                onSwitchVariant={(index) =>
                  setMessages((current) =>
                    current.map((row) =>
                      row.id === msg.id ? switchVariant(row, index) : row,
                    ),
                  )
                }
                onAnswer={
                  msg.questionnaire && msg.runId && !msg.answers
                    ? (answers) => void answerQuestionnaire(msg.id, answers)
                    : undefined
                }
              />
            ),
          )}

          {busy ? (
            <div className="mr-4 self-start md:mr-16">
              <p className="mb-1 font-mono text-[10px] tracking-wide text-muted uppercase">
                AGInt
              </p>
              {streamText ? (
                <div className="rounded-md rounded-bl-sm border border-line/80 bg-panel/80 px-3.5 py-2.5">
                  <Markdown text={streamText} />
                </div>
              ) : (
                <p className="font-mono text-xs text-copper animate-pulse">
                  THINKING…
                </p>
              )}
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>

        {!atBottom ? (
          <button
            type="button"
            onClick={() => {
              setAtBottom(true)
              const el = scrollRef.current
              el?.scrollTo({ top: el.scrollHeight, behavior: "smooth" })
            }}
            className="absolute bottom-28 left-1/2 -translate-x-1/2 rounded-sm border border-line bg-panel px-3 py-1.5 font-mono text-[11px] text-muted shadow hover:text-paper"
          >
            Jump to latest ↓
          </button>
        ) : null}

        {error ? (
          <p className="border-t border-line px-4 py-2 text-sm text-bad" role="alert">
            {error}{" "}
            {error.includes("pair") || error.includes("Session") ? (
              <a href="#pair" className="text-moss">
                Pair device
              </a>
            ) : null}
          </p>
        ) : null}

        <form
          className="shrink-0 border-t border-line/80 bg-ink/95 px-3 py-3 backdrop-blur md:px-4"
          onSubmit={(event) => {
            event.preventDefault()
            void send()
          }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            attachFiles(event.dataTransfer?.files ?? null)
          }}
        >
          {attachments.length ? (
            <div className="mb-2 flex flex-wrap gap-2">
              {attachments.map((att) => (
                <span key={att.id} className="relative">
                  <img
                    src={att.dataUrl}
                    alt={att.name}
                    className="h-14 w-14 rounded-lg border border-line object-cover"
                  />
                  <button
                    type="button"
                    aria-label={`Remove ${att.name}`}
                    className="absolute -top-1.5 -right-1.5 rounded-full border border-line bg-ink px-1.5 text-[10px] text-muted hover:text-bad"
                    onClick={() =>
                      setAttachments((current) => current.filter((row) => row.id !== att.id))
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <div className="flex items-end gap-2">
            <label
              className="cursor-pointer rounded-sm border border-line px-2.5 py-2.5 font-mono text-[12px] text-muted hover:text-paper"
              title="Attach image"
            >
              +
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(event) => {
                  attachFiles(event.target.files)
                  event.target.value = ""
                }}
              />
            </label>
            <label className="sr-only" htmlFor="agint-chat-input">
              Message
            </label>
            <textarea
              id="agint-chat-input"
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault()
                  void send()
                }
              }}
              placeholder="Message AGInt…"
              className="max-h-[200px] min-h-[52px] flex-1 resize-none rounded-sm border border-line bg-ink px-3.5 py-2.5 text-[16px] text-paper outline-none focus:border-moss/50"
            />
            {busy ? (
              <button
                type="button"
                onClick={stop}
                className="min-w-[4.75rem] rounded-sm border border-copper/50 bg-copper/15 px-3 py-2.5 font-mono text-sm text-copper"
              >
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim() && !attachments.length}
                className="min-w-[4.75rem] rounded-sm bg-moss px-3 py-2.5 font-mono text-sm font-medium text-ink disabled:opacity-40"
              >
                Send
              </button>
            )}
          </div>
          <HudStreamWave active={busy} className="mt-2" />
          <div className="mt-2 flex items-center justify-between gap-3">
            <p className="font-mono text-[10px] text-muted">
              Enter to send · Shift+Enter newline · drop an image to attach
            </p>
            {!busy && lastAssistantId ? (
              <button
                type="button"
                className="font-mono text-[10px] text-muted hover:text-moss"
                onClick={() => void regenerate(lastAssistantId)}
              >
                Regenerate ↻
              </button>
            ) : null}
          </div>
        </form>
      </div>
    </section>
  )
}
