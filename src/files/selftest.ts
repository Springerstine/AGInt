import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { inflateRawSync } from "node:zlib"
import { buildPdf } from "./pdf.ts"
import { buildCsv, buildXlsx, cellRef, escapeXml } from "./xlsx.ts"
import { listFiles, readStoredFile, safeFileName, saveFile } from "./store.ts"
import { executeToolCalls, extractInlineToolCalls, FILE_TOOLS, formatFileFooter, runFileTool, sanitizeAssistantContent } from "./tools.ts"
import { crc32 } from "./zip.ts"

/** Read one entry back out of a zip so the selftest proves real structure. */
function readZipEntry(zip: Buffer, name: string): string | null {
  let offset = 0
  while (offset < zip.length - 4) {
    if (zip.readUInt32LE(offset) !== 0x04034b50) break
    const method = zip.readUInt16LE(offset + 8)
    const compressed = zip.readUInt32LE(offset + 18)
    const nameLen = zip.readUInt16LE(offset + 26)
    const extraLen = zip.readUInt16LE(offset + 28)
    const entryName = zip.subarray(offset + 30, offset + 30 + nameLen).toString("utf8")
    const bodyStart = offset + 30 + nameLen + extraLen
    const body = zip.subarray(bodyStart, bodyStart + compressed)
    if (entryName === name) {
      return method === 8 ? inflateRawSync(body).toString("utf8") : body.toString("utf8")
    }
    offset = bodyStart + compressed
  }
  return null
}

