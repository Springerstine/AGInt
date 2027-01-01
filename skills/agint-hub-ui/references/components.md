# HUD components & page recipes

## Primitives (`src/components/hud/`)

| Component | Role |
| --- | --- |
| `HudPanel` | Bracketed glass container; optional `active` for scan |
| `HudEyebrow` | Mono uppercase tracking label (`text-copper` or `text-moss`) |
| `HudArc` | Breathing systems-online ring (nav brand, chat header) |
| `HudChip` | Live metric chip (ok / warn / bad) |
| `HudStreamWave` | Generation-reactive bar under composer |

Prefer these over one-off bordered `div`s. Keep dependency-free (Tailwind + CSS).

## Shell

- Sticky status strip: brand + `HudArc` + route links
- Active route: cyan inset (`bg-moss/15 text-moss`), not soft pills
- Body sits on `.hud-grid` atmosphere from `index.css`

## Chat (`#chat`)

- Primary HUD plane: conversation pane inside `HudPanel`
- Sessions rail: activity / history side panel
- Composer: status line (`ONLINE` / `THINKING`) + `HudStreamWave` while streaming
- Bubbles: angular (`rounded-md`), user cyan wash, assistant panel glass
- Prose: `font-sans`; chrome: `font-mono`

## Orchestrator (`#orchestrator`)

- Multi-panel systems board: decision kernel / Bonsai / harness / VRAM / runs
- Each section a `HudPanel` with `HudEyebrow` + `HudChip`s
- Bind chips to real health endpoints — never invent suit telemetry

## Home (`#home`)

- HA tiles as HUD modules (`HudPanel` / tile classes)
- Active entity: `hud-pulse-glow` / existing home pulse classes retargeted to cyan

## Inbox / Settings / Devices

- Same eyebrow + panel recipe
- Settings = configuration bay (stacked `HudPanel`s), not rounded card soup
- Alerts: amber (`copper`) banners; errors: `text-bad`

## Docs (`#docs`)

- Same tokens so docs do not feel like a second product
- Hero may use larger `font-display`; body stays `font-sans`
- `Chrome.tsx` TopNav matches HubNav HUD language

## Status language

| State | When |
| --- | --- |
| ONLINE | Hub idle, services up |
| THINKING | Streaming / tool turn |
| DEGRADED | Partial health (warn chips) |
| OFFLINE | Hub unreachable |

Idle chrome stays minimal; only THINKING / DEGRADED densify the strip.
