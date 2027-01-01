/** SoL-Pi-inspired harness knobs for AGInt's generation path. */

export type HarnessConfig = {
  /** Fuse edit-then-validate guidance into tools-route system plans. Default true. */
  actionFusion: boolean
  /** Replace oversized tool/log blobs after FULL_SENDS with stable handles. Default true. */
  observationPack: boolean
  /** Deterministic evidence receipts for long build/test logs. Default true. */
  evidenceReducer: boolean
  /** Compact older turns when estimated tokens approach the context window. Default true. */
  onlineCompact: boolean
  /** Bytes before ObservationPack / Evidence-Preserving Reducer engage. */
  largeThresholdBytes: number
  /** Provider turns that still carry the full large payload. */
  fullSends: number
  /** Placeholder head+tail budget in bytes. */
  excerptBytes: number
  /** Context window used for the online-compact cost gate (tokens). */
  contextWindowTokens: number
  /** Compact when estimated tokens exceed this fraction of the window. */
  compactAtFraction: number
  /** Keep this many most-recent non-system messages after compaction. */
  keepRecentMessages: number
}

export const DEFAULT_HARNESS: HarnessConfig = {
  actionFusion: true,
  observationPack: true,
  evidenceReducer: true,
  onlineCompact: true,
  largeThresholdBytes: 10 * 1024,
  fullSends: 2,
  excerptBytes: 1024,
  contextWindowTokens: 32_768,
  compactAtFraction: 0.55,
  keepRecentMessages: 8,
}

export type HarnessStats = {
  actionFusionPrompt: boolean
  observationsPacked: number
  evidenceReceipts: number
  messagesCompacted: number
  estimatedTokensBefore: number
  estimatedTokensAfter: number
}

export function emptyHarnessStats(): HarnessStats {
  return {
    actionFusionPrompt: false,
    observationsPacked: 0,
    evidenceReceipts: 0,
    messagesCompacted: 0,
    estimatedTokensBefore: 0,
    estimatedTokensAfter: 0,
  }
}
