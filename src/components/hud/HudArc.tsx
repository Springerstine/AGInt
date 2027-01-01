type HudArcProps = {
  size?: "sm" | "md"
  active?: boolean
  className?: string
  title?: string
}

const sizeClass = {
  sm: "h-2.5 w-2.5",
  md: "h-3.5 w-3.5",
} as const

/** Breathing systems-online indicator (cyan arc LED). */
export function HudArc({
  size = "sm",
  active = true,
  className = "",
  title = "Systems online",
}: HudArcProps) {
  return (
    <span
      title={title}
      aria-hidden
      className={[
        "inline-block shrink-0 rounded-full bg-moss shadow-[0_0_10px_rgba(0,212,255,0.55)]",
        sizeClass[size],
        active ? "hud-breathe" : "opacity-40",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    />
  )
}
