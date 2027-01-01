/** Load MCP server config from data/mcp.json (local, offline by default). */

import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { McpConfig, McpServerConfig } from "./types.ts"

export function mcpConfigPath(root: string): string {
  return join(root, "data", "mcp.json")
}

export function mcpEnabled(): boolean {
  const raw = process.env.AGINT_MCP?.trim().toLowerCase()
  return raw === "1" || raw === "true" || raw === "on"
}

export function parseMcpConfig(raw: string): McpConfig {
  try {
    const data = JSON.parse(raw) as { servers?: Record<string, McpServerConfig> } | McpServerConfig
    const servers = (data as { servers?: Record<string, McpServerConfig> }).servers ?? {}
    const clean: Record<string, McpServerConfig> = {}
    for (const [name, cfg] of Object.entries(servers)) {
      if (!cfg || typeof cfg.command !== "string" || !cfg.command) continue
      clean[name] = {
        command: cfg.command,
        args: Array.isArray(cfg.args) ? cfg.args.map(String) : [],
        env: cfg.env && typeof cfg.env === "object" ? cfg.env : {},
        allow: Array.isArray(cfg.allow) ? cfg.allow.map(String) : undefined,
        disabled: cfg.disabled === true,
      }
    }
    return { servers: clean }
  } catch {
    return { servers: {} }
  }
}

export function loadMcpConfig(root: string): McpConfig {
  const path = mcpConfigPath(root)
  if (!existsSync(path)) return { servers: {} }
  return parseMcpConfig(readFileSync(path, "utf8"))
}

/** A server's tool is callable only if no allowlist is set, or it is on the list. */
export function toolAllowed(config: McpServerConfig, tool: string): boolean {
  if (!config.allow) return true
  return config.allow.includes(tool)
}
