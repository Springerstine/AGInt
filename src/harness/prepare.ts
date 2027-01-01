import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { ChatMessage, RouteDecision } from "../handoff.ts"
import { actionFusionGuidance } from "./action-fusion.ts"
import {
  applyOnlineCompact,
  coalesceSystemMessages,
  estimateMessageTokens,
} from "./context-compact.ts"
import { applyEvidenceReducer } from "./evidence-reducer.ts"
import { applyObservationPack } from "./observation-pack.ts"
import {
  DEFAULT_HARNESS,
  emptyHarnessStats,
  type HarnessConfig,
  type HarnessStats,
} from "./types.ts"

export type PrepareResult = {
  messages: ChatMessage[]
  stats: HarnessStats
  config: HarnessConfig
}

function envFlag(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase()
  if (raw === undefined || raw === "") return fallback
  if (raw === "0" || raw === "false" || raw === "off" || raw === "no") return false
  if (raw === "1" || raw === "true" || raw === "on" || raw === "yes") return true
  return fallback
}

function envInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
}

/** Resolve harness knobs from env. HARNESS_SOL_PI=0 disables the whole pack. */
export function resolveHarnessConfig(overrides: Partial<HarnessConfig> = {}): HarnessConfig {
  const master = envFlag("HARNESS_SOL_PI", true)
  const ctx = envInt("BONSAI_CTX", DEFAULT_HARNESS.contextWindowTokens)
  const base: HarnessConfig = {
    ...DEFAULT_HARNESS,
    contextWindowTokens: ctx,
    actionFusion: master && envFlag("HARNESS_ACTION_FUSION", DEFAULT_HARNESS.actionFusion),
    observationPack: master && envFlag("HARNESS_OBSERVATION_PACK", DEFAULT_HARNESS.observationPack),
    evidenceReducer:
      master && envFlag("HARNESS_EVIDENCE_REDUCER", DEFAULT_HARNESS.evidenceReducer),
    onlineCompact: master && envFlag("HARNESS_ONLINE_COMPACT", DEFAULT_HARNESS.onlineCompact),
    largeThresholdBytes: envInt("HARNESS_LARGE_BYTES", DEFAULT_HARNESS.largeThresholdBytes),
    fullSends: envInt("HARNESS_FULL_SENDS", DEFAULT_HARNESS.fullSends),
    excerptBytes: envInt("HARNESS_EXCERPT_BYTES", DEFAULT_HARNESS.excerptBytes),
    compactAtFraction: (() => {
      const raw = process.env.HARNESS_COMPACT_FRACTION?.trim()
      if (!raw) return DEFAULT_HARNESS.compactAtFraction
      const n = Number(raw)
      return Number.isFinite(n) && n > 0 && n < 1 ? n : DEFAULT_HARNESS.compactAtFraction
    })(),
    keepRecentMessages: envInt("HARNESS_KEEP_RECENT", DEFAULT_HARNESS.keepRecentMessages),
  }
  return { ...base, ...overrides }
}

function persistArchive(archive: Map<string, string>, root?: string) {
  if (!archive.size || !root) return
  const dir = join(root, ".agint", "observations")
  mkdirSync(dir, { recursive: true })
  for (const [id, body] of archive) {
    writeFileSync(join(dir, `${id}.txt`), body, "utf8")
  }
}

/**
 * Run SoL-Pi's four surviving mechanisms on the messages about to hit Bonsai.
 * Order: Evidence reducer → ObservationPack → Online Compact → Action Fusion prompt.
 */
export function prepareHarnessMessages(
  messages: ChatMessage[],
  decision: RouteDecision,
  opts: {
    config?: Partial<HarnessConfig>
    archiveRoot?: string
  } = {},
): PrepareResult {
  const config = resolveHarnessConfig(opts.config)
  const stats = emptyHarnessStats()
  stats.estimatedTokensBefore = estimateMessageTokens(messages)

  let next = messages

  const reduced = applyEvidenceReducer(next, config)
  next = reduced.messages
  stats.evidenceReceipts = reduced.receipts

  const archive = new Map<string, string>()
  const packed = applyObservationPack(next, config, archive)
  next = packed.messages
  stats.observationsPacked = packed.packed
  persistArchive(archive, opts.archiveRoot)

  const compacted = applyOnlineCompact(next, config)
  next = compacted.messages
  stats.messagesCompacted = compacted.compacted

  if (config.actionFusion) {
    const guidance = actionFusionGuidance(decision)
    if (guidance) {
      stats.actionFusionPrompt = true
      const fusionMsg: ChatMessage = { role: "system", content: guidance }
      const systems = next.filter((m) => m.role === "system")
      const rest = next.filter((m) => m.role !== "system")
      next = systems.length ? [...systems, fusionMsg, ...rest] : [fusionMsg, ...rest]
    }
  }

  // Bonsai/Qwen Jinja: only messages[0] may be system — merge plan/fusion/compact.
  next = coalesceSystemMessages(next)

  stats.estimatedTokensAfter = estimateMessageTokens(next)
  return { messages: next, stats, config }
}
