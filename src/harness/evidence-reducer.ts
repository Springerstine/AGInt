import { createHash } from "node:crypto"
import type { ChatMessage } from "../handoff.ts"
import type { HarnessConfig } from "./types.ts"
import { alreadyPacked, countLines, estimateTokens } from "./observation-pack.ts"

export const RECEIPT_PREFIX = "agint_evidence_receipt_v1"
const MAX_EVIDENCE = 8
const MAX_QUOTE = 240

const FAILURE_LINE =
  /\b(error|fatal|failed|failure|exception|traceback|panic|assert|undefined reference|segmentation fault|EADDRINUSE|ENOENT)\b/i
const WARNING_LINE = /\b(warn(ing)?|deprecated|caution)\b/i
const TARGET_LINE = /\b(FAIL|FAILED|✗|✖|●|tests? failed|Build FAILED)\b/

function sha256(text: string): string {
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

function looksLikeLog(text: string): boolean {
  const lines = countLines(text)
  if (lines < 40) return false
  const hits =
    (text.match(/\n/g)?.length ?? 0) > 30 &&
    (FAILURE_LINE.test(text) || TARGET_LINE.test(text) || /npm err|pytest|cargo test|tsc |oxlint/i.test(text))
  return hits
}

export type EvidenceKind = "fatal" | "failure" | "warning" | "target" | "summary"

export type EvidenceItem = {
  kind: EvidenceKind
  quote: string
  line?: number
}

export type EvidenceReceipt = {
  status: "success" | "failure"
  uncertain: boolean
  sourceSha256: string
  sourceBytes: number
  sourceLines: number
  evidence: EvidenceItem[]
}

/**
 * Evidence-Preserving Reducer (SoL-Pi): compress long diagnostic logs into a
 * receipt whose every quote appears byte-for-byte in the archive. Fail closed —
 * if we cannot verify quotes, leave the original message untouched.
 *
 * AGInt uses a deterministic extractor (no second GPU model) so the 4080 Super
 * stays on Bonsai 2. decision kernel cannot emit free-text receipts.
 */
export function reduceLogToReceipt(text: string, isError = false): EvidenceReceipt | null {
  if (alreadyPacked(text) || text.includes(RECEIPT_PREFIX)) return null
  if (!looksLikeLog(text)) return null

  const lines = text.split("\n")
  const evidence: EvidenceItem[] = []
  const seen = new Set<string>()

  const push = (kind: EvidenceKind, quote: string, line: number) => {
    const trimmed = quote.length > MAX_QUOTE ? quote.slice(0, MAX_QUOTE) : quote
    if (!trimmed.trim() || seen.has(trimmed)) return
    if (!text.includes(trimmed)) return
    seen.add(trimmed)
    evidence.push({ kind, quote: trimmed, line })
  }

  for (let i = 0; i < lines.length && evidence.length < MAX_EVIDENCE; i++) {
    const line = lines[i] ?? ""
    if (TARGET_LINE.test(line) || /\bfatal\b/i.test(line)) push("fatal", line, i + 1)
    else if (FAILURE_LINE.test(line)) push("failure", line, i + 1)
    else if (WARNING_LINE.test(line) && evidence.length < 3) push("warning", line, i + 1)
  }

  if (evidence.length === 0) {
    const head = (lines[0] ?? "").slice(0, MAX_QUOTE)
    const tail = (lines[lines.length - 1] ?? "").slice(0, MAX_QUOTE)
    if (head && text.includes(head)) evidence.push({ kind: "summary", quote: head, line: 1 })
    if (tail && tail !== head && text.includes(tail)) {
      evidence.push({ kind: "summary", quote: tail, line: lines.length })
    }
  }

  if (evidence.length === 0) return null
  for (const item of evidence) {
    if (!text.includes(item.quote)) return null
  }

  const failed = isError || evidence.some((e) => e.kind === "fatal" || e.kind === "failure")
  return {
    status: failed ? "failure" : "success",
    uncertain: evidence.every((e) => e.kind === "summary" || e.kind === "warning"),
    sourceSha256: sha256(text),
    sourceBytes: Buffer.byteLength(text, "utf8"),
    sourceLines: countLines(text),
    evidence,
  }
}

export function formatReceipt(receipt: EvidenceReceipt): string {
  const lines = [
    RECEIPT_PREFIX,
    `status: ${receipt.status}`,
    `uncertain: ${receipt.uncertain}`,
    `source_sha256: ${receipt.sourceSha256}`,
    `source_bytes: ${receipt.sourceBytes}`,
    `source_lines: ${receipt.sourceLines}`,
    `estimated_tokens_saved: ${Math.max(0, estimateTokens("x".repeat(receipt.sourceBytes)) - 80)}`,
    "evidence:",
  ]
  for (const item of receipt.evidence) {
    const loc = item.line ? ` L${item.line}` : ""
    lines.push(`- [${item.kind}]${loc} ${JSON.stringify(item.quote)}`)
  }
  lines.push("rule: every quote above appears verbatim in the archived log; do not invent failures.")
  return lines.join("\n")
}

export function applyEvidenceReducer(
  messages: ChatMessage[],
  config: HarnessConfig,
): { messages: ChatMessage[]; receipts: number } {
  if (!config.evidenceReducer) return { messages, receipts: 0 }

  let receipts = 0
  const next = messages.map((msg) => {
    if (msg.role === "system") return msg
    const text = messageText(msg.content)
    if (!text) return msg
    const bytes = Buffer.byteLength(text, "utf8")
    if (bytes <= config.largeThresholdBytes) return msg
    const isError = /\bis_error\s*[:=]\s*true\b/i.test(text) || msg.role === "tool"
    const receipt = reduceLogToReceipt(text, isError && FAILURE_LINE.test(text))
    if (!receipt) return msg
    // Only replace when the receipt is substantially smaller.
    const formatted = formatReceipt(receipt)
    if (Buffer.byteLength(formatted, "utf8") >= bytes * 0.6) return msg
    receipts += 1
    return { ...msg, content: formatted }
  })

  return { messages: next, receipts }
}
