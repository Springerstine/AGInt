import type { ReactNode } from "react"

type HudChipProps = {
  children: ReactNode
  tone?: "ok" | "warn" | "bad" | "idle"
  className?: string
}

const toneClass = {
  ok: "border-moss/40 bg-moss/10 text-moss",
  warn: "border-warn/40 bg-warn/10 text-warn",
  bad: "border-bad/40 bg-bad/10 text-bad",
  idle: "border-line bg-ink-2/60 text-muted",
} as const

export function HudChip({ children, tone = "idle", className = "" }: HudChipProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-mono text-[11px] tracking-wide ${toneClass[tone]} ${className}`.trim()}
    >
      {children}
    </span>
  )
}
