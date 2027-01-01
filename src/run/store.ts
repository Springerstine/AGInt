/** Persist run records under data/runs/ as durable, resumable state. */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { RunRecord, RunSummary } from "./types.ts"

export function runsDir(root: string): string {
  return join(root, "data", "runs")
}

export function newRunId(): string {
  return `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function saveRun(root: string, run: RunRecord): void {
  const dir = runsDir(root)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `${run.id}.json`), JSON.stringify(run, null, 2), "utf8")
}

export function loadRun(root: string, id: string): RunRecord | null {
  const safe = id.replace(/[^\w.-]/g, "")
  const path = join(runsDir(root), `${safe}.json`)
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, "utf8")) as RunRecord
  } catch {
    return null
  }
}

export function summarize(run: RunRecord): RunSummary {
  return {
    id: run.id,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
    status: run.status,
    task: run.task,
    handler: run.handler,
    toolCalls: run.toolCalls.length,
    finishReason: run.finishReason,
  }
}

export function listRuns(root: string, limit = 50): RunSummary[] {
  const dir = runsDir(root)
  if (!existsSync(dir)) return []
  const summaries: RunSummary[] = []
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".json")) continue
    try {
      const run = JSON.parse(readFileSync(join(dir, name), "utf8")) as RunRecord
      summaries.push(summarize(run))
    } catch {
      /* skip unreadable */
    }
  }
  return summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit)
}
