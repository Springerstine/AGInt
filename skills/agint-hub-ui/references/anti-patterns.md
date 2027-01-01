# HUD anti-patterns

Do **not** ship these in the AGInt hub:

1. **Movie clutter** — wall-to-wall scanlines, fake targeting reticles, endless
   orbiting wireframes that hide the task.
2. **Purple / indigo AI glow** — default generative-UI look. Accent is cyan only.
3. **Soft card soup** — stacks of `rounded-2xl` + multi-layer shadows with no
   brackets. Prefer `HudPanel`.
4. **Emoji as chrome** — no rocket / robot / sparkle icons in nav or chips.
5. **Fake telemetry** — do not invent CPU/suit numbers. Use decision kernel, Bonsai, VRAM,
   HA, run state from the hub.
6. **Serif editorial titles** — Fraunces is retired; display is Orbitron.
7. **Light theme** — operable HUD is dark-only unless product explicitly adds one.
8. **Ignoring reduced motion** — every breathe/scan/wave must respect
   `prefers-reduced-motion`.
9. **Ad-hoc hex** — no `#00D4FF` in TSX; use `text-moss` / tokens.
10. **Voice / Electron scope creep** — wake-word and Electron shells are out of
    scope for hub UI skill work. Floating/frameless chrome belongs in
    `desktop/` (Tauri + WebView2), not in SPA token restyles.
