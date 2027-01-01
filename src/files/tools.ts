/**
 * File-creation tools AGInt exposes to Bonsai. The model asks for a document;
 * AGInt writes it locally and hands back a hub download link.
 */

import { buildPdf, type PdfSection } from "./pdf.ts"
import { buildCsv, buildXlsx, type SheetCell, type SheetSpec } from "./xlsx.ts"
import { listFiles, safeFileName, saveFile, type StoredFile } from "./store.ts"

export type ToolSpec = {
  type: "function"
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export type ToolCall = {
  id?: string
  type?: string
  function?: { name?: string; arguments?: string }
}

export type ToolOutcome = {
  name: string
  callId?: string
  ok: boolean
  result: string
  file?: StoredFile
}

const tableRows = {
  type: "array",
  description: "Rows of cells. Each row is an array aligned to columns.",
  items: { type: "array", items: { type: ["string", "number", "boolean", "null"] } },
}

export const FILE_TOOLS: ToolSpec[] = [
  {
    type: "function",
    function: {
      name: "create_spreadsheet",
      description:
        "Create a real Excel .xlsx workbook on this machine and return a download link. Use for checklists, trackers, budgets, schedules, or any tabular deliverable.",
      parameters: {
        type: "object",
        properties: {
          filename: { type: "string", description: "File name, e.g. home-maintenance.xlsx" },
          sheets: {
            type: "array",
            description: "One entry per worksheet tab.",
            items: {
              type: "object",
              properties: {
                name: { type: "string", description: "Tab name, e.g. Weekly" },
                columns: { type: "array", items: { type: "string" } },
                rows: tableRows,
              },
              required: ["rows"],
            },
          },
        },
        required: ["filename", "sheets"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_csv",
      description:
        "Create a UTF-8 CSV file (opens cleanly in Excel) and return a download link.",
      parameters: {
        type: "object",
        properties: {
          filename: { type: "string" },
          columns: { type: "array", items: { type: "string" } },
          rows: tableRows,
        },
        required: ["filename", "rows"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_pdf",
      description:
        "Create a PDF document with headings, paragraphs, bullet lists, and simple tables, and return a download link.",
      parameters: {
        type: "object",
        properties: {
          filename: { type: "string" },
          title: { type: "string" },
          subtitle: { type: "string" },
          sections: {
            type: "array",
            items: {
              type: "object",
              properties: {
                heading: { type: "string" },
                paragraphs: { type: "array", items: { type: "string" } },
                bullets: { type: "array", items: { type: "string" } },
                table: {
                  type: "object",
                  properties: {
                    columns: { type: "array", items: { type: "string" } },
                    rows: tableRows,
                  },
                  required: ["rows"],
                },
              },
            },
          },
        },
        required: ["filename", "sections"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Write a plain text file (.md, .txt, .json, .html) and return a download link.",
      parameters: {
        type: "object",
        properties: {
          filename: { type: "string" },
          content: { type: "string" },
        },
        required: ["filename", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_files",
      description: "List files AGInt has already created for this user.",
      parameters: { type: "object", properties: {} },
    },
  },
]

export const FILE_TOOL_NAMES = new Set(FILE_TOOLS.map((tool) => tool.function.name))

function asRows(value: unknown): SheetCell[][] {
  if (!Array.isArray(value)) return []
  return value.map((row) =>
    Array.isArray(row)
      ? (row as SheetCell[])
      : [row as SheetCell],
  )
}

function asStrings(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const list = value.map((item) => String(item ?? ""))
  return list.length ? list : undefined
}

function describe(file: StoredFile, kind: string): string {
  return JSON.stringify({
    ok: true,
    kind,
    file: file.name,
    bytes: file.bytes,
    download_url: file.url,
    note: "Tell the user the file is ready and name it. Do not paste the whole table back.",
  })
}

export function runFileTool(root: string, name: string, args: Record<string, unknown>): ToolOutcome {
  try {
    if (name === "create_spreadsheet") {
      const rawSheets = Array.isArray(args.sheets) ? args.sheets : []
      const sheets: SheetSpec[] = rawSheets.map((entry) => {
        const sheet = (entry ?? {}) as Record<string, unknown>
        return {
          name: typeof sheet.name === "string" ? sheet.name : undefined,
          columns: asStrings(sheet.columns),
          rows: asRows(sheet.rows),
        }
      })
      if (!sheets.length) throw new Error("sheets must contain at least one worksheet")
      const file = saveFile(
        root,
        safeFileName(String(args.filename ?? "workbook"), ".xlsx"),
        buildXlsx(sheets),
      )
      return { name, ok: true, result: describe(file, "xlsx"), file }
    }

    if (name === "create_csv") {
      const csv = buildCsv(asStrings(args.columns), asRows(args.rows))
      const file = saveFile(root, safeFileName(String(args.filename ?? "table"), ".csv"), csv)
      return { name, ok: true, result: describe(file, "csv"), file }
    }

    if (name === "create_pdf") {
      const sections = (Array.isArray(args.sections) ? args.sections : []).map((entry) => {
        const section = (entry ?? {}) as Record<string, unknown>
        const table = section.table as Record<string, unknown> | undefined
        return {
          heading: typeof section.heading === "string" ? section.heading : undefined,
          paragraphs: asStrings(section.paragraphs),
          bullets: asStrings(section.bullets),
          table: table
            ? { columns: asStrings(table.columns), rows: asRows(table.rows) as (string | number)[][] }
            : undefined,
        } satisfies PdfSection
      })
      const pdf = buildPdf({
        title: typeof args.title === "string" ? args.title : undefined,
        subtitle: typeof args.subtitle === "string" ? args.subtitle : undefined,
        sections,
      })
      const file = saveFile(root, safeFileName(String(args.filename ?? "document"), ".pdf"), pdf)
      return { name, ok: true, result: describe(file, "pdf"), file }
    }

    if (name === "write_file") {
      const content = String(args.content ?? "")
      if (!content) throw new Error("content is required")
      const file = saveFile(root, safeFileName(String(args.filename ?? "note"), ".md"), content)
      return { name, ok: true, result: describe(file, "text"), file }
    }

    if (name === "list_files") {
      const files = listFiles(root)
      return {
        name,
        ok: true,
        result: JSON.stringify({ ok: true, files }),
      }
    }

    throw new Error(`unknown tool ${name}`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { name, ok: false, result: JSON.stringify({ ok: false, error: message }) }
  }
}

export function parseToolCall(call: ToolCall): { name: string; args: Record<string, unknown> } {
  const name = call.function?.name ?? ""
  const raw = call.function?.arguments ?? "{}"
  let args: Record<string, unknown> = {}
  try {
    const parsed = JSON.parse(raw || "{}")
    if (parsed && typeof parsed === "object") args = parsed as Record<string, unknown>
  } catch {
    args = {}
  }
  return { name, args }
}

export function executeToolCalls(root: string, calls: ToolCall[]): ToolOutcome[] {
  return calls.map((call) => {
    const { name, args } = parseToolCall(call)
    const outcome = runFileTool(root, name, args)
    return { ...outcome, callId: call.id }
  })
}

/** Find a balanced {...} JSON object starting at or after `from`. */
function scanJsonObject(text: string, from: number): { json: string; end: number } | null {
  const start = text.indexOf("{", from)
  if (start < 0) return null
  let depth = 0
  let inString = false
  let escape = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!
    if (inString) {
      if (escape) escape = false
      else if (ch === "\\") escape = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === "{") depth++
    else if (ch === "}") {
      depth--
      if (depth === 0) return { json: text.slice(start, i + 1), end: i + 1 }
    }
  }
  return null
}

function coerceCall(obj: Record<string, unknown>, allow: Set<string>): ToolCall | null {
  // Accept {name, arguments}, {tool, parameters}, or {function:{name,arguments}}.
  const fn = (obj.function ?? {}) as Record<string, unknown>
  const name =
    (typeof obj.name === "string" && obj.name) ||
    (typeof obj.tool === "string" && obj.tool) ||
    (typeof obj.tool_name === "string" && obj.tool_name) ||
    (typeof fn.name === "string" && fn.name) ||
    ""
  if (!name || !allow.has(name)) return null
  const rawArgs =
    obj.arguments ?? obj.parameters ?? obj.args ?? obj.input ?? fn.arguments ?? {}
  const argString = typeof rawArgs === "string" ? rawArgs : JSON.stringify(rawArgs ?? {})
  return { type: "function", function: { name, arguments: argString } }
}

/**
 * Some llama.cpp `--agent` builds surface tool calls as text rather than a
 * structured `tool_calls` array — e.g. `<tool_call>{...}</tool_call>`, a fenced
 * ```json block, or a bare JSON object naming the tool. Recover those so the
 * file tools still fire, and report the spans so we can strip them from prose.
 * `allow` limits which tool names are accepted (defaults to the file tools).
 */
export function extractInlineToolCalls(
  text: string,
  allow: Set<string> = FILE_TOOL_NAMES,
): { calls: ToolCall[]; spans: [number, number][] } {
  const calls: ToolCall[] = []
  const spans: [number, number][] = []
  if (!text) return { calls, spans }

  const tagged = /<(tool_call|toolcall|tool▁call|function_call)\b[^>]*>|```(?:json|tool_call|tool)?/gi
  let match: RegExpExecArray | null
  const seen = new Set<number>()
  while ((match = tagged.exec(text))) {
    const found = scanJsonObject(text, match.index + match[0].length)
    if (!found) continue
    try {
      const obj = JSON.parse(found.json) as Record<string, unknown>
      const call = coerceCall(obj, allow)
      if (call) {
        calls.push(call)
        spans.push([match.index, found.end])
        seen.add(match.index)
      }
    } catch {
      /* not a tool call */
    }
  }

  // Bare JSON object that names one of our tools, with no wrapper.
  if (!calls.length) {
    let cursor = 0
    for (let guard = 0; guard < 8; guard++) {
      const found = scanJsonObject(text, cursor)
      if (!found) break
      cursor = found.end
      try {
        const obj = JSON.parse(found.json) as Record<string, unknown>
        const call = coerceCall(obj, allow)
        if (call) {
          calls.push(call)
          spans.push([text.indexOf(found.json), found.end])
        }
      } catch {
        /* skip */
      }
    }
  }

  return { calls, spans }
}

const STRIP_PATTERNS: RegExp[] = [
  /<(tool_call|toolcall|tool▁call|function_call)\b[^>]*>[\s\S]*?<\/\1>/gi,
  /<(tool_call|toolcall|tool▁call|function_call)\b[^>]*>[\s\S]*$/gi,
  /<\/?(tool_call|toolcall|tool▁call|function_call|think|reasoning)\b[^>]*>/gi,
  /```(?:json|tool_call|tool)?\s*\{[\s\S]*?\}\s*```/gi,
]

/** Remove tool-call scaffolding and stray control tags from the visible reply. */
export function sanitizeAssistantContent(text: string): string {
  let out = text ?? ""
  for (const pattern of STRIP_PATTERNS) out = out.replace(pattern, "")
  return out.replace(/\n{3,}/g, "\n\n").trim()
}

export function formatFileFooter(files: StoredFile[]): string {
  if (!files.length) return ""
  const lines = ["**Files created**", ""]
  for (const file of files) {
    lines.push(`- [${file.name}](${file.url}) — ${Math.max(1, Math.round(file.bytes / 1024))} KB`)
  }
  return lines.join("\n")
}
