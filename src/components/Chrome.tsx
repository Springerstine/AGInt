import { GITHUB_SKILLS, LINKS, MOBILE_UI_SKILLS, type SkillCard } from "../data"
import { HudArc } from "./hud"

const NAV = [
  { href: "#chat", label: "Chat" },
  { href: "#orchestrator", label: "Orchestrator" },
  { href: "#settings", label: "Settings" },
  { href: "#docs", label: "Docs" },
  { href: "#fit", label: "Will it fit" },
  { href: "#rules", label: "Hard rules" },
  { href: "#stuck", label: "Processing 0%" },
  { href: "#vram", label: "VRAM planner" },
  { href: "#commands", label: "Commands" },
  { href: "#setup", label: "Setup" },
  { href: "#serve", label: "Serve & agents" },
  { href: "#skills", label: "Agent skills" },
  { href: "#fix", label: "Troubleshooting" },
]

export function TopNav() {
  return (
    <header className="sticky top-0 z-20 border-b border-line/80 bg-ink/85 backdrop-blur-md">
      <div className="relative z-10 mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5 md:px-6">
        <a href="#top" className="flex items-center gap-2.5 no-underline">
          <HudArc size="sm" />
          <span className="font-display text-base font-semibold tracking-[0.12em] text-paper uppercase">
            AGInt
          </span>
        </a>
        <nav className="hidden gap-3 font-mono text-[12px] tracking-wide text-muted lg:flex">
          {NAV.map((item) => (
            <a key={item.href} href={item.href} className="hover:text-moss">
              {item.label}
            </a>
          ))}
        </nav>
        <a
          href={LINKS.demo}
          className="hidden rounded-sm border border-moss/40 px-3 py-1 font-mono text-[11px] text-moss hover:bg-moss/10 sm:inline"
        >
          Official demo
        </a>
      </div>
      <nav className="relative z-10 flex gap-3 overflow-x-auto border-t border-line px-4 py-2 font-mono text-[11px] text-muted lg:hidden">
        {NAV.map((item) => (
          <a key={item.href} href={item.href} className="whitespace-nowrap">
            {item.label}
          </a>
        ))}
      </nav>
    </header>
  )
}

function SkillGrid({ skills }: { skills: SkillCard[] }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {skills.map((skill) => (
        <article
          key={`${skill.repo}-${skill.name}`}
          className="hud-panel hud-brackets p-4"
        >
          <p className="font-mono text-[11px] text-copper">{skill.repo}</p>
          <h3 className="mt-1 font-display text-xl tracking-wide">{skill.name}</h3>
          <p className="mt-2 text-sm leading-6 text-muted">{skill.takeaway}</p>
          <a
            href={skill.url}
            className="mt-3 inline-block text-sm text-moss hover:underline"
          >
            Open source
          </a>
        </article>
      ))}
    </div>
  )
}

export function SkillSurvey() {
  return (
    <div className="space-y-10">
      <div>
        <h3 className="font-display text-2xl tracking-wide">Local LLM / Bonsai runtime</h3>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
          Distilled into{" "}
          <span className="font-mono text-paper">skills/run-bonsai2</span>{" "}
          and{" "}
          <span className="font-mono text-paper">skills/kernel-bonsai-handoff</span>
          .
        </p>
        <div className="mt-4">
          <SkillGrid skills={GITHUB_SKILLS} />
        </div>
      </div>
      <div>
        <h3 className="font-display text-2xl tracking-wide">Hub web UI</h3>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
          Operable operator HUD conventions live in{" "}
          <span className="font-mono text-paper">skills/agint-hub-ui</span>.
        </p>
      </div>
      <div>
        <h3 className="font-display text-2xl tracking-wide">iOS / mobile UI</h3>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
          Five packs from{" "}
          <a
            href="https://x.com/jaimintf/status/2101017883870667052"
            className="text-moss hover:underline"
          >
            @jaimintf
          </a>
          , distilled into{" "}
          <span className="font-mono text-paper">skills/mobile-ui-agent</span>{" "}
          (symlinked under{" "}
          <span className="font-mono text-paper">.cursor/skills/</span>).
        </p>
        <div className="mt-4">
          <SkillGrid skills={MOBILE_UI_SKILLS} />
        </div>
      </div>
    </div>
  )
}

