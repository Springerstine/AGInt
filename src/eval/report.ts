/** Format eval reports and persist them under logs/eval/. */

import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { RoutingReport } from "./runner.ts"

export function formatRoutingReport(report: RoutingReport): string {
  const lines = [
    "# AGInt routing eval",
    "",
    `accuracy: ${(report.accuracy * 100).toFixed(1)}% (${report.passed}/${report.total})`,
    "",
  ]
  for (const result of report.results) {
    const mark = result.ok ? "PASS" : "FAIL"
    lines.push(`- ${mark} ${result.id}${result.ok ? "" : ` — ${result.mismatches.join(", ")}`}`)
  }
  return lines.join("\n") + "\n"
}

export function evalLogDir(root: string): string {
  return join(root, "logs", "eval")
}

export function writeEvalReport(root: string, name: string, content: string): string {
  const dir = evalLogDir(root)
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const path = join(dir, `${name}-${stamp}.md`)
  writeFileSync(path, content, "utf8")
  return path
}
