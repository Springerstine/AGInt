# AGInt MCP support

AGInt speaks the Model Context Protocol both ways: it can call local MCP servers as tools, and it exposes its own file + memory tools as an MCP server other clients (Cline, Cursor, another AGInt) can reuse. Local stdio only — nothing reaches the network unless a server you configure does.

## Client (call local MCP servers)

- Off by default; set `AGINT_MCP=1`.
- Configure servers in `data/mcp.json`:

```json
{
  "servers": {
    "fetch": { "command": "uvx", "args": ["mcp-server-fetch"], "allow": ["fetch"] },
    "sqlite": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-sqlite", "db.sqlite"] }
  }
}
```

- Tools are advertised to Bonsai namespaced as `mcp__<server>__<tool>` and merged into the tool loop next to the file + memory tools (`src/mcp/manager.ts`).
- Permissioning (Cline-style): an `allow` list per server limits which tools are advertised and callable; a server without `allow` exposes all its tools. Set `disabled: true` to keep a server in config but skip it. decision kernel's `tool_risk` still gates whether a turn may use tools at all.
- A server that fails to start is skipped, not fatal.

## Server (expose AGInt's tools)

- `npm run mcp:server` serves AGInt's `create_spreadsheet` / `create_csv` / `create_pdf` / `write_file` / `list_files` / `remember` / `recall` / `update_core_memory` / `list_memory` over MCP stdio.
- Point any MCP client at it, e.g. in Cursor/Cline config:

```json
{ "command": "npm", "args": ["run", "mcp:server"], "cwd": "/path/to/AGInt" }
```

## Modules

- `src/mcp/client.ts` — JSON-RPC client over an abstract transport.
- `src/mcp/stdio.ts` — newline-delimited stdio transport + an in-process linked transport for tests.
- `src/mcp/manager.ts` — connect servers, namespace + advertise tools, route calls, enforce allowlists.
- `src/mcp/server.ts` + `src/mcp-server-cli.ts` — AGInt's tools as an MCP server.
- `src/mcp/config.ts` — `data/mcp.json` parsing and the `AGINT_MCP` flag.
