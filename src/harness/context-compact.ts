import type { ChatMessage } from "../handoff.ts"
import type { HarnessConfig } from "./types.ts"
import { estimateTokens } from "./observation-pack.ts"

function messageText(content: ChatMessage["content"]): string {
  if (!content) return ""
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  return content
    .map((part) => {
      if (part && typeof part === "object" && "text" in part && typeof part.text === "string") {
        return part.text
      }
      return ""
    })
    .filter(Boolean)
    .join("\n")
}

export function estimateMessageTokens(messages: ChatMessage[]): number {
  let total = 0
  for (const msg of messages) {
    total += estimateTokens(`${msg.role}: ${messageText(msg.content)}`) + 4
  }
  return total
}

/**
 * Qwen / Ternary-Bonsai chat templates allow only one system message, and it
 * must be messages[0]. AGInt plan + Action Fusion + Online Compact used to
 * emit several `role: system` rows and llama-server raised:
 * "System message must be at the beginning."
 */
export function coalesceSystemMessages(messages: ChatMessage[]): ChatMessage[] {
  const systems = messages.filter((m) => m.role === "system")
  if (!systems.length) return messages
  const rest = messages.filter((m) => m.role !== "system")
  if (systems.length === 1 && messages[0]?.role === "system") return messages
  const content = systems
    .map((m) => messageText(m.content).trim())
    .filter(Boolean)
    .join("\n\n")
  return [{ role: "system", content }, ...rest]
}

export type CompactDecision = {
  compact: boolean
  reason: "economic" | "window_protection" | "below_threshold" | "disabled" | "too_short"
  estimatedTokens: number
  threshold: number
}

/**
 * Online Context Compact (SoL-Pi), adapted for local KV:
 * compact when estimated tokens exceed compactAtFraction of BONSAI_CTX.
 * Keeps system messages + the most recent turns; collapses the middle into
 * an evidence card so Bonsai does not re-read finished work.
 */
export function shouldCompact(
  messages: ChatMessage[],
  config: HarnessConfig,
): CompactDecision {
  if (!config.onlineCompact) {
    return {
      compact: false,
      reason: "disabled",
      estimatedTokens: estimateMessageTokens(messages),
      threshold: 0,
    }
  }
  const estimatedTokens = estimateMessageTokens(messages)
  const threshold = Math.floor(config.contextWindowTokens * config.compactAtFraction)
  const nonSystem = messages.filter((m) => m.role !== "system").length
  if (nonSystem <= config.keepRecentMessages + 2) {
    return { compact: false, reason: "too_short", estimatedTokens, threshold }
  }
  if (estimatedTokens >= Math.floor(config.contextWindowTokens * 0.85)) {
    return { compact: true, reason: "window_protection", estimatedTokens, threshold }
  }
  if (estimatedTokens >= threshold) {
    return { compact: true, reason: "economic", estimatedTokens, threshold }
  }
  return { compact: false, reason: "below_threshold", estimatedTokens, threshold }
}

function summarizeMiddle(messages: ChatMessage[]): string {
  const lines = [
    "agint_context_compact_v1",
    "Earlier turns were compacted by AGInt (Online Context Compact / SoL-Pi).",
    "Verified facts and open work only — do not re-ask completed questions.",
  ]
  for (const msg of messages) {
    const text = messageText(msg.content).trim()
    if (!text) continue
    const snippet = text.length > 180 ? `${text.slice(0, 180)}…` : text
    lines.push(`- [${msg.role}] ${snippet.replace(/\s+/g, " ")}`)
  }
  return lines.join("\n")
}

export function applyOnlineCompact(
  messages: ChatMessage[],
  config: HarnessConfig,
): { messages: ChatMessage[]; compacted: number; decision: CompactDecision } {
  const decision = shouldCompact(messages, config)
  if (!decision.compact) {
    return { messages, compacted: 0, decision }
  }

  const system = messages.filter((m) => m.role === "system")
  const rest = messages.filter((m) => m.role !== "system")
  const keep = Math.max(2, config.keepRecentMessages)
  if (rest.length <= keep) {
    return {
      messages,
      compacted: 0,
      decision: { ...decision, compact: false, reason: "too_short" },
    }
  }

  const middle = rest.slice(0, rest.length - keep)
  const recent = rest.slice(rest.length - keep)
  const card: ChatMessage = {
    role: "system",
    content: summarizeMiddle(middle),
  }
  return {
    messages: [...system, card, ...recent],
    compacted: middle.length,
    decision,
  }
}
