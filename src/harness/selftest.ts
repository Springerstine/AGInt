import type { ChatMessage } from "../handoff.ts"
import { decideRoute, mockClassify } from "../handoff.ts"
import { actionFusionGuidance } from "./action-fusion.ts"
import { coalesceSystemMessages, shouldCompact } from "./context-compact.ts"
import { formatReceipt, reduceLogToReceipt } from "./evidence-reducer.ts"
import { applyObservationPack, OBS_PREFIX } from "./observation-pack.ts"
import { prepareHarnessMessages, resolveHarnessConfig } from "./prepare.ts"
import { DEFAULT_HARNESS } from "./types.ts"

function bigLog(lines = 80): string {
  const out: string[] = ["npm test", ""]
  for (let i = 0; i < lines; i++) out.push(`ok ${i} - case`)
  out.push("FAIL src/harness.test.ts")
  out.push("Error: expected packed observations")
  out.push("    at Object.<anonymous> (src/harness.test.ts:12:3)")
  out.push("Tests failed: 1")
  return out.join("\n")
}

export function selftestHarness(): string[] {
  const failures: string[] = []
  const decision = decideRoute(
    mockClassify({ text: "Read AGENTS.md and fix the broken test, then run npm test." }),
    { classifierMode: "mock", model: "mock-classifier" },
    { text: "Read AGENTS.md and fix the broken test, then run npm test." },
  )

  const coalesced = coalesceSystemMessages([
    { role: "system", content: "plan A" },
    { role: "user", content: "hi" },
    { role: "system", content: "plan B" },
    { role: "assistant", content: "yo" },
  ])
  if (
    coalesced.length !== 3 ||
    coalesced[0]?.role !== "system" ||
    coalesced.filter((m) => m.role === "system").length !== 1 ||
    !String(coalesced[0]?.content).includes("plan A") ||
    !String(coalesced[0]?.content).includes("plan B")
  ) {
    failures.push("coalesceSystemMessages must merge into one leading system")
  }

  const fusion = actionFusionGuidance({ ...decision, allowTools: true, task: "tools" })
  if (!fusion?.includes("Action Fusion")) {
    failures.push("action fusion guidance missing")
  }
  if (actionFusionGuidance({ ...decision, allowTools: false, task: "chat" })) {
    failures.push("action fusion should stay off for plain chat")
  }

  const log = bigLog(120)
  const receipt = reduceLogToReceipt(log, true)
  if (!receipt || receipt.status !== "failure" || !receipt.evidence.length) {
    failures.push("evidence reducer missed failure log")
  } else {
    for (const item of receipt.evidence) {
      if (!log.includes(item.quote)) failures.push(`unverified quote: ${item.quote}`)
    }
    const formatted = formatReceipt(receipt)
    if (!formatted.includes("agint_evidence_receipt_v1")) {
      failures.push("receipt prefix missing")
    }
    if (Buffer.byteLength(formatted, "utf8") >= Buffer.byteLength(log, "utf8")) {
      failures.push("receipt not smaller than log")
    }
  }

  const blob = "x".repeat(12_000)
  const msgs: ChatMessage[] = [
    { role: "user", content: "run tests" },
    { role: "tool", content: blob },
    { role: "assistant", content: "retrying" },
    { role: "tool", content: blob },
    { role: "assistant", content: "still failing" },
    { role: "tool", content: blob },
  ]
  const archive = new Map<string, string>()
  const packed = applyObservationPack(msgs, DEFAULT_HARNESS, archive)
  if (packed.packed < 1) failures.push("observation pack should replace after fullSends")
  const lastTool = packed.messages.filter((m) => m.role === "tool").at(-1)
  if (typeof lastTool?.content !== "string" || !lastTool.content.includes(OBS_PREFIX)) {
    failures.push("last large tool result must be a handle")
  }
  if (!archive.size) failures.push("archive empty after pack")

  const longThread: ChatMessage[] = [{ role: "system", content: "plan" }]
  for (let i = 0; i < 20; i++) {
    longThread.push({ role: "user", content: `turn ${i} ${"pad ".repeat(200)}` })
    longThread.push({ role: "assistant", content: `reply ${i} ${"pad ".repeat(200)}` })
  }
  const gate = shouldCompact(longThread, {
    ...DEFAULT_HARNESS,
    contextWindowTokens: 8_192,
    compactAtFraction: 0.4,
    keepRecentMessages: 4,
  })
  if (!gate.compact) failures.push(`online compact should fire (${gate.reason}, tokens=${gate.estimatedTokens})`)

  const prepared = prepareHarnessMessages(
    [
      { role: "user", content: "fix the failing suite" },
      { role: "tool", content: log + "\n" + "y".repeat(14_000) },
      { role: "assistant", content: "looking" },
      { role: "tool", content: log + "\n" + "y".repeat(14_000) },
      { role: "assistant", content: "still" },
      { role: "tool", content: log + "\n" + "y".repeat(14_000) },
      { role: "user", content: `continue ${"pad ".repeat(400)}` },
      { role: "assistant", content: `notes ${"pad ".repeat(400)}` },
      { role: "user", content: `again ${"pad ".repeat(400)}` },
      { role: "assistant", content: `more ${"pad ".repeat(400)}` },
    ],
    { ...decision, allowTools: true, task: "tools" },
    {
      config: {
        contextWindowTokens: 8_192,
        compactAtFraction: 0.35,
        keepRecentMessages: 4,
        largeThresholdBytes: 8_192,
      },
    },
  )
  if (prepared.stats.estimatedTokensAfter >= prepared.stats.estimatedTokensBefore) {
    failures.push(
      `harness should shrink tokens ${prepared.stats.estimatedTokensBefore} → ${prepared.stats.estimatedTokensAfter}`,
    )
  }
  if (!prepared.stats.actionFusionPrompt) failures.push("prepare must attach action fusion")
  if (prepared.stats.observationsPacked < 1 && prepared.stats.evidenceReceipts < 1) {
    failures.push(
      `expected pack or receipt (pack=${prepared.stats.observationsPacked} receipts=${prepared.stats.evidenceReceipts})`,
    )
  }
  const systemCount = prepared.messages.filter((m) => m.role === "system").length
  if (systemCount !== 1 || prepared.messages[0]?.role !== "system") {
    failures.push(
      `Qwen/Bonsai needs exactly one leading system message (got ${systemCount}, first=${prepared.messages[0]?.role})`,
    )
  }
  if (
    typeof prepared.messages[0]?.content === "string" &&
    !prepared.messages[0].content.includes("Action Fusion")
  ) {
    failures.push("coalesced system must include action fusion guidance")
  }
  const off = resolveHarnessConfig({
    actionFusion: false,
    observationPack: false,
    evidenceReducer: false,
    onlineCompact: false,
  })
  if (off.actionFusion || off.observationPack || off.evidenceReducer || off.onlineCompact) {
    failures.push("overrides must disable mechanisms")
  }

  return failures
}