export function selftestFiles(): string[] {
  const failures: string[] = []

  if (crc32(Buffer.from("123456789")) !== 0xcbf43926) failures.push("crc32")
  if (cellRef(0, 0) !== "A1" || cellRef(2, 27) !== "AB3") failures.push("cellRef")
  if (escapeXml("a<b&c") !== "a&lt;b&amp;c") failures.push("escapeXml")

  const xlsx = buildXlsx([
    { name: "Weekly", columns: ["Task", "Done"], rows: [["Check smoke alarms", false]] },
    { name: "Yearly", rows: [["Service HVAC", 1]] },
  ])
  if (xlsx.subarray(0, 2).toString("latin1") !== "PK") failures.push("xlsx not a zip")
  const sheet1 = readZipEntry(xlsx, "xl/worksheets/sheet1.xml")
  if (!sheet1?.includes("Check smoke alarms")) failures.push("xlsx sheet1 content")
  const workbook = readZipEntry(xlsx, "xl/workbook.xml")
  if (!workbook?.includes('name="Weekly"') || !workbook.includes('name="Yearly"')) {
    failures.push("xlsx workbook tabs")
  }
  if (!readZipEntry(xlsx, "[Content_Types].xml")?.includes("spreadsheetml.sheet.main+xml")) {
    failures.push("xlsx content types")
  }

  const csv = buildCsv(["a", "b"], [["x,y", 'he said "hi"']])
  if (!csv.startsWith("\ufeff") || !csv.includes('"x,y"') || !csv.includes('"he said ""hi"""')) {
    failures.push(`csv quoting ${csv}`)
  }

  const pdf = buildPdf({
    title: "Home maintenance",
    sections: [
      { heading: "Weekly", bullets: ["Check the sump pump"], paragraphs: ["Short intro."] },
      { table: { columns: ["Task", "Cadence"], rows: [["Gutters", "Quarterly"]] } },
    ],
  })
  const pdfText = pdf.toString("latin1")
  if (!pdfText.startsWith("%PDF-1.4")) failures.push("pdf header")
  if (!pdfText.includes("%%EOF")) failures.push("pdf trailer")
  if (!pdfText.includes("/Type /Catalog") || !pdfText.includes("startxref")) failures.push("pdf xref")
  if (!pdfText.includes("Home maintenance")) failures.push("pdf title text")

  // Long input must paginate rather than run off the page.
  const many = buildPdf({
    sections: [{ bullets: Array.from({ length: 200 }, (_, i) => `item ${i}`) }],
  })
  if (!/\/Type \/Pages \/Count ([2-9]|\d{2,})/.test(many.toString("latin1"))) {
    failures.push("pdf should paginate long content")
  }

  const traversal = safeFileName("../../etc/passwd", ".txt")
  if (traversal !== "passwd.txt" || /[\\/]/.test(traversal)) {
    failures.push(`safeFileName traversal ${traversal}`)
  }
  if (safeFileName("..\\..\\windows\\system32\\evil.exe", ".txt") !== "evil.exe") {
    failures.push("safeFileName must strip windows paths")
  }
  if (!safeFileName("report", ".pdf").endsWith(".pdf")) failures.push("safeFileName ext")

  const root = mkdtempSync(join(tmpdir(), "agint-files-"))
  try {
    const outcome = runFileTool(root, "create_spreadsheet", {
      filename: "home-maintenance.xlsx",
      sheets: [{ name: "Weekly", columns: ["Task"], rows: [["Test alarms"]] }],
    })
    if (!outcome.ok || !outcome.file?.name.endsWith(".xlsx")) {
      failures.push(`create_spreadsheet ${outcome.result}`)
    }
    if (!outcome.file?.url.startsWith("/handoff/files/")) failures.push("file url")

    const same = runFileTool(root, "create_spreadsheet", {
      filename: "home-maintenance.xlsx",
      sheets: [{ rows: [["again"]] }],
    })
    if (same.file?.name === outcome.file?.name) failures.push("repeat name must not overwrite")

    const pdfOut = runFileTool(root, "create_pdf", {
      filename: "guide.pdf",
      title: "Guide",
      sections: [{ heading: "A", bullets: ["b"] }],
    })
    if (!pdfOut.ok || !pdfOut.file?.name.endsWith(".pdf")) failures.push("create_pdf tool")

    const bad = runFileTool(root, "create_spreadsheet", { filename: "x.xlsx", sheets: [] })
    if (bad.ok) failures.push("empty workbook must fail")

    const unknown = runFileTool(root, "nope", {})
    if (unknown.ok) failures.push("unknown tool must fail")

    const calls = executeToolCalls(root, [
      {
        id: "call_1",
        type: "function",
        function: { name: "create_csv", arguments: '{"filename":"t.csv","rows":[["a"]]}' },
      },
      { id: "call_2", type: "function", function: { name: "write_file", arguments: "not json" } },
    ])
    if (calls[0]?.callId !== "call_1" || !calls[0]?.ok) failures.push("tool call dispatch")
    if (calls[1]?.ok) failures.push("malformed arguments must fail closed")

    const stored = listFiles(root)
    if (stored.length < 3) failures.push(`listFiles ${stored.length}`)

    const fetched = readStoredFile(root, outcome.file!.name)
    if (!fetched || !fetched.contentType.includes("spreadsheetml")) failures.push("read stored xlsx")
    if (readStoredFile(root, "../../../etc/passwd")) failures.push("read must refuse traversal")

    const footer = formatFileFooter([outcome.file!])
    if (!footer.includes(outcome.file!.name) || !footer.includes("/handoff/files/")) {
      failures.push("file footer")
    }

    // Inline tool calls: the model wrote the call as text, not a tool_calls array.
    const tagged = extractInlineToolCalls(
      'Sure. <tool_call>{"name":"create_csv","arguments":{"filename":"t.csv","rows":[["a"]]}}</tool_call>',
    )
    if (tagged.calls[0]?.function?.name !== "create_csv") {
      failures.push(`inline <tool_call> parse ${JSON.stringify(tagged.calls)}`)
    }
    const fenced = extractInlineToolCalls(
      'Plan.\n```json\n{"tool":"create_spreadsheet","parameters":{"filename":"x.xlsx","sheets":[{"rows":[["a"]]}]}}\n```',
    )
    if (fenced.calls[0]?.function?.name !== "create_spreadsheet") {
      failures.push("inline fenced json parse")
    }
    const bare = extractInlineToolCalls(
      'Here you go {"name":"create_pdf","arguments":{"filename":"g.pdf","sections":[]}} done',
    )
    if (bare.calls[0]?.function?.name !== "create_pdf") failures.push("inline bare json parse")
    const nested = extractInlineToolCalls(
      '{"name":"create_spreadsheet","arguments":{"filename":"n.xlsx","sheets":[{"name":"A","rows":[["x","y"]]}]}}',
    )
    const nestedArgs = JSON.parse(nested.calls[0]?.function?.arguments ?? "{}")
    if (!Array.isArray(nestedArgs.sheets)) failures.push("inline nested arguments lost")
    if (extractInlineToolCalls("just a normal sentence with {braces: not json}").calls.length) {
      failures.push("inline parser false positive")
    }
    // A shell command masquerading as a tool call must not be run.
    if (
      extractInlineToolCalls('<toolcall>{"command":"dir | findstr x","status":"ok"}</toolcall>')
        .calls.length
    ) {
      failures.push("inline parser must ignore non-file tools")
    }

    const inlineRun = executeToolCalls(
      root,
      extractInlineToolCalls(
        '<tool_call>{"name":"create_csv","arguments":{"filename":"inline.csv","rows":[["hi"]]}}</tool_call>',
      ).calls,
    )
    if (!inlineRun[0]?.ok || !inlineRun[0]?.file?.name.endsWith(".csv")) {
      failures.push("inline tool call did not produce a file")
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }

  // Sanitizer: leaked scaffolding must not reach the user.
  const dirty =
    'We need to answer the user.\n<toolcall>{"command":"dir"}</toolcall>\n<think>hidden</think>\nHere is your file.'
  const clean = sanitizeAssistantContent(dirty)
  if (clean.includes("<toolcall>") || clean.includes("<think>") || clean.includes('"command"')) {
    failures.push(`sanitize leftover ${clean}`)
  }
  if (!clean.includes("Here is your file.")) failures.push("sanitize dropped real text")
  if (sanitizeAssistantContent("Plain answer.") !== "Plain answer.") {
    failures.push("sanitize must leave clean text alone")
  }

  const names = FILE_TOOLS.map((tool) => tool.function.name)
  for (const required of ["create_spreadsheet", "create_csv", "create_pdf", "write_file"]) {
    if (!names.includes(required)) failures.push(`missing tool ${required}`)
  }
  for (const tool of FILE_TOOLS) {
    if (tool.type !== "function" || !tool.function.description) {
      failures.push(`tool schema ${tool.function?.name}`)
    }
  }

  const saved = (() => {
    const dir = mkdtempSync(join(tmpdir(), "agint-save-"))
    try {
      return saveFile(dir, "a.txt", "hello").bytes
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })()
  if (saved !== 5) failures.push(`saveFile bytes ${saved}`)

  return failures
}
