import { createHash } from "node:crypto"
import type { ChatMessage } from "../handoff.ts"
import type { HarnessConfig } from "./types.ts"

const CHARS_PER_TOKEN = 4
export const OBS_PREFIX = "agint_obs_v1"

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN)
}

export function countLines(text: string): number {
  if (!text) return 0
  let lines = text.endsWith("\n") ? 0 : 1
  for (const ch of text) if (ch === "\n") lines += 1
  return lines
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex")
}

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

function completeLineExcerpt(text: string, budgetBytes: number, fromEnd: boolean): string {
  const lines = text.split(/(?<=\n)/)
  const selected: string[] = []
  let selectedBytes = 0
  let index = fromEnd ? lines.length - 1 : 0
  while (index >= 0 && index < lines.length) {
    const line = lines[index]
    if (line === undefined) break
    const lineBytes = Buffer.byteLength(line, "utf8")
    if (selectedBytes + lineBytes > budgetBytes) break
    if (fromEnd) selected.unshift(line)
    else selected.push(line)
    selectedBytes += lineBytes
    index += fromEnd ? -1 : 1
  }
  return selected.join("")
}

export function isPackableRole(role: string): boolean {
  return role === "tool" || role === "function" || role === "assistant" || role === "user"
}

export function alreadyPacked(text: string): boolean {
  return text.includes(OBS_PREFIX) || text.includes("agint_evidence_receipt_v1")
}

export type PackedObservation = {
  id: string
  original: string
  bytes: number
  lines: number
  tokens: number
  placeholder: string
}

export function packObservation(
  text: string,
  role: string,
  config: Pick<HarnessConfig, "largeThresholdBytes" | "excerptBytes" | "fullSends">,
): PackedObservation | null {
  if (alreadyPacked(text)) return null
  const bytes = Buffer.byteLength(text, "utf8")
  if (bytes <= config.largeThresholdBytes) return null
  const id = `obs_${sha256(`${role}\0${text}`).slice(0, 24)}`
  const headBudget = Math.floor(config.excerptBytes / 2)
  const tailBudget = config.excerptBytes - headBudget
  const head = completeLineExcerpt(text, headBudget, false)
  const tail = completeLineExcerpt(text, tailBudget, true)
  const lines = countLines(text)
  const tokens = estimateTokens(text)
  const placeholder = [
    OBS_PREFIX,
    `[large observation replaced after its first ${config.fullSends} Bonsai requests]`,
    `id: ${id}`,
    `role: ${role}`,
    `original_bytes: ${bytes}`,
    `original_lines: ${lines}`,
    `estimated_tokens: ${tokens}`,
    `retrieve: GET /handoff/observations/${id} on the AGInt hub (session auth; archived under .agint/observations/)`,
    `[first complete lines, up to ${headBudget} bytes]`,
    head,
    `[middle omitted; last complete lines, up to ${tailBudget} bytes]`,
    tail,
    `[${bytes} original bytes omitted]`,
  ].join("\n")
  return { id, original: text, bytes, lines, tokens, placeholder }
}

/**
 * ObservationPack (SoL-Pi): keep the first FULL_SENDS large payloads verbatim,
 * then substitute a stable handle + head/tail excerpt. Saves KV traffic on the
 * 4080 Super when multi-turn tool results keep replaying.
 */
export function applyObservationPack(
  messages: ChatMessage[],
  config: HarnessConfig,
  archive: Map<string, string>,
): { messages: ChatMessage[]; packed: number } {
  if (!config.observationPack) return { messages, packed: 0 }

  const seen = new Map<string, number>()
  let packed = 0
  const next = messages.map((msg) => {
    if (!isPackableRole(msg.role)) return msg
    const text = messageText(msg.content)
    if (!text || alreadyPacked(text)) return msg
    const bytes = Buffer.byteLength(text, "utf8")
    if (bytes <= config.largeThresholdBytes) return msg

    const hash = sha256(text)
    const count = (seen.get(hash) ?? 0) + 1
    seen.set(hash, count)
    if (count <= config.fullSends) {
      const obs = packObservation(text, msg.role, config)
      if (obs) archive.set(obs.id, obs.original)
      return msg
    }

    const obs = packObservation(text, msg.role, config)
    if (!obs) return msg
    archive.set(obs.id, obs.original)
    packed += 1
    return { ...msg, content: obs.placeholder }
  })

  return { messages: next, packed }
}
