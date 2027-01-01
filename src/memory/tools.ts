/**
 * Memory tools AGInt exposes to Bonsai: write durable notes and recall them on
 * demand. Mirrors Letta's remember / archival_memory_search.
 */

import type { ToolSpec } from "../files/tools.ts"
import { readCoreBlocks, writeCoreBlock, type CoreBlocks } from "./core.ts"
import { insertMemory, readArchival, searchMemory } from "./archival.ts"

export const MEMORY_TOOLS: ToolSpec[] = [
  {
    type: "function",
    function: {
      name: "remember",
      description:
        "Save a durable note to long-term memory (facts, user preferences, project details) so it can be recalled in a later chat. Use for things worth keeping beyond this conversation.",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: "The fact or note to remember." },
          tags: { type: "array", items: { type: "string" }, description: "Optional tags." },
        },
        required: ["text"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "recall",
      description:
        "Search long-term memory for relevant notes before answering. Returns the closest matches by meaning.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "What to search memory for." },
          k: { type: "number", description: "How many results (default 5)." },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "update_core_memory",
      description:
        "Update an always-in-context core memory block: 'persona' (how AGInt should act), 'user' (who the user is and their preferences), or 'project' (what they are working on).",
      parameters: {
        type: "object",
        properties: {
          block: { type: "string", enum: ["persona", "user", "project"] },
          value: { type: "string" },
        },
        required: ["block", "value"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_memory",
      description: "List core memory blocks and recent long-term notes.",
      parameters: { type: "object", properties: {} },
    },
  },
]

export const MEMORY_TOOL_NAMES = new Set(MEMORY_TOOLS.map((tool) => tool.function.name))

export type MemoryToolOutcome = { name: string; ok: boolean; result: string }

export async function runMemoryTool(
  root: string,
  name: string,
  args: Record<string, unknown>,
): Promise<MemoryToolOutcome> {
  try {
    if (name === "remember") {
      const text = String(args.text ?? "").trim()
      if (!text) throw new Error("text is required")
      const tags = Array.isArray(args.tags) ? args.tags.map(String) : []
      const item = insertMemory(root, text, tags)
      return {
        name,
        ok: true,
        result: JSON.stringify({ ok: true, saved: item.id, note: "Remembered." }),
      }
    }
    if (name === "recall") {
      const query = String(args.query ?? "").trim()
      const k = typeof args.k === "number" ? Math.max(1, Math.min(20, args.k)) : 5
      const hits = await searchMemory(root, query, k)
      return {
        name,
        ok: true,
        result: JSON.stringify({
          ok: true,
          results: hits.map((h) => ({ text: h.text, tags: h.tags, score: Number(h.score.toFixed(3)) })),
        }),
      }
    }
    if (name === "update_core_memory") {
      const block = String(args.block ?? "") as keyof CoreBlocks
      if (!["persona", "user", "project"].includes(block)) throw new Error("unknown block")
      const blocks = writeCoreBlock(root, block, String(args.value ?? ""))
      return { name, ok: true, result: JSON.stringify({ ok: true, blocks }) }
    }
    if (name === "list_memory") {
      const blocks = readCoreBlocks(root)
      const recent = readArchival(root)
        .slice(-10)
        .map((item) => ({ text: item.text, tags: item.tags }))
      return { name, ok: true, result: JSON.stringify({ ok: true, core: blocks, recent }) }
    }
    throw new Error(`unknown memory tool ${name}`)
  } catch (error) {
    return {
      name,
      ok: false,
      result: JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }),
    }
  }
}
