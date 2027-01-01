/** JSON-RPC client over an abstract transport — used for MCP stdio servers. */

import type {
  JsonRpcMessage,
  JsonRpcResponse,
  McpToolDef,
  Transport,
} from "./types.ts"

export class McpClient {
  private transport: Transport
  private nextId = 1
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (reason: Error) => void }
  >()
  private initialized = false

  constructor(transport: Transport) {
    this.transport = transport
    this.transport.onMessage((message) => this.handle(message))
  }

  private handle(message: JsonRpcMessage) {
    if (!("id" in message) || message.id === undefined) return
    const id = message.id as number
    const waiter = this.pending.get(id)
    if (!waiter) return
    this.pending.delete(id)
    const response = message as JsonRpcResponse
    if (response.error) waiter.reject(new Error(response.error.message))
    else waiter.resolve(response.result)
  }

  request(method: string, params?: unknown, timeoutMs = 4000): Promise<unknown> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`MCP ${method} timed out`))
      }, timeoutMs)
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        reject: (reason) => {
          clearTimeout(timer)
          reject(reason)
        },
      })
      this.transport.send({ jsonrpc: "2.0", id, method, params })
    })
  }

  async initialize(): Promise<void> {
    if (this.initialized) return
    await this.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "agint", version: "1.0.0" },
    })
    this.transport.send({ jsonrpc: "2.0", method: "notifications/initialized" })
    this.initialized = true
  }

  async listTools(): Promise<McpToolDef[]> {
    const result = (await this.request("tools/list")) as { tools?: McpToolDef[] }
    return Array.isArray(result?.tools) ? result.tools : []
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<string> {
    const result = (await this.request("tools/call", { name, arguments: args })) as {
      content?: { type: string; text?: string }[]
      isError?: boolean
    }
    const text = (result?.content ?? [])
      .map((part) => (part.type === "text" ? (part.text ?? "") : ""))
      .join("")
    if (result?.isError) throw new Error(text || "MCP tool error")
    return text
  }

  close() {
    for (const waiter of this.pending.values()) waiter.reject(new Error("MCP client closed"))
    this.pending.clear()
    this.transport.close()
  }
}
