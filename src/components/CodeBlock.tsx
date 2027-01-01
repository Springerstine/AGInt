import { useState } from "react"

export function CodeBlock({
  code,
  label = "bash",
}: {
  code: string
  label?: string
}) {
  const [copiedFor, setCopiedFor] = useState<string | null>(null)
  const copied = copiedFor === code

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopiedFor(code)
      window.setTimeout(() => setCopiedFor((current) => (current === code ? null : current)), 1600)
    } catch {
      setCopiedFor(null)
    }
  }

  return (
    <div className="overflow-hidden rounded-sm border border-line bg-ink">
      <div className="flex items-center justify-between border-b border-line px-3 py-2 text-xs text-muted">
        <span className="font-mono tracking-wide">{label}</span>
        <button
          type="button"
          onClick={() => void copy()}
          className="rounded-md border border-line px-2 py-1 font-mono text-[11px] text-paper/80 hover:border-moss/50 hover:text-moss"
        >
          {copied ? "copied" : "copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 text-[13px] leading-6 text-paper/90">
        <code className="font-mono">{code}</code>
      </pre>
    </div>
  )
}
