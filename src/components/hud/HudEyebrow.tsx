import type { ReactNode } from "react"

type HudEyebrowProps = {
  children: ReactNode
  tone?: "cyan" | "amber" | "muted"
  className?: string
}

const toneClass = {
  cyan: "text-moss",
  amber: "text-copper",
  muted: "text-muted",
} as const

export function HudEyebrow({
  children,
  tone = "amber",
  className = "",
}: HudEyebrowProps) {
  return (
    <p
      className={`font-mono text-[11px] uppercase tracking-[0.2em] ${toneClass[tone]} ${className}`.trim()}
    >
      {children}
    </p>
  )
}
