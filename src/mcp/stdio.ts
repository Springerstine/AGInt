/** stdio transport: newline-delimited JSON-RPC over a spawned child process. */

import { spawn, type ChildProcess } from "node:child_process"
import type { JsonRpcMessage, Transport } from "./types.ts"
import { normalizeWindowsSpawn } from "../spawn-win.ts"

export type StdioTransport = Transport & { child: ChildProcess }

export function stdioTransport(
  command: string,
  args: string[] = [],
  env: Record<string, string> = {},
): StdioTransport {
  const win = process.platform === "win32"
  const target = normalizeWindowsSpawn(command, args, win)
  const child = spawn(target.command, target.args, {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, ...env },
    shell: false,
  })
  child.stderr?.on("data", () => {
    /* MCP servers log to stderr; ignore for now */
  })

  let handler: ((message: JsonRpcMessage) => void) | null = null
  let buffer = ""
  child.stdout?.on("data", (chunk: Buffer) => {
    buffer += chunk.toString("utf8")
    let index = buffer.indexOf("\n")
    while (index >= 0) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      if (line) {
        try {
          handler?.(JSON.parse(line) as JsonRpcMessage)
        } catch {
          /* ignore non-JSON log lines */
        }
      }
      index = buffer.indexOf("\n")
    }
  })

  return {
    child,
    send(message) {
      child.stdin?.write(JSON.stringify(message) + "\n")
    },
    onMessage(cb) {
      handler = cb
    },
    close() {
      try {
        child.kill()
      } catch {
        /* already gone */
      }
    },
  }
}

/** A pair of in-memory transports wired to each other (for tests / in-process servers). */
export function linkedTransports(): { client: Transport; server: Transport } {
  let clientHandler: ((m: JsonRpcMessage) => void) | null = null
  let serverHandler: ((m: JsonRpcMessage) => void) | null = null
  const deliver = (handler: ((m: JsonRpcMessage) => void) | null, message: JsonRpcMessage) => {
    // Async delivery so request() has registered its waiter first.
    queueMicrotask(() => handler?.(message))
  }
  return {
    client: {
      send: (message) => deliver(serverHandler, message),
      onMessage: (cb) => {
        clientHandler = cb
      },
      close: () => {},
    },
    server: {
      send: (message) => deliver(clientHandler, message),
      onMessage: (cb) => {
        serverHandler = cb
      },
      close: () => {},
    },
  }
}
