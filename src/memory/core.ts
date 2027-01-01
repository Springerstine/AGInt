/**
 * Core memory blocks — small, always-in-context notes (Letta/MemGPT). Injected
 * through the deterministic context pack, kept well under the attention budget.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export type CoreBlocks = {
  persona: string
  user: string
  project: string
}

/** Char budget per block so core memory stays a small slice of the context window. */
export const CORE_BLOCK_LIMIT = 1200

export function memoryDir(root: string): string {
  return join(root, "data", "memory")
}

function corePath(root: string): string {
  return join(memoryDir(root), "core.json")
}

function clampBlock(value: unknown): string {
  const text = typeof value === "string" ? value : ""
  return text.length > CORE_BLOCK_LIMIT ? text.slice(0, CORE_BLOCK_LIMIT) : text
}

export function readCoreBlocks(root: string): CoreBlocks {
  const path = corePath(root)
  if (!existsSync(path)) return { persona: "", user: "", project: "" }
  try {
    const data = JSON.parse(readFileSync(path, "utf8")) as Partial<CoreBlocks>
    return {
      persona: clampBlock(data.persona),
      user: clampBlock(data.user),
      project: clampBlock(data.project),
    }
  } catch {
    return { persona: "", user: "", project: "" }
  }
}

export function writeCoreBlock(root: string, block: keyof CoreBlocks, value: string): CoreBlocks {
  const blocks = readCoreBlocks(root)
  blocks[block] = clampBlock(value)
  mkdirSync(memoryDir(root), { recursive: true })
  writeFileSync(corePath(root), JSON.stringify(blocks, null, 2), "utf8")
  return blocks
}

/** Compact text injected into the plan; empty when no blocks are set. */
export function formatCoreBlocks(blocks: CoreBlocks): string {
  const parts: string[] = []
  if (blocks.persona.trim()) parts.push(`persona: ${blocks.persona.trim()}`)
  if (blocks.user.trim()) parts.push(`user: ${blocks.user.trim()}`)
  if (blocks.project.trim()) parts.push(`project: ${blocks.project.trim()}`)
  if (!parts.length) return ""
  return ["AGInt core memory (persistent notes about this user and project):", ...parts].join("\n")
}
