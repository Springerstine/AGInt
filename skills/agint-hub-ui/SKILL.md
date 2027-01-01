---
name: agint-hub-ui
description: >
  AGInt hub web UI/UX — operable Iron Man operator HUD. Use when restyling or
  building Chat, Home, Orchestrator, Inbox, Settings, Docs, HubShell, or any
  src/components/* hub surface; when changing design tokens, fonts, motion, or
  HUD chrome; or when the user asks for operator HUD / HUD / cyan glass look. Do not
  use for Expo/RN/SwiftUI (mobile-ui-agent) or Bonsai install (run-bonsai2).
---

# AGInt hub UI — operable operator HUD

AGInt’s product UI (`#chat`, `#home`, `#orchestrator`, `#inbox`, `#settings`,
`#docs`) is a **dark, cyan-glass heads-up display**: cinematic enough to feel
like Iron Man, sparse enough to use daily. Progressive disclosure beats movie
clutter. Tokens live in `src/index.css`; primitives in `src/components/hud/`.

## When this skill applies

- Any hub/web console change under `src/App.tsx`, `src/components/`, `src/index.css`
- User asks for operator HUD, HUD, Iron Man, cyan glow, systems chrome, or hub restyle
- New panels, chips, status indicators, or chat chrome on the hub SPA

## When it does not

- Expo / React Native / iOS / SwiftUI → `mobile-ui-agent`
- Bonsai install / serve → `run-bonsai2`
- decision kernel classify / route → `kernel-bonsai-handoff`
- Inventing voice wake-word, Electron widgets, or fake suit telemetry
  (floating shell → `desktop/` Tauri app, not this skill)

## Decision tree

```
Hub / web UI work?
├─ Tokens, fonts, global atmosphere → references/hud-tokens.md + src/index.css
├─ New panel / chip / status / wave → src/components/hud/* + references/components.md
├─ Route surface (Chat, Home, …) → page recipe in references/components.md
└─ Tempted by purple glow, card soup, scanline spam → references/anti-patterns.md
```

## Hard rules

1. **Tokens only** — no ad-hoc hex outside `@theme` / HUD primitives.
2. **Progressive disclosure** — idle = brand + route + one status; densify on activity.
3. **Chrome vs prose** — HUD mono + brackets for chrome/metrics; readable sans for chat/docs body.
4. **One accent family** — cyan primary (`moss` token = cyan), amber caution (`copper` token), green/red semantic only.
5. **Motion budget** — breathe on status orb, soft scan on active panels, stream wave while generating; honor `prefers-reduced-motion`.
6. **Angular glass, not soft card soup** — prefer bracketed `HudPanel` over `rounded-2xl` pill stacks.
7. **Real AGInt data** — chips bind to hub health (decision kernel, Bonsai, VRAM, HA, runs), not fake movie telemetry.
8. **Dark-only** — no light theme in this pass.

Token alias note: Tailwind classes still say `moss` / `copper` for migration; their CSS values are cyan / amber. Prefer semantic names in new code (`text-moss` = primary cyan).

## Done when

| Gate | Pass |
| --- | --- |
| Visual | `#chat` `#home` `#orchestrator` `#inbox` `#settings` `#docs` look like one HUD |
| Motion | `prefers-reduced-motion: reduce` disables breathe/scan/wave |
| Lint | `npm run lint` exit 0 |
| Selftest | `npm run handoff:selftest` exit 0 (routing goldens unchanged) |

## Read next

- [references/hud-tokens.md](references/hud-tokens.md)
- [references/components.md](references/components.md)
- [references/anti-patterns.md](references/anti-patterns.md)
