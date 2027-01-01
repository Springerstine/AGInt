import type { ReactNode } from "react"

type HudPanelProps = {
  children: ReactNode
  className?: string
  active?: boolean
  brackets?: boolean
}

export function HudPanel({
  children,
  className = "",
  active = false,
  brackets = true,
}: HudPanelProps) {
  const classes = [
    "hud-panel",
    brackets ? "hud-brackets" : "",
    active ? "hud-scan hud-glow" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ")

  return <div className={classes}>{children}</div>
}
