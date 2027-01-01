/**
 * `npm run mcp:server` — expose AGInt's file + memory tools over MCP stdio so
 * Cline / Cursor / another AGInt can reuse them. Reads JSON-RPC on stdin,
 * writes newline-delimited responses on stdout.
 */

import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { loadDotEnv } from "./load-env.ts"
import { handleMcpRequest } from "./mcp/index.ts"
import type { JsonRpcRequest } from "./mcp/types.ts"

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, "..")
loadDotEnv(root)

let buffer = ""
process.stdin.setEncoding("utf8")
process.stdin.on("data", (chunk: string) => {
  buffer += chunk
  let index = buffer.indexOf("\n")
  while (index >= 0) {
    const line = buffer.slice(0, index).trim()
    buffer = buffer.slice(index + 1)
    if (line) {
      try {
        const message = JSON.parse(line) as JsonRpcRequest
        if (message.id !== undefined && message.method) {
          void handleMcpRequest(root, message).then((response) => {
            if (response) process.stdout.write(JSON.stringify(response) + "\n")
          })
        }
      } catch {
        /* ignore non-JSON line */
      }
    }
    index = buffer.indexOf("\n")
  }
})

process.stdin.resume()
