/**
 * Archival memory — append-only, semantically searchable long-term store
 * (Letta archival memory). Recall is on-demand only, to protect the attention
 * budget (Anthropic just-in-time retrieval).
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { cosineSimilarity, embed, hashEmbed } from "./embed.ts"
import { memoryDir } from "./core.ts"

export type MemoryItem = {
  id: string
  text: string
  tags: string[]
  createdAt: string
}

export type MemoryHit = MemoryItem & { score: number }

function archivalPath(root: string): string {
  return join(memoryDir(root), "archival.jsonl")
}

export function readArchival(root: string): MemoryItem[] {
  const path = archivalPath(root)
  if (!existsSync(path)) return []
  const out: MemoryItem[] = []
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      out.push(JSON.parse(trimmed) as MemoryItem)
    } catch {
      /* skip */
    }
  }
  return out
}

/** Append one memory (append-only is safe for concurrent writers). */
export function insertMemory(root: string, text: string, tags: string[] = []): MemoryItem {
  const item: MemoryItem = {
    id: `mem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    text: text.trim(),
    tags: tags.map((t) => String(t).toLowerCase()).filter(Boolean),
    createdAt: new Date().toISOString(),
  }
  mkdirSync(memoryDir(root), { recursive: true })
  appendFileSync(archivalPath(root), JSON.stringify(item) + "\n", "utf8")
  return item
}

function keywordScore(query: string, text: string): number {
  const q = new Set((query.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 1))
  if (!q.size) return 0
  const words = (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 1)
  let hits = 0
  for (const word of words) if (q.has(word)) hits++
  return hits / q.size
}

/**
 * Semantic search with a keyword floor. Uses embeddings for ranking and blends
 * in keyword overlap so exact-term matches still surface when vectors are weak.
 */
export async function searchMemory(
  root: string,
  query: string,
  k = 5,
  tags: string[] = [],
): Promise<MemoryHit[]> {
  const items = readArchival(root).filter(
    (item) => !tags.length || tags.some((t) => item.tags.includes(t.toLowerCase())),
  )
  if (!items.length) return []
  const queryVec = await embed(query)
  const scored: MemoryHit[] = items.map((item) => {
    // Reuse the hash embedding for stored items so scoring never needs the network per item.
    const vec = hashEmbed(item.text)
    const semantic = cosineSimilarity(queryVec.length === vec.length ? queryVec : hashEmbed(query), vec)
    const keyword = keywordScore(query, `${item.text} ${item.tags.join(" ")}`)
    return { ...item, score: semantic * 0.6 + keyword * 0.4 }
  })
  return scored
    .filter((hit) => hit.score > 0.01)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
}

export function selftestArchival(root: string): string[] {
  const failures: string[] = []
  insertMemory(root, "The user prefers dark mode and terse answers.", ["preferences"])
  insertMemory(root, "The home hub runs on port 8080 with decision kernel on 18081.", ["ports", "infra"])
  insertMemory(root, "Bonsai 2 uses PTQ1_0 packing on the RTX 4080 Super.", ["bonsai", "gpu"])
  const items = readArchival(root)
  if (items.length !== 3) failures.push(`archival count ${items.length}`)
  return failures
}
