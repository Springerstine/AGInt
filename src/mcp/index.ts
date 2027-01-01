export { McpClient } from "./client.ts"
export {
  loadMcpConfig,
  mcpConfigPath,
  mcpEnabled,
  parseMcpConfig,
  toolAllowed,
} from "./config.ts"
export {
  McpManager,
  MCP_PREFIX,
  currentMcpManager,
  ensureMcpManager,
  namespaceTool,
  parseNamespaced,
  __setMcpManagerForTest,
} from "./manager.ts"
export { AGINT_MCP_TOOLS, handleMcpRequest, serveMcp } from "./server.ts"
export { linkedTransports, stdioTransport } from "./stdio.ts"
export type {
  McpConfig,
  McpServerConfig,
  McpToolDef,
  Transport,
} from "./types.ts"
export { selftestMcp } from "./selftest.ts"
