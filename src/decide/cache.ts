/** Memo cache for identical decide(state, questions) within a short TTL. */

import type { DecideResult } from "./types.ts"

type Entry = { at: number; result: DecideResult }

const store = new Map<string, Entry>()
const DEFAULT_TTL_MS = 8_000
const MAX_ENTRIES = 256

export function cacheKey(questionsHash: string, stateHash: string): string {
  return `${questionsHash}::${stateHash}`
}

export function hashPayload(value: unknown): string {
  // Stable-enough for memo: JSON length + djb2 over the string.
  const text = typeof value === "string" ? value : JSON.stringify(value)
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h) ^ text.charCodeAt(i)
  return `${text.length.toString(36)}_${(h >>> 0).toString(36)}`
}

export function cacheGet(key: string, ttlMs = DEFAULT_TTL_MS): DecideResult | null {
  const hit = store.get(key)
  if (!hit) return null
  if (Date.now() - hit.at > ttlMs) {
    store.delete(key)
    return null
  }
  return { ...hit.result, mode: "cache" }
}

export function cacheSet(key: string, result: DecideResult): void {
  if (store.size >= MAX_ENTRIES) {
    const oldest = store.keys().next().value
    if (oldest) store.delete(oldest)
  }
  store.set(key, { at: Date.now(), result })
}

export function cacheClear(): void {
  store.clear()
}
