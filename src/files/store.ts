/** Where agent-created files land, and how the hub serves them back. */

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join, resolve, sep } from "node:path"

export type StoredFile = {
  name: string
  bytes: number
  url: string
  createdAt: string
}

const EXTENSION_TYPES: Record<string, string> = {
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv; charset=utf-8",
  ".pdf": "application/pdf",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".html": "text/html; charset=utf-8",
}

export function filesDir(root: string): string {
  return join(root, "data", "files")
}

/** Strip directories and anything that could escape the output folder. */
export function safeFileName(raw: string, fallbackExt: string): string {
  const base = String(raw ?? "")
    .split(/[\\/]/)
    .pop()!
    .replace(/[^\w.\- ]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+/, "")
    .slice(0, 80)
  const name = base || `agint-${Date.now().toString(36)}`
  return /\.[a-z0-9]{1,5}$/i.test(name) ? name : `${name}${fallbackExt}`
}

function uniquePath(dir: string, name: string): string {
  let candidate = join(dir, name)
  if (!existsSync(candidate)) return candidate
  const dot = name.lastIndexOf(".")
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ""
  for (let i = 2; i < 500; i++) {
    candidate = join(dir, `${stem}-${i}${ext}`)
    if (!existsSync(candidate)) return candidate
  }
  return join(dir, `${stem}-${Date.now().toString(36)}${ext}`)
}

export function saveFile(root: string, name: string, data: Buffer | string): StoredFile {
  const dir = filesDir(root)
  mkdirSync(dir, { recursive: true })
  const path = uniquePath(dir, name)
  writeFileSync(path, data)
  const finalName = path.split(/[\\/]/).pop()!
  return {
    name: finalName,
    bytes: Buffer.isBuffer(data) ? data.length : Buffer.byteLength(data, "utf8"),
    url: `/handoff/files/${encodeURIComponent(finalName)}`,
    createdAt: new Date().toISOString(),
  }
}

export function listFiles(root: string, limit = 50): StoredFile[] {
  const dir = filesDir(root)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .map((name) => {
      const stat = statSync(join(dir, name))
      return {
        name,
        bytes: stat.size,
        url: `/handoff/files/${encodeURIComponent(name)}`,
        createdAt: stat.mtime.toISOString(),
      }
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit)
}

/** Read one stored file, refusing any path that leaves the output folder. */
export function readStoredFile(
  root: string,
  name: string,
): { data: Buffer; contentType: string; name: string } | null {
  const dir = resolve(filesDir(root))
  const target = resolve(join(dir, name.split(/[\\/]/).pop() ?? ""))
  if (!target.startsWith(dir + sep) && target !== dir) return null
  if (!existsSync(target) || !statSync(target).isFile()) return null
  const ext = target.slice(target.lastIndexOf(".")).toLowerCase()
  return {
    data: readFileSync(target),
    contentType: EXTENSION_TYPES[ext] ?? "application/octet-stream",
    name: target.split(/[\\/]/).pop()!,
  }
}
