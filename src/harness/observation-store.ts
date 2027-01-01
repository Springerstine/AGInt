/** Session-auth observation archive for SoL-Pi ObservationPack recall. */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export function observationsDir(root: string) {
  return join(root, ".agint", "observations")
}

export function ensureObservationsDir(root: string) {
  const dir = observationsDir(root)
  mkdirSync(dir, { recursive: true })
  return dir
}

export function writeObservation(root: string, id: string, text: string) {
  const safe = id.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 80)
  if (!safe) return
  const dir = ensureObservationsDir(root)
  writeFileSync(join(dir, `${safe}.txt`), text, "utf8")
}

export function readObservation(root: string, id: string): string | null {
  const safe = id.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 80)
  if (!safe) return null
  const path = join(observationsDir(root), `${safe}.txt`)
  if (!existsSync(path)) return null
  return readFileSync(path, "utf8")
}

export function listObservationIds(root: string): string[] {
  const dir = observationsDir(root)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith(".txt"))
    .map((name) => name.replace(/\.txt$/, ""))
    .slice(0, 200)
}
