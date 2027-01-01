/** Minimal PDF 1.4 writer — headings, paragraphs, bullets, and simple tables. */

export type PdfTable = { columns?: string[]; rows: (string | number)[][] }
export type PdfSection = {
  heading?: string
  paragraphs?: string[]
  bullets?: string[]
  table?: PdfTable
}
export type PdfDoc = {
  title?: string
  subtitle?: string
  sections: PdfSection[]
}

const PAGE_WIDTH = 612
const PAGE_HEIGHT = 792
const MARGIN = 54
const BODY_WIDTH = PAGE_WIDTH - MARGIN * 2

type Line = { text: string; size: number; bold: boolean; gapBefore: number; indent: number }

function escapePdfText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    // WinAnsi only; drop anything the base-14 fonts cannot show.
    .replace(/[^\x20-\x7e]/g, (ch) => {
      const map: Record<string, string> = {
        "—": "-",
        "–": "-",
        "’": "'",
        "‘": "'",
        "“": '"',
        "”": '"',
        "…": "...",
        "·": "-",
        "→": "->",
        "≥": ">=",
        "≤": "<=",
      }
      return map[ch] ?? ""
    })
}

/** Helvetica is ~0.5em average; good enough for wrapping without font metrics. */
function charsPerLine(size: number, width: number): number {
  return Math.max(8, Math.floor(width / (size * 0.5)))
}

function wrap(text: string, size: number, width: number): string[] {
  const limit = charsPerLine(size, width)
  const words = text.split(/\s+/).filter(Boolean)
  if (!words.length) return [""]
  const lines: string[] = []
  let current = ""
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (candidate.length <= limit) {
      current = candidate
      continue
    }
    if (current) lines.push(current)
    if (word.length > limit) {
      for (let i = 0; i < word.length; i += limit) lines.push(word.slice(i, i + limit))
      current = ""
    } else {
      current = word
    }
  }
  if (current) lines.push(current)
  return lines
}

function tableLines(table: PdfTable): Line[] {
  const columnCount = Math.max(
    table.columns?.length ?? 0,
    ...table.rows.map((row) => row.length),
    1,
  )
  const size = 9
  const cellChars = Math.max(10, Math.floor(charsPerLine(size, BODY_WIDTH) / columnCount) - 1)
  const fit = (value: string | number | undefined) => {
    const text = String(value ?? "")
    return (text.length > cellChars ? `${text.slice(0, cellChars - 1)}…` : text).padEnd(cellChars)
  }
  const lines: Line[] = []
  if (table.columns?.length) {
    lines.push({
      text: table.columns.map(fit).join(" "),
      size,
      bold: true,
      gapBefore: 6,
      indent: 0,
    })
  }
  for (const row of table.rows) {
    lines.push({
      text: Array.from({ length: columnCount }, (_, i) => fit(row[i])).join(" "),
      size,
      bold: false,
      gapBefore: 2,
      indent: 0,
    })
  }
  return lines
}

function layout(doc: PdfDoc): Line[] {
  const lines: Line[] = []
  if (doc.title) {
    for (const line of wrap(doc.title, 20, BODY_WIDTH)) {
      lines.push({ text: line, size: 20, bold: true, gapBefore: 0, indent: 0 })
    }
  }
  if (doc.subtitle) {
    for (const line of wrap(doc.subtitle, 11, BODY_WIDTH)) {
      lines.push({ text: line, size: 11, bold: false, gapBefore: 4, indent: 0 })
    }
  }
  for (const section of doc.sections) {
    if (section.heading) {
      for (const line of wrap(section.heading, 14, BODY_WIDTH)) {
        lines.push({ text: line, size: 14, bold: true, gapBefore: 16, indent: 0 })
      }
    }
    for (const paragraph of section.paragraphs ?? []) {
      for (const line of wrap(paragraph, 11, BODY_WIDTH)) {
        lines.push({ text: line, size: 11, bold: false, gapBefore: 6, indent: 0 })
      }
    }
    for (const bullet of section.bullets ?? []) {
      const wrapped = wrap(bullet, 11, BODY_WIDTH - 16)
      wrapped.forEach((line, i) => {
        lines.push({
          text: i === 0 ? `- ${line}` : line,
          size: 11,
          bold: false,
          gapBefore: i === 0 ? 5 : 1,
          indent: i === 0 ? 0 : 12,
        })
      })
    }
    if (section.table) lines.push(...tableLines(section.table))
  }
  return lines
}

function paginate(lines: Line[]): Line[][] {
  const pages: Line[][] = []
  let page: Line[] = []
  let y = PAGE_HEIGHT - MARGIN
  for (const line of lines) {
    const advance = line.gapBefore + line.size * 1.35
    if (y - advance < MARGIN) {
      pages.push(page)
      page = []
      y = PAGE_HEIGHT - MARGIN
    }
    y -= advance
    page.push(line)
  }
  if (page.length || !pages.length) pages.push(page)
  return pages
}

function contentStream(lines: Line[]): string {
  const parts = ["BT"]
  let y = PAGE_HEIGHT - MARGIN
  let first = true
  for (const line of lines) {
    const advance = line.gapBefore + line.size * 1.35
    y -= advance
    const font = line.bold ? "/F2" : "/F1"
    parts.push(`${font} ${line.size} Tf`)
    if (first) {
      parts.push(`1 0 0 1 ${MARGIN + line.indent} ${y} Tm`)
      first = false
    } else {
      parts.push(`1 0 0 1 ${MARGIN + line.indent} ${y} Tm`)
    }
    parts.push(`(${escapePdfText(line.text)}) Tj`)
  }
  parts.push("ET")
  return parts.join("\n")
}

/** Serialize to a valid single-file PDF with a correct xref table. */
export function buildPdf(doc: PdfDoc): Buffer {
  const pages = paginate(layout(doc))
  const objects: string[] = []
  const pageObjIds: number[] = []

  // 1 catalog, 2 pages, 3 F1, 4 F2, then page/content pairs.
  const firstPageObj = 5
  pages.forEach((_, i) => pageObjIds.push(firstPageObj + i * 2))

  objects[1] = `<< /Type /Catalog /Pages 2 0 R >>`
  objects[2] = `<< /Type /Pages /Count ${pages.length} /Kids [${pageObjIds
    .map((id) => `${id} 0 R`)
    .join(" ")}] >>`
  objects[3] = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`
  objects[4] = `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>`

  pages.forEach((lines, i) => {
    const pageId = pageObjIds[i]!
    const contentId = pageId + 1
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`
    const stream = contentStream(lines)
    objects[contentId] = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`
  })

  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n", "latin1")]
  const offsets: number[] = []
  let position = chunks[0]!.length

  for (let id = 1; id < objects.length; id++) {
    const body = objects[id]
    if (body === undefined) continue
    const buf = Buffer.from(`${id} 0 obj\n${body}\nendobj\n`, "latin1")
    offsets[id] = position
    position += buf.length
    chunks.push(buf)
  }

  const total = objects.length
  const xrefLines = ["xref", `0 ${total}`, "0000000000 65535 f "]
  for (let id = 1; id < total; id++) {
    xrefLines.push(`${String(offsets[id] ?? 0).padStart(10, "0")} 00000 n `)
  }
  const xref = Buffer.from(
    `${xrefLines.join("\n")}\ntrailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${position}\n%%EOF\n`,
    "latin1",
  )
  chunks.push(xref)
  return Buffer.concat(chunks)
}
