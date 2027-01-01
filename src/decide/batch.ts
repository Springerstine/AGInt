/** Bounded-concurrency batch decide for multi-row triage. */

import { decide, type DecideOpts } from "./client.ts"
import type { DecideResult, DecideState, QuestionPack } from "./types.ts"

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, items.length || 1)) }, async () => {
    while (true) {
      const i = next++
      if (i >= items.length) return
      out[i] = await fn(items[i]!, i)
    }
  })
  await Promise.all(workers)
  return out
}

export type DecideManyOpts = DecideOpts & {
  /** Max parallel decision kernel POSTs (default 4). */
  concurrency?: number
}

/** Run the same question pack over many states with bounded concurrency. */
export async function decideMany(
  states: DecideState[],
  questions: QuestionPack,
  opts: DecideManyOpts = {},
): Promise<DecideResult[]> {
  const concurrency = Math.max(1, Math.min(opts.concurrency ?? 4, 16))
  if (!states.length) return []
  return mapPool(states, concurrency, (state) => decide(state, questions, opts))
}
