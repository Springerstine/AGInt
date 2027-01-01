# HUD tokens

Source of truth: `src/index.css` `@theme`. Classes like `bg-ink`, `text-moss`,
`border-copper` map to these values.

## Palette

| Role | Token / utility | Value |
| --- | --- | --- |
| Page | `--color-ink` / `bg-ink` | `#020810` |
| Elevated | `--color-ink-2` / `bg-ink-2` | `#0a1628` |
| Panel | `--color-panel` / `bg-panel` | `#0f1d35` |
| Line | `--color-line` / `border-line` | `#1a3a52` (≈ cyan 20%) |
| Primary (cyan) | `--color-moss` / `text-moss` | `#00D4FF` |
| Primary dim | `--color-moss-dim` | `#0088AA` |
| Caution (amber) | `--color-copper` / `text-copper` | `#FF6B00` |
| Body text | `--color-paper` / `text-paper` | `#E0F4FF` |
| Secondary | `--color-muted` / `text-muted` | `#6B8A9E` |
| Warn | `--color-warn` | `#F0C36E` |
| Bad | `--color-bad` | `#EF8B7A` |

Legacy names `moss` / `copper` are intentional aliases so existing class strings
flip with the token rewrite. New copy may still say “cyan” / “amber” in prose.

## Typography

| Role | CSS var | Font |
| --- | --- | --- |
| Brand / titles | `--font-display` | Orbitron |
| HUD labels / metrics | `--font-mono` | Share Tech Mono |
| Chat / docs body | `--font-sans` | IBM Plex Sans |

Loaded in `index.html` from Google Fonts.

## Radius

Prefer sharper HUD chrome:

- Controls: `rounded-sm` / `rounded-md`
- Panels: `rounded-md` + `.hud-brackets` (not `rounded-2xl` cards)
- Chips: `rounded-sm` or slight `rounded`
- Avoid `rounded-full` except for the status arc / LED dots

## Glow & glass

| Utility | Use |
| --- | --- |
| `.hud-panel` | Glass border + inset cyan wash |
| `.hud-glow` | Soft outer cyan glow on focus/active |
| `.hud-brackets` | Corner L-marks |
| `.hud-grid` | Faint background grid (body or shell) |
| `.hud-scan` | Soft top-edge scan while panel is “active” |

Shadows (box-shadow via utilities in CSS):

- Soft: `0 0 15px rgba(0, 212, 255, 0.15)`
- Strong: `0 0 30px rgba(0, 212, 255, 0.25)`
- Orb: `0 0 60px rgba(0, 212, 255, 0.4)`

## Motion

| Name | When |
| --- | --- |
| `hud-breathe` | Status arc / online LED |
| `hud-pulse-glow` | Active chip or HA tile pulse |
| `hud-scan` | Active panel edge |
| `hud-wave` | Stream wave under composer while generating |

All animations must pause or disable under:

```css
@media (prefers-reduced-motion: reduce) { … }
```

## Spacing

- Nav strip: compact `py-2` / `py-3`
- Panel padding: `p-4` / `p-5`
- Page max widths unchanged: chat `max-w-6xl`, hub forms `max-w-3xl`→`5xl`, docs `max-w-6xl`
