import { useState } from "react"
import { CodeBlock } from "./CodeBlock"

export function ShellTabs({
  panes,
  defaultId,
}: {
  panes: { id: string; label: string; code: string }[]
  defaultId?: string
}) {
  const [id, setId] = useState(defaultId ?? panes[0]?.id)
  const pane = panes.find((item) => item.id === id) ?? panes[0]

  if (!pane) return null

  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-1">
        {panes.map((item) => {
          const active = item.id === pane.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setId(item.id)}
              className={`rounded-sm border px-3 py-1 font-mono text-[11px] ${
                active
                  ? "border-moss/50 bg-moss/10 text-moss"
                  : "border-line text-muted hover:text-paper"
              }`}
            >
              {item.label}
            </button>
          )
        })}
      </div>
      <CodeBlock code={pane.code} label={pane.id} />
    </div>
  )
}
