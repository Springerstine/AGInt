import { PACKINGS } from "./data"
import type { PlannerSettings } from "./planner"

export const VRAM_GB = 16
export const OVERHEAD_GB = 1.2
export const MMPROJ_GB = 0.63
export const DRAFTER_GB = 0.6
export const DISPLAY_RESERVE_GB = 0.6
export const KV_FP16_KIB = 64
export const KV_Q4_KIB = 18

export type VramEstimate = {
  weights: number
  vision: number
  overhead: number
  kv: number
  drafter: number
  desktop: number
  total: number
  usable: number
  headroom: number
  maxCtx: number
  status: "ok" | "tight" | "over"
}

export function formatGb(n: number) {
  return `${n.toFixed(2)} GB`
}

export function estimateVram(settings: PlannerSettings): VramEstimate {
  const weights = PACKINGS[settings.packing].gb
  const vision = settings.mmproj === "gpu" ? MMPROJ_GB : 0
  const kib = settings.kv4 ? KV_Q4_KIB : KV_FP16_KIB
  const kvPerTokenGb = kib / 1024 / 1024
  const kv = kvPerTokenGb * settings.ctx
  const drafter = settings.speculative ? DRAFTER_GB : 0
  const desktop = settings.displayReserve ? DISPLAY_RESERVE_GB : 0
  const overhead = OVERHEAD_GB
  const total = weights + vision + overhead + kv + drafter + desktop
  const usable = VRAM_GB - desktop
  const headroom = VRAM_GB - total
  const leftover = Math.max(0, usable - weights - vision - overhead - drafter)
  const maxCtx = Math.min(262144, Math.floor((leftover * 1024 * 1024) / kib))
  const status: VramEstimate["status"] =
    headroom < 0.4 ? "over" : headroom < 1.5 ? "tight" : "ok"
  return {
    weights,
    vision,
    overhead,
    kv,
    drafter,
    desktop,
    total,
    usable,
    headroom,
    maxCtx,
    status,
  }
}
