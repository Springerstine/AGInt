import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { cosineSimilarity, hashEmbed } from "./embed.ts"
import { formatCoreBlocks, readCoreBlocks, writeCoreBlock, CORE_BLOCK_LIMIT } from "./core.ts"
import { insertMemory, readArchival, searchMemory } from "./archival.ts"
import { MEMORY_TOOLS, runMemoryTool } from "./tools.ts"

export function selftestMemory(): string[] {
  const failures: string[] = []

  // Embeddings: identical text is maximally similar; unrelated text less so.
  const a = hashEmbed("home maintenance checklist weekly monthly")
  const b = hashEmbed("home maintenance checklist weekly monthly")
  const c = hashEmbed("the quick brown fox jumps over the lazy dog")
  if (Math.abs(cosineSimilarity(a, b) - 1) > 1e-9) failures.push("self similarity")
  if (cosineSimilarity(a, c) >= cosineSimilarity(a, b)) failures.push("unrelated should score lower")

  const root = mkdtempSync(join(tmpdir(), "agint-memory-"))
  try {
    // Core blocks: write, clamp, format.
    writeCoreBlock(root, "user", "Prefers dark mode and terse answers.")
    writeCoreBlock(root, "project", "Running AGInt on an RTX 4080 Super.")
    const blocks = readCoreBlocks(root)
    if (!blocks.user.includes("dark mode")) failures.push("core user block")
    if (writeCoreBlock(root, "persona", "x".repeat(5000)).persona.length !== CORE_BLOCK_LIMIT) {
      failures.push("core block clamp")
    }
    const formatted = formatCoreBlocks(readCoreBlocks(root))
    if (!formatted.includes("core memory") || !formatted.includes("dark mode")) {
      failures.push("core format")
    }
    if (formatCoreBlocks({ persona: "", user: "", project: "" }) !== "") {
      failures.push("empty core must format empty")
    }

    // Archival insert + semantic-ish recall.
    insertMemory(root, "The user's dog is named Biscuit.", ["pets"])
    insertMemory(root, "Deploy runs from Developer/AGInt, never bonsai-2.", ["deploy", "ops"])
    insertMemory(root, "Bonsai 2 uses PTQ1_0 packing on the 4080 Super.", ["bonsai", "gpu"])
    if (readArchival(root).length !== 3) failures.push("archival count")
  } finally {
    rmSync(root, { recursive: true, force: true })
  }

  const names = MEMORY_TOOLS.map((t) => t.function.name)
  for (const required of ["remember", "recall", "update_core_memory", "list_memory"]) {
    if (!names.includes(required)) failures.push(`missing memory tool ${required}`)
  }

  return failures
}

/** Async slice — recall + tools — exercised via a dedicated async selftest. */
export async function selftestMemoryAsync(): Promise<string[]> {
  const failures: string[] = []
  // Force the offline embedding so selftest never waits on a decision kernel probe.
  const prevEmbed = process.env.AGINT_MEMORY_EMBED
  process.env.AGINT_MEMORY_EMBED = "hash"
  const root = mkdtempSync(join(tmpdir(), "agint-memory-a-"))
  try {
    const saved = await runMemoryTool(root, "remember", {
      text: "The garbage disposal is cleaned with vinegar ice cubes weekly.",
      tags: ["home", "weekly"],
    })
    if (!saved.ok) failures.push("remember tool")
    await runMemoryTool(root, "remember", {
      text: "Gutters are cleaned quarterly after leaf fall.",
      tags: ["home", "quarterly"],
    })

    const recall = await runMemoryTool(root, "recall", { query: "how to clean the disposal" })
    const parsed = JSON.parse(recall.result) as { results?: { text: string }[] }
    if (!parsed.results?.some((r) => r.text.includes("vinegar"))) {
      failures.push(`recall missed the disposal note: ${recall.result}`)
    }

    const list = await runMemoryTool(root, "list_memory", {})
    if (!JSON.parse(list.result).recent?.length) failures.push("list_memory recent")

    const bad = await runMemoryTool(root, "remember", { text: "" })
    if (bad.ok) failures.push("empty remember must fail")

    const search = await searchMemory(root, "leaves gutters", 3)
    if (!search.some((h) => h.text.includes("Gutters"))) failures.push("searchMemory ranking")
  } finally {
    rmSync(root, { recursive: true, force: true })
    if (prevEmbed === undefined) delete process.env.AGINT_MEMORY_EMBED
    else process.env.AGINT_MEMORY_EMBED = prevEmbed
  }
  return failures
}
