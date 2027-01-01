import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseMcpConfig, toolAllowed } from "./config.ts"
import { McpManager, namespaceTool, parseNamespaced } from "./manager.ts"
import { linkedTransports } from "./stdio.ts"
import { serveMcp } from "./server.ts"

export async function selftestMcp(): Promise<string[]> {
  const failures: string[] = []

  // Config parsing + allowlist.
  const config = parseMcpConfig(
    JSON.stringify({
      servers: {
        files: { command: "node", args: ["x.js"], allow: ["create_csv"] },
        broken: { foo: 1 },
        off: { command: "node", disabled: true },
      },
    }),
  )
  if (!config.servers.files || config.servers.broken) failures.push("config parse/filter")
  if (toolAllowed(config.servers.files!, "create_pdf")) failures.push("allowlist should deny")
  if (!toolAllowed(config.servers.files!, "create_csv")) failures.push("allowlist should allow")
  if (!toolAllowed({ command: "x" }, "anything")) failures.push("no allowlist means allow all")

  // Namespacing round trip.
  const ns = namespaceTool("files", "create_csv")
  const parsed = parseNamespaced(ns)
  if (parsed?.server !== "files" || parsed.tool !== "create_csv") failures.push("namespacing")
  if (parseNamespaced("create_csv")) failures.push("non-namespaced must be null")

  // End-to-end: AGInt tool server over an in-process transport, driven by the manager.
  const root = mkdtempSync(join(tmpdir(), "agint-mcp-"))
  try {
    const link = linkedTransports()
    serveMcp(root, link.server)
    const manager = new McpManager()
    await manager.connectTransport("agint", { command: "in-process", allow: ["create_csv", "remember"] }, link.client)

    const tools = manager.advertisedTools().map((t) => t.function.name)
    if (!tools.includes(namespaceTool("agint", "create_csv"))) failures.push("advertise create_csv")
    if (tools.includes(namespaceTool("agint", "create_pdf"))) {
      failures.push("allowlist must hide create_pdf")
    }

    const made = await manager.call(namespaceTool("agint", "create_csv"), {
      filename: "mcp.csv",
      rows: [["a"], ["b"]],
    })
    if (!made.ok) failures.push(`mcp create_csv failed: ${made.result}`)
    const parsedResult = JSON.parse(made.result) as { download_url?: string }
    if (!parsedResult.download_url?.includes("/handoff/files/")) failures.push("mcp file url")

    const remembered = await manager.call(namespaceTool("agint", "remember"), {
      text: "MCP works over the in-process transport.",
      tags: ["mcp"],
    })
    if (!remembered.ok) failures.push("mcp remember failed")

    const denied = await manager.call(namespaceTool("agint", "create_pdf"), { filename: "x.pdf" })
    if (denied.ok) failures.push("disallowed tool must be refused")

    const unknown = await manager.call("mcp__nope__tool", {})
    if (unknown.ok) failures.push("unknown server must fail")

    manager.close()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }

  return failures
}
