type HudStreamWaveProps = {
  active?: boolean
  className?: string
}

/** Generation-reactive bar under the composer. */
export function HudStreamWave({ active = false, className = "" }: HudStreamWaveProps) {
  if (!active) return null

  const bars = [0.4, 0.75, 1, 0.55, 0.9, 0.35, 0.8, 0.6, 1, 0.45, 0.7, 0.95]

  return (
    <div
      className={`flex h-4 items-end justify-center gap-0.5 ${className}`.trim()}
      aria-hidden
    >
      {bars.map((scale, i) => (
        <span
          key={i}
          className="hud-wave-bar w-0.5 origin-bottom rounded-sm bg-moss"
          style={{
            height: "100%",
            transform: `scaleY(${scale})`,
            animationDelay: `${i * 0.07}s`,
          }}
        />
      ))}
    </div>
  )
}
