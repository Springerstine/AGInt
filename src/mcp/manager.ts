/**
 * MCP manager: connect configured local servers, namespace their tools as
 * `mcp__<server>__<tool>`, advertise them alongside AGInt's own tools, and
 * route calls back — enforcing the per-server allowlist (Cline-style
 * permissioned tools). Local stdio only; nothing reaches the network.
 */

import type { ToolSpec } from "../files/tools.ts"
import { McpClient } from "./client.ts"
import { loadMcpConfig, toolAllowed } from "./config.ts"
import { stdioTransport } from "./stdio.ts"
import type { McpConfig, McpServerConfig, McpToolDef, Transport } from "./types.ts"

export const MCP_PREFIX = "mcp__"

export function namespaceTool(server: string, tool: string): string {
  return `${MCP_PREFIX}${server}__${tool}`
}

export function parseNamespaced(name: string): { server: string; tool: string } | null {
  if (!name.startsWith(MCP_PREFIX)) return null
  const rest = name.slice(MCP_PREFIX.length)
  const sep = rest.indexOf("__")
  if (sep < 0) return null
  return { server: rest.slice(0, sep), tool: rest.slice(sep + 2) }
}

type Connection = {
  name: string
  config: McpServerConfig
  client: McpClient
  tools: McpToolDef[]
}

export class McpManager {
  private connections = new Map<string, Connection>()
  private toolSpecs: ToolSpec[] = []
  private ready = false

  /** Inject a transport for one server (tests / in-process servers). */
  async connectTransport(name: string, config: McpServerConfig, transport: Transport): Promise<void> {
    const client = new McpClient(transport)
    await client.initialize()
    const all = await client.listTools()
    const tools = all.filter((tool) => toolAllowed(config, tool.name))
    this.connections.set(name, { name, config, client, tools })
    this.rebuild()
    this.ready = true
  }

  async connectFromConfig(config: McpConfig): Promise<void> {
    for (const [name, server] of Object.entries(config.servers)) {
      if (server.disabled) continue
      try {
        const transport = stdioTransport(server.command, server.args ?? [], server.env ?? {})
        await this.connectTransport(name, server, transport)
      } catch {
        // A server that will not start is skipped, not fatal.
      }
    }
    this.ready = true
  }

  private rebuild() {
    const specs: ToolSpec[] = []
    for (const conn of this.connections.values()) {
      for (const tool of conn.tools) {
        specs.push({
          type: "function",
          function: {
            name: namespaceTool(conn.name, tool.name),
            description: `[mcp:${conn.name}] ${tool.description ?? tool.name}`,
            parameters:
              tool.inputSchema && typeof tool.inputSchema === "object"
                ? tool.inputSchema
                : { type: "object", properties: {} },
          },
        })
      }
    }
    this.toolSpecs = specs
  }

  isReady(): boolean {
    return this.ready
  }

  advertisedTools(): ToolSpec[] {
    return this.toolSpecs
  }

  toolNames(): Set<string> {
    return new Set(this.toolSpecs.map((spec) => spec.function.name))
  }

  async call(name: string, args: Record<string, unknown>): Promise<{ ok: boolean; result: string }> {
    const parsed = parseNamespaced(name)
    if (!parsed) return { ok: false, result: JSON.stringify({ ok: false, error: "not an MCP tool" }) }
    const conn = this.connections.get(parsed.server)
    if (!conn) return { ok: false, result: JSON.stringify({ ok: false, error: "unknown MCP server" }) }
    if (!toolAllowed(conn.config, parsed.tool)) {
      return { ok: false, result: JSON.stringify({ ok: false, error: "tool not allowed" }) }
    }
    try {
      const text = await conn.client.callTool(parsed.tool, args)
      return { ok: true, result: text }
    } catch (error) {
      return {
        ok: false,
        result: JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }),
      }
    }
  }

  close() {
    for (const conn of this.connections.values()) conn.client.close()
    this.connections.clear()
    this.toolSpecs = []
  }
}

let cached: McpManager | null = null
let readyPromise: Promise<McpManager> | null = null

/** Lazily connect the configured servers once and cache the manager. */
export function ensureMcpManager(root: string): Promise<McpManager> {
  if (cached) return Promise.resolve(cached)
  if (!readyPromise) {
    const manager = new McpManager()
    readyPromise = manager.connectFromConfig(loadMcpConfig(root)).then(() => {
      cached = manager
      return manager
    })
  }
  return readyPromise
}

export function currentMcpManager(): McpManager | null {
  return cached
}

/** Test hook: install a pre-connected manager. */
export function __setMcpManagerForTest(manager: McpManager | null): void {
  cached = manager
  readyPromise = manager ? Promise.resolve(manager) : null
}
