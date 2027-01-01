/**
 * Serve AGInt's own file + memory tools over MCP so other clients (Cline,
 * Cursor, another AGInt) can reuse them. Transport-agnostic handler plus a
 * stdio entrypoint.
 */

import { FILE_TOOLS, runFileTool, type ToolSpec } from "../files/tools.ts"
import { MEMORY_TOOLS, runMemoryTool } from "../memory/index.ts"
import type { JsonRpcMessage, JsonRpcRequest, Transport } from "./types.ts"

function toMcpTools(specs: ToolSpec[]): { name: string; description: string; inputSchema: unknown }[] {
  return specs.map((spec) => ({
    name: spec.function.name,
    description: spec.function.description,
    inputSchema: spec.function.parameters,
  }))
}

/** Handle one JSON-RPC request against AGInt's tools; returns the response (or null for notifications). */
export async function handleMcpRequest(
  root: string,
  request: JsonRpcRequest,
): Promise<JsonRpcMessage | null> {
  const reply = (result: unknown): JsonRpcMessage => ({ jsonrpc: "2.0", id: request.id, result })
  switch (request.method) {
    case "initialize":
      return reply({
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "agint", version: "1.0.0" },
      })
    case "tools/list":
      return reply({ tools: toMcpTools([...FILE_TOOLS, ...MEMORY_TOOLS]) })
    case "tools/call": {
      const params = (request.params ?? {}) as { name?: string; arguments?: Record<string, unknown> }
      const name = params.name ?? ""
      const args = params.arguments ?? {}
      const memory = MEMORY_TOOLS.some((tool) => tool.function.name === name)
      const outcome = memory
        ? await runMemoryTool(root, name, args)
        : runFileTool(root, name, args)
      return reply({ content: [{ type: "text", text: outcome.result }], isError: !outcome.ok })
    }
    default:
      return {
        jsonrpc: "2.0",
        id: request.id,
        error: { code: -32601, message: `Method not found: ${request.method}` },
      }
  }
}

/** Attach the AGInt tool server to a transport (used by the in-process test link and stdio). */
export function serveMcp(root: string, transport: Transport): void {
  transport.onMessage((message) => {
    if (!("method" in message)) return
    if (!("id" in message) || message.id === undefined) return // notification
    void handleMcpRequest(root, message as JsonRpcRequest).then((response) => {
      if (response) transport.send(response)
    })
  })
}

export const AGINT_MCP_TOOLS = () => toMcpTools([...FILE_TOOLS, ...MEMORY_TOOLS])
