import { HudArc } from "./hud"

const HUB_NAV = [
  { href: "#chat", label: "Chat" },
  { href: "#home", label: "Home" },
  { href: "#orchestrator", label: "Orchestrator" },
  { href: "#inbox", label: "Inbox" },
  { href: "#settings", label: "Settings" },
  { href: "#docs", label: "Docs" },
]

export function HubNav({ active }: { active: string }) {
  return (
    <header className="sticky top-0 z-20 shrink-0 border-b border-line/80 bg-ink/90 backdrop-blur-md">
      <div className="relative z-10 mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-2.5 md:max-w-5xl md:px-6">
        <a href="#chat" className="flex items-center gap-2.5 no-underline">
          <HudArc size="sm" />
          <span className="font-display text-base font-semibold tracking-[0.12em] text-paper uppercase">
            AGInt
          </span>
        </a>
        <nav className="flex gap-0.5 overflow-x-auto font-mono text-[12px] tracking-wide">
          {HUB_NAV.map((item) => {
            const on =
              active === item.href.slice(1) || (active === "" && item.href === "#chat")
            return (
              <a
                key={item.href}
                href={item.href}
                className={
                  on
                    ? "rounded-sm border border-moss/40 bg-moss/15 px-2.5 py-1.5 text-moss"
                    : "rounded-sm border border-transparent px-2.5 py-1.5 text-muted hover:border-line hover:text-paper"
                }
              >
                {item.label}
              </a>
            )
          })}
        </nav>
      </div>
    </header>
  )
}
