/** Spreadsheet output: real .xlsx (OOXML) plus CSV, without a spreadsheet dep. */

import { createZip } from "./zip.ts"

export type SheetCell = string | number | boolean | null
export type SheetSpec = {
  name?: string
  columns?: string[]
  rows: SheetCell[][]
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    // Excel rejects most C0 control characters.
    // oxlint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
}

function columnName(index: number): string {
  let n = index + 1
  let out = ""
  while (n > 0) {
    const rem = (n - 1) % 26
    out = String.fromCharCode(65 + rem) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

export function cellRef(rowIndex: number, colIndex: number): string {
  return `${columnName(colIndex)}${rowIndex + 1}`
}

function sheetName(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? fallback).replace(/[\\/?*[\]:]/g, " ").trim()
  return (cleaned || fallback).slice(0, 31)
}

function cellXml(ref: string, value: SheetCell, styleId: number): string {
  const style = styleId ? ` s="${styleId}"` : ""
  if (value === null || value === undefined || value === "") {
    return `<c r="${ref}"${style}/>`
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return `<c r="${ref}"${style}><v>${value}</v></c>`
  }
  if (typeof value === "boolean") {
    return `<c r="${ref}"${style} t="b"><v>${value ? 1 : 0}</v></c>`
  }
  return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${escapeXml(
    String(value),
  )}</t></is></c>`
}

function worksheetXml(sheet: SheetSpec): string {
  const rows: string[] = []
  let rowIndex = 0
  if (sheet.columns?.length) {
    const cells = sheet.columns
      .map((label, col) => cellXml(cellRef(rowIndex, col), label, 1))
      .join("")
    rows.push(`<row r="${rowIndex + 1}">${cells}</row>`)
    rowIndex++
  }
  for (const row of sheet.rows) {
    const cells = row.map((value, col) => cellXml(cellRef(rowIndex, col), value, 0)).join("")
    rows.push(`<row r="${rowIndex + 1}">${cells}</row>`)
    rowIndex++
  }
  const widthCount = Math.max(
    sheet.columns?.length ?? 0,
    ...sheet.rows.map((row) => row.length),
    1,
  )
  const cols = `<cols>${Array.from(
    { length: widthCount },
    (_, i) => `<col min="${i + 1}" max="${i + 1}" width="28" customWidth="1"/>`,
  ).join("")}</cols>`
  const freeze = sheet.columns?.length
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    : ""
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${freeze}${cols}<sheetData>${rows.join(
    "",
  )}</sheetData></worksheet>`
}

/** Build a multi-sheet .xlsx workbook. */
export function buildXlsx(sheets: SheetSpec[]): Buffer {
  const list = sheets.length ? sheets : [{ rows: [] as SheetCell[][] }]
  const names = list.map((sheet, i) => sheetName(sheet.name, `Sheet${i + 1}`))

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${list
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${
          i + 1
        }.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join("")}</Types>`

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names
    .map(
      (name, i) =>
        `<sheet name="${escapeXml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
    )
    .join("")}</sheets></workbook>`

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${
          i + 1
        }.xml"/>`,
    )
    .join("")}<Relationship Id="rId${
    list.length + 1
  }" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`

  // Two cellXfs: 0 = normal, 1 = bold header.
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="1"><fill><patternFill patternType="none"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

  return createZip([
    { name: "[Content_Types].xml", data: contentTypes },
    { name: "_rels/.rels", data: rootRels },
    { name: "xl/workbook.xml", data: workbook },
    { name: "xl/_rels/workbook.xml.rels", data: workbookRels },
    { name: "xl/styles.xml", data: styles },
    ...list.map((sheet, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: worksheetXml(sheet),
    })),
  ])
}

export function buildCsv(columns: string[] | undefined, rows: SheetCell[][]): string {
  const cell = (value: SheetCell) => {
    if (value === null || value === undefined) return ""
    const text = String(value)
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const lines: string[] = []
  if (columns?.length) lines.push(columns.map(cell).join(","))
  for (const row of rows) lines.push(row.map(cell).join(","))
  // CRLF + BOM so Excel opens UTF-8 CSV correctly on Windows.
  return `\ufeff${lines.join("\r\n")}\r\n`
}
