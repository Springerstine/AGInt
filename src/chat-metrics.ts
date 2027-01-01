/** Bonsai / llama-server generation metrics + reasoning extraction. */

export type GenerationTimings = {
  promptN?: number
  predictedN?: number
  promptMs?: number
  predictedMs?: number
  promptPerSecond?: number
  predictedPerSecond?: number
}

export type AssistantParts = {
  content: string
  reasoning: string
  timings: GenerationTimings | null
}

const THINK_BLOCKS =
  /<think\b[^>]*>[\s\S]*?<\/think>|<\|think\|>[\s\S]*?<\|\/think\|>/gi

function asFinite(value: unknown): number | undefined {
  const n = typeof value === "number" ? value : Number(value)
  return Number.isFinite(n) ? n : undefined
}

export function parseTimings(raw: unknown): GenerationTimings | null {
  if (!raw || typeof raw !== "object") return null
  const row = raw as Record<string, unknown>
  const timings: GenerationTimings = {
    promptN: asFinite(row.prompt_n),
    predictedN: asFinite(row.predicted_n),
    promptMs: asFinite(row.prompt_ms),
    predictedMs: asFinite(row.predicted_ms),
    promptPerSecond: asFinite(row.prompt_per_second),
    predictedPerSecond: asFinite(row.predicted_per_second),
  }
  if (
    timings.promptN === undefined &&
    timings.predictedN === undefined &&
    timings.predictedPerSecond === undefined &&
    timings.promptPerSecond === undefined
  ) {
    return null
  }
  return timings
}

/** Pull embedded think blocks out of assistant content (reasoning-format none). */
export function splitThinkTags(text: string): { content: string; reasoning: string } {
  if (!text) return { content: "", reasoning: "" }
  const blocks: string[] = []
  const content = text
    .replace(THINK_BLOCKS, (match) => {
      const inner = match
        .replace(/^<think\b[^>]*>|^<\|think\|>/i, "")
        .replace(/<\/think>$|<\|\/think\|>$/i, "")
        .trim()
      if (inner) blocks.push(inner)
      return ""
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim()
  return { content, reasoning: blocks.join("\n\n").trim() }
}

/** Longest prefix of `tag` that `text` ends with — a tag split across chunks. */
function partialTailLength(text: string, tag: string): number {
  const max = Math.min(tag.length - 1, text.length)
  for (let k = max; k > 0; k--) {
    if (text.endsWith(tag.slice(0, k))) return k
  }
  return 0
}

/**
 * Incremental version of `splitThinkTags` for live streams: holds back a
 * partial `<think>` tag instead of leaking it into the visible reply.
 */
export function createThinkSplitter(open = "<think>", close = "</think>") {
  let inThink = false
  let hold = ""

  function push(delta: string): { content: string; reasoning: string } {
    hold += delta
    let content = ""
    let reasoning = ""
    for (;;) {
      const tag = inThink ? close : open
      const at = hold.indexOf(tag)
      if (at >= 0) {
        const chunk = hold.slice(0, at)
        if (inThink) reasoning += chunk
        else content += chunk
        hold = hold.slice(at + tag.length)
        inThink = !inThink
        continue
      }
      const keep = partialTailLength(hold, tag)
      const emit = hold.slice(0, hold.length - keep)
      if (inThink) reasoning += emit
      else content += emit
      hold = hold.slice(hold.length - keep)
      break
    }
    return { content, reasoning }
  }

  function flush(): { content: string; reasoning: string } {
    const rest = hold
    hold = ""
    return inThink ? { content: "", reasoning: rest } : { content: rest, reasoning: "" }
  }

  return { push, flush }
}

export function splitAssistantPayload(data: Record<string, unknown>): AssistantParts {
  const choices = data.choices as
    | {
        message?: {
          content?: string
          reasoning_content?: string
          reasoning?: string
        }
        text?: string
      }[]
    | undefined
  const message = choices?.[0]?.message
  const rawContent =
    (typeof data.content === "string" ? data.content : undefined) ??
    message?.content ??
    choices?.[0]?.text ??
    ""
  const fieldReasoning =
    (typeof message?.reasoning_content === "string" ? message.reasoning_content : "") ||
    (typeof message?.reasoning === "string" ? message.reasoning : "")
  const tagged = splitThinkTags(rawContent)
  const reasoning = (fieldReasoning.trim() || tagged.reasoning).trim()
  const content = (fieldReasoning ? rawContent.trim() : tagged.content) || rawContent.trim()
  return {
    content: content || (reasoning ? "" : "(Empty reply from AGInt.)"),
    reasoning,
    timings: parseTimings(data.timings),
  }
}

export function formatRate(n: number | undefined, digits = 1): string | null {
  if (n === undefined || !Number.isFinite(n)) return null
  return `${n.toFixed(digits)} tok/s`
}

export function formatTimingsLine(timings: GenerationTimings | null | undefined): string {
  if (!timings) return ""
  const parts: string[] = []
  const gen = formatRate(timings.predictedPerSecond)
  if (gen) parts.push(gen)
  if (timings.predictedN !== undefined) parts.push(`${Math.round(timings.predictedN)} gen`)
  const prompt = formatRate(timings.promptPerSecond, 0)
  if (prompt) parts.push(`prompt ${prompt}`)
  if (timings.promptN !== undefined) parts.push(`${Math.round(timings.promptN)} prompt tok`)
  if (timings.predictedMs !== undefined) {
    parts.push(`${Math.round(timings.predictedMs)} ms gen`)
  }
  return parts.join(" · ")
}

export function selftestChatMetrics(): string[] {
  const failures: string[] = []
  const tagged = splitThinkTags(
    "<think>\nstep one\n</think>\n\nHello there",
  )
  if (tagged.reasoning !== "step one") failures.push("think extract")
  if (tagged.content !== "Hello there") failures.push("think strip")

  const parts = splitAssistantPayload({
    choices: [
      {
        message: {
          role: "assistant",
          content: "Final answer",
          reasoning_content: "Because reasons",
        },
      },
    ],
    timings: {
      prompt_n: 10,
      predicted_n: 20,
      prompt_ms: 40,
      predicted_ms: 200,
      prompt_per_second: 250,
      predicted_per_second: 62.5,
    },
  })
  if (parts.content !== "Final answer") failures.push("content field")
  if (parts.reasoning !== "Because reasons") failures.push("reasoning_content")
  if (parts.timings?.predictedPerSecond !== 62.5) failures.push("timings")
  const line = formatTimingsLine(parts.timings)
  if (!line.includes("62.5 tok/s") || !line.includes("20 gen")) {
    failures.push(`timings line ${line}`)
  }

  const splitter = createThinkSplitter()
  let streamedContent = ""
  let streamedReasoning = ""
  // "<think>" arrives split across chunks — the partial tag must not leak.
  for (const delta of ["He", "llo <thi", "nk>why", " not</th", "ink> world"]) {
    const out = splitter.push(delta)
    streamedContent += out.content
    streamedReasoning += out.reasoning
    if (streamedContent.includes("<") ) failures.push(`leaked tag: ${streamedContent}`)
  }
  const tail = splitter.flush()
  streamedContent += tail.content
  streamedReasoning += tail.reasoning
  if (streamedContent !== "Hello  world") failures.push(`stream content ${streamedContent}`)
  if (streamedReasoning !== "why not") failures.push(`stream reasoning ${streamedReasoning}`)
  return failures
}
