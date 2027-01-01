import { createReadStream, existsSync, statSync } from "node:fs"
import type { IncomingMessage, ServerResponse } from "node:http"
import { extname, join, normalize, relative, resolve, sep } from "node:path"

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".map": "application/json",
}

export function safeStaticFile(root: string, urlPath: string) {
  const decoded = decodeURIComponent(urlPath.split("?")[0] ?? "/")
  const rel = decoded.replace(/^\/+/, "")
  const candidate = resolve(root, rel)
  const relBack = relative(root, candidate)
  if (relBack.startsWith("..") || relBack.startsWith(`..${sep}`)) return null
  return candidate
}

function sendFile(res: ServerResponse, file: string) {
  const type = MIME[extname(file).toLowerCase()] ?? "application/octet-stream"
  res.statusCode = 200
  res.setHeader("content-type", type)
  res.setHeader("cache-control", "no-cache")
  createReadStream(file).pipe(res)
}

/** Serve the built hub SPA. Returns false if the request is not a static GET/HEAD. */
export function serveConsole(
  dist: string,
  req: IncomingMessage,
  res: ServerResponse,
): boolean {
  if ((req.method ?? "GET") !== "GET" && (req.method ?? "") !== "HEAD") return false
  const urlPath = req.url?.split("?")[0] ?? "/"
  if (urlPath.startsWith("/handoff")) return false
  if (urlPath.startsWith("/v1/")) return false
  if (urlPath === "/completion" || urlPath === "/health") return false
  const index = join(dist, "index.html")
  if (!existsSync(index)) {
    return false
  }
  if (urlPath === "/" || urlPath === "/index.html") {
    sendFile(res, index)
    return true
  }
  const file = safeStaticFile(dist, urlPath)
  if (file && existsSync(file) && statSync(file).isFile()) {
    sendFile(res, file)
    return true
  }
  // SPA fallback for hash routes — only for browser navigations, not API-looking paths.
  if (urlPath.includes(".")) return false
  sendFile(res, index)
  return true
}

export function selftestStaticFiles(): string[] {
  const failures: string[] = []
  const escaped = safeStaticFile("/tmp/dist", "/../etc/passwd")
  if (escaped && normalize(escaped).includes(`${sep}etc${sep}passwd`)) {
    failures.push(`path escape ${escaped}`)
  }
  if (safeStaticFile("/tmp/dist", "/assets/index.js") == null) {
    failures.push("safe asset path rejected")
  }
  return failures
}
