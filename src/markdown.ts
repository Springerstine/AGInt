/** Tiny markdown for chat replies — no deps, stable under streaming. */

export type MdInline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "bold"; text: string }
  | { type: "italic"; text: string }
  | { type: "link"; text: string; href: string }

export type MdBlock =
  | { type: "paragraph"; inline: MdInline[] }
  | { type: "heading"; level: number; inline: MdInline[] }
  | { type: "code"; lang: string; code: string; closed: boolean }
  | { type: "list"; ordered: boolean; items: MdInline[][] }
  | { type: "quote"; inline: MdInline[] }
  | { type: "rule" }

const INLINE = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_|\[[^\]]+\]\([^)\s]+\))/

export function parseInline(text: string): MdInline[] {
  if (!text) return []
  const out: MdInline[] = []
  let rest = text
  while (rest) {
    const hit = INLINE.exec(rest)
    if (!hit || hit.index === undefined) {
      out.push({ type: "text", text: rest })
      break
    }
    if (hit.index > 0) out.push({ type: "text", text: rest.slice(0, hit.index) })
    const token = hit[0]
    if (token.startsWith("`")) {
      out.push({ type: "code", text: token.slice(1, -1) })
    } else if (token.startsWith("**")) {
      out.push({ type: "bold", text: token.slice(2, -2) })
    } else if (token.startsWith("[")) {
      const split = token.indexOf("](")
      out.push({
        type: "link",
        text: token.slice(1, split),
        href: token.slice(split + 2, -1),
      })
    } else {
      out.push({ type: "italic", text: token.slice(1, -1) })
    }
    rest = rest.slice(hit.index + token.length)
  }
  return out.filter((part) => part.type !== "text" || part.text.length > 0)
}

/**
 * Block parse. An unterminated fence stays a code block (`closed: false`) so
 * streaming output does not reflow from prose into code on every chunk.
 */
export function parseMarkdown(input: string): MdBlock[] {
  const lines = (input ?? "").replace(/\r\n/g, "\n").split("\n")
  const blocks: MdBlock[] = []
  let paragraph: string[] = []
  let list: { ordered: boolean; items: string[] } | null = null

  const flushParagraph = () => {
    if (!paragraph.length) return
    blocks.push({ type: "paragraph", inline: parseInline(paragraph.join("\n")) })
    paragraph = []
  }
  const flushList = () => {
    if (!list) return
    blocks.push({
      type: "list",
      ordered: list.ordered,
      items: list.items.map((item) => parseInline(item)),
    })
    list = null
  }
  const flushAll = () => {
    flushParagraph()
    flushList()
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ""
    const fence = /^\s*```(.*)$/.exec(line)
    if (fence) {
      flushAll()
      const lang = (fence[1] ?? "").trim()
      const body: string[] = []
      let closed = false
      i++
      for (; i < lines.length; i++) {
        if (/^\s*```\s*$/.test(lines[i] ?? "")) {
          closed = true
          break
        }
        body.push(lines[i] ?? "")
      }
      blocks.push({ type: "code", lang, code: body.join("\n"), closed })
      continue
    }

    if (/^\s*(---|\*\*\*|___)\s*$/.test(line)) {
      flushAll()
      blocks.push({ type: "rule" })
      continue
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      flushAll()
      blocks.push({
        type: "heading",
        level: heading[1]!.length,
        inline: parseInline(heading[2] ?? ""),
      })
      continue
    }

    const quote = /^>\s?(.*)$/.exec(line)
    if (quote) {
      flushAll()
      blocks.push({ type: "quote", inline: parseInline(quote[1] ?? "") })
      continue
    }

    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line)
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    if (bullet || numbered) {
      flushParagraph()
      const ordered = Boolean(numbered)
      const item = (bullet?.[1] ?? numbered?.[1] ?? "").trim()
      if (!list || list.ordered !== ordered) {
        flushList()
        list = { ordered, items: [] }
      }
      list.items.push(item)
      continue
    }

    if (!line.trim()) {
      flushAll()
      continue
    }

    flushList()
    paragraph.push(line)
  }

  flushAll()
  return blocks
}

export function selftestMarkdown(): string[] {
  const failures: string[] = []
  const blocks = parseMarkdown(
    ["# Title", "", "Some **bold** and `code`.", "", "- one", "- two", "", "```ts", "const a = 1", "```"].join(
      "\n",
    ),
  )
  const kinds = blocks.map((b) => b.type).join(",")
  if (kinds !== "heading,paragraph,list,code") failures.push(`blocks ${kinds}`)
  const code = blocks.find((b) => b.type === "code")
  if (code?.type === "code" && (code.lang !== "ts" || !code.closed)) {
    failures.push("fenced code lang/closed")
  }

  const streaming = parseMarkdown("intro\n\n```py\nprint(1)")
  const open = streaming.find((b) => b.type === "code")
  if (open?.type !== "code" || open.closed) failures.push("open fence must stay code")

  const inline = parseInline("a **b** `c` [d](https://e)")
  const types = inline.map((part) => part.type).join(",")
  if (!types.includes("bold") || !types.includes("code") || !types.includes("link")) {
    failures.push(`inline ${types}`)
  }
  return failures
}
