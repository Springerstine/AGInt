import { useState } from "react"
import { parseMarkdown, type MdBlock, type MdInline } from "../markdown.ts"

function Inline({ parts }: { parts: MdInline[] }) {
  return (
    <>
      {parts.map((part, i) => {
        if (part.type === "code") {
          return (
            <code
              key={i}
              className="rounded bg-ink px-1 py-0.5 font-mono text-[13px] text-moss"
            >
              {part.text}
            </code>
          )
        }
        if (part.type === "bold") {
          return (
            <strong key={i} className="font-semibold text-paper">
              {part.text}
            </strong>
          )
        }
        if (part.type === "italic") {
          return (
            <em key={i} className="italic">
              {part.text}
            </em>
          )
        }
        if (part.type === "link") {
          // Files AGInt wrote get a download chip instead of a bare link.
          if (part.href.startsWith("/handoff/files/")) {
            return (
              <a
                key={i}
                href={part.href}
                download
                className="inline-flex items-center gap-1.5 rounded-sm border border-moss/40 bg-moss/10 px-2 py-1 font-mono text-[12px] text-moss no-underline hover:bg-moss/20"
              >
                <span aria-hidden="true">↓</span>
                {part.text}
              </a>
            )
          }
          return (
            <a
              key={i}
              href={part.href}
              target="_blank"
              rel="noreferrer"
              className="text-moss underline decoration-moss/40 underline-offset-2"
            >
              {part.text}
            </a>
          )
        }
        return <span key={i}>{part.text}</span>
      })}
    </>
  )
}

function MessageCodeBlock({ code, lang }: { code: string; lang: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="my-2 overflow-hidden rounded-lg border border-line bg-[#0a0f0c]">
      <div className="flex items-center justify-between border-b border-line/80 px-2.5 py-1.5">
        <span className="font-mono text-[10px] tracking-wide text-muted">
          {lang || "text"}
        </span>
        <button
          type="button"
          onClick={() => void copy()}
          className="rounded px-1.5 py-0.5 font-mono text-[10px] text-muted hover:text-moss"
        >
          {copied ? "copied" : "copy"}
        </button>
      </div>
      <pre className="overflow-x-auto px-3 py-2 text-[13px] leading-6 text-paper/90">
        <code className="font-mono">{code}</code>
      </pre>
    </div>
  )
}

function Block({ block }: { block: MdBlock }) {
  if (block.type === "code") {
    return <MessageCodeBlock code={block.code} lang={block.lang} />
  }
  if (block.type === "heading") {
    const size =
      block.level <= 2 ? "text-[17px]" : block.level === 3 ? "text-[15px]" : "text-[14px]"
    return (
      <p className={`mt-3 mb-1 font-semibold text-paper first:mt-0 ${size}`}>
        <Inline parts={block.inline} />
      </p>
    )
  }
  if (block.type === "list") {
    const Tag = block.ordered ? "ol" : "ul"
    return (
      <Tag
        className={
          block.ordered
            ? "my-1.5 list-decimal space-y-1 pl-5"
            : "my-1.5 list-disc space-y-1 pl-5"
        }
      >
        {block.items.map((item, i) => (
          <li key={i}>
            <Inline parts={item} />
          </li>
        ))}
      </Tag>
    )
  }
  if (block.type === "quote") {
    return (
      <blockquote className="my-2 border-l-2 border-line pl-3 text-muted">
        <Inline parts={block.inline} />
      </blockquote>
    )
  }
  if (block.type === "rule") {
    return <hr className="my-3 border-line/70" />
  }
  return (
    <p className="my-1.5 whitespace-pre-wrap first:mt-0 last:mb-0">
      <Inline parts={block.inline} />
    </p>
  )
}

export function Markdown({ text }: { text: string }) {
  const blocks = parseMarkdown(text)
  return (
    <div className="text-[15px] leading-7 text-paper">
      {blocks.map((block, i) => (
        <Block key={i} block={block} />
      ))}
    </div>
  )
}
