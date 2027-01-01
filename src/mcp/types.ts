/** Minimal Model Context Protocol types (client side, stdio JSON-RPC). */

export type JsonRpcId = number | string

export type JsonRpcRequest = {
  jsonrpc: "2.0"
  id: JsonRpcId
  method: string
  params?: unknown
}

export type JsonRpcNotification = {
  jsonrpc: "2.0"
  method: string
  params?: unknown
}

export type JsonRpcResponse = {
  jsonrpc: "2.0"
  id: JsonRpcId
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

export type JsonRpcMessage = JsonRpcRequest | JsonRpcNotification | JsonRpcResponse

/** Newline-delimited JSON-RPC transport (MCP stdio framing). */
export type Transport = {
  send: (message: JsonRpcMessage) => void
  onMessage: (handler: (message: JsonRpcMessage) => void) => void
  close: () => void
}

export type McpToolDef = {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
}

export type McpServerConfig = {
  command: string
  args?: string[]
  env?: Record<string, string>
  /** Tool allowlist. When set, only these tools are advertised and callable. */
  allow?: string[]
  /** Skip this server without removing it from config. */
  disabled?: boolean
}

export type McpConfig = {
  servers: Record<string, McpServerConfig>
}
