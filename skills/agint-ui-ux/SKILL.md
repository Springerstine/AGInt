---
name: agint-ui-ux
description: >
  Use when you design, change, or review any AGInt user-facing surface: hub
  SPA, Tauri floating shell, CLI and console output, HTTP/API errors, MCP
  tool text, generated file chips, docs, or other user-facing copy. Load
  ux-laws, ui-deslop, and unslop first. This skill adds project rules and
  never weakens those three.
---

# AGInt UI/UX

Load `ux-laws`, `ui-deslop`, and `unslop` before this skill. Those three own
the shared design laws, visual-slop checks, and prose rules. This file adds
AGInt surfaces, tone, and do/don't rules. If a rule here conflicts with one
of those three, follow the stricter rule.

Hub visual work still follows `skills/agint-hub-ui/SKILL.md`. Mobile
generation still follows `skills/mobile-ui-agent/SKILL.md`. Do not rewrite
those skills from this file.

## Surfaces

- Hub SPA on the classified front door (`:8080` after `./deploy`, or
  `https://agint.local` when Hub LAN is on). Hash routes: `#chat`, `#home`,
  `#orchestrator`, `#inbox`, `#settings`, `#docs`, plus `#pair` for device
  pairing. Optional Vite docs/dev mirror on `:43173` (`npm run dev`).
- Hub chrome and tokens live in `src/index.css` and `src/components/hud/`.
  Page panels live in `src/components/` (`Chat`, `Home`, `OrchestratorPanel`,
  `Inbox`, `Settings`, `Devices`, `QuestionCard`).
- Optional Windows floating shell in `desktop/` (Tauri 2 + WebView2). Widget
  mode loads `#chat?chrome=widget`. HUD mode loads `#chat`. Fallback HTML
  tells the operator to run `./deploy` when the hub is down.
- CLI helpers: `./setup`, `./deploy`, `./settings`,
  `npm run handoff`, `npm run mcp:server`, `scripts/smoke-chat.sh`,
  `scripts/smoke-handoff.sh`.
- HTTP on the hub: OpenAI-compatible `POST /v1/chat/completions`, llama.cpp
  `POST /completion`, classification `POST /handoff/route`, plus
  `/handoff/settings`, `/handoff/devices/*`, `/handoff/runs`,
  `/handoff/memory`, `/handoff/decide`, `/handoff/home/*`, `/handoff/files`,
  `/handoff/inbox`, `/health`.
- MCP stdio server (`npm run mcp:server`) exposes file and memory tools.
  Optional MCP client tools are namespaced `mcp__<server>__<tool>`.
- Generated artifacts: chat download chips for files written under
  `data/files/` and served from `/handoff/files/<name>`.
- Docs: `README.md`, `AGENTS.md`, `docs/*.md`, `desktop/README.md`, and the
  `#docs` route (VRAM planner and install notes).
- Internal llama.cpp UI on `:18080` is Bonsai only. It is not the product
  UI. Do not restyle it as AGInt.

## Users

- The machine owner runs setup, deploy, and settings on the GPU PC.
- Paired phones on the private LAN use the same hub after invite and pair.
- Coding agents read `AGENTS.md` and the skills folders. They are not the
  product user, but they write the copy the product user sees.

## Visual identity and output style

- Product UI is a dark, cyan-glass HUD. Tokens, fonts, motion, and
  anti-patterns are in `skills/agint-hub-ui`. Display font is Orbitron.
  Body is IBM Plex Sans. Mono chrome is Share Tech Mono.
- Keep one accent family: cyan primary (`moss` token), amber caution
  (`copper` token), green and red for semantic state only.
- HUD mono and brackets are for chrome and metrics. Chat and docs body use
  readable sans.
- Status chips bind to real hub health (classifier, generator, VRAM, Home
  Assistant, runs). Do not invent telemetry.
- Dark-only unless the product later adds a light theme.
- CLI output names the program, ports, and next URL. Example lines already
  in `src/deploy.ts` and `src/handoff-cli.ts`: hub URL, bind flags, OpSec
  reminder, and the chat path `http://127.0.0.1:8080/#chat`.

## Key components and patterns

- Idle hub shows brand, current route, and one status. Densify when a run
  is active. See progressive disclosure in `agint-hub-ui`.
- Chat streams tokens on plain turns. Tool turns buffer until tools finish.
  File results render as download chips.
- `ask_user` pauses a tool turn and shows `QuestionCard` (1 to 4 questions).
  Answers resume the run. See `docs/QUESTIONS.md`.
- Settings writes `.env` and can restart deploy. Device pairing uses owner
  claim on loopback, then invite codes for phones.
- Home (`#home`) proxies Home Assistant through the hub. The browser does
  not call Home Assistant directly. The token stays server-side.
- Inbox (`#inbox`) is the human review queue for overnight loop leftovers.
- Errors on the HTTP API use `{ error: { message } }` with a concrete
  cause, for example `Invalid JSON body` or `Use GET or PUT /handoff/settings`.

## Tone

- Write operator copy in plain words. Name the port, the command, and the
  next step.
- Keep product names the repo already uses: AGInt, decision kernel, Bonsai 2, hub.
- Errors name the failed action or the missing input. Do not replace them
  with a generic failure line.
- Docs may keep install commands and path tables. User-facing hub copy
  should stay shorter than the runbook.
- Run `unslop` on new docs, hub strings, CLI lines, and PR text.

## Accessibility

- Keep `lang="en"` and the viewport meta in `index.html`.
- Pair visible labels with inputs on Settings, pairing, and question cards.
- Honor `prefers-reduced-motion` for HUD breathe, scan, and stream wave.
- Do not rely on color alone for status. Pair chips with text.
- Test keyboard use on chat send, settings apply, pairing, and inbox
  accept/reject before claiming a flow is done.

## Do

- Load `ux-laws`, `ui-deslop`, `unslop`, and this skill before UI, UX,
  visual, or user-facing text work.
- For hub SPA restyles, also load `skills/agint-hub-ui/SKILL.md` and its
  references.
- For Expo, React Native, iOS, or SwiftUI generation, also load
  `skills/mobile-ui-agent/SKILL.md`.
- Keep Bonsai and decision kernel on loopback in any copy that describes networking.
  Hub LAN is private RFC1918 plus device pairing. Do not tell the user to
  port-forward the hub.
- Show real empty, loading, and error states for chat, Home, inbox, and
  settings.
- Keep download chip labels tied to the real file name.
- Mark cloud or mock-only behavior when the GPU stack is not running.

## Don't

- Do not weaken `ux-laws`, `ui-deslop`, or `unslop`.
- Do not invent a second visual system beside the HUD tokens.
- Do not put llama.cpp `:18080` forward as the product chat UI.
- Do not print secrets, tokens, or `.env` values in UI, CLI, logs, or docs.
- Do not echo `HA_TOKEN`, hosted classifier keys, or session cookies in status JSON
  or settings screens.
- Do not add fake movie telemetry, emoji chrome, or purple glow. Those
  fails are already listed in `agint-hub-ui` and `ui-deslop`.
- Do not treat the Vite mock on `:43173` as proof that `./deploy`, decision kernel, or
  Bonsai are healthy.

## Evidence

Read from this repository:

- `README.md`, `AGENTS.md`, `index.html`, `desktop/README.md`
- `src/App.tsx`, `src/index.css`, `src/components/`, `src/handoff-cli.ts`,
  `src/deploy.ts`, `src/handoff-server.ts`
- `skills/agint-hub-ui/SKILL.md`, `skills/mobile-ui-agent/SKILL.md`
- `docs/QUESTIONS.md`, `docs/HOME.md`, `docs/MCP.md`

# Additions to skills/agint-ui-ux/SKILL.md

Status: proposed text for future work. Append the section below to the end of `skills/agint-ui-ux/SKILL.md`. Do not create a new skill. Do not change the existing sections, except to add the combined app as a surface if a later review asks for it.

The owner decided on 2027-01-01 at 11:02 AM ET to extend the existing file.

---

## Combined app: AGInt with Meldilorn

Use this section when you design, change or review the combined desktop app, where AGInt is the UI and Meldilorn is the local backend. Load `ux-laws`, `ui-deslop` and `unslop` first. This section adds project rules and never weakens them.

Design details and mockups: `docs/integration/03-ui-ux.md`.

### Layout

- Use layout A: an icon rail (`rail`, 72 px) and a channel column (`channels`, 240 px) that can collapse.
- The rail lists modules: General chat, Math research, Eldila storage, Simulations and Projects.
- The channel column shows the channels of the selected module.
- A simulation opens as a tab or split pane (`sim-pane`) in the same workspace. It can split, maximize and close. Never open it in a separate OS window.

### Panel ids

- Use `rail`, `channels`, `chat`, `composer`, `board`, `issue-panel`, `cmdk` and `sim-pane`.
- Set `id` and `data-panel` to the same value on each panel.
- A module manifest refers to panels by these ids. Do not rename an id without a manifest change.

### Components

- Rail: round module icons, a ring on the selected icon, an unread badge and a tooltip with the module name.
- Channels: module title, find field, section headers and a cyan bar on the selected channel.
- Chat: user messages on the right, agent messages on the left, a streaming cursor, **Stop**, and code blocks with a language label and **Copy**.
- Action row: **Edit**, **Branch** with a switcher, **Regenerate** and **Copy**. A simulation card opens the simulation pane.
- Composer: attach, agent selector and send. Enter sends. Shift Enter adds a new line.
- Projects: cycle header with progress, List and Board toggle, columns, issue cards, issue detail side panel and command palette.
- Simulation pane: tab strip, draggable divider, maximize, close, **Play**, **Pause**, **Step**, **Reset**, timeline scrubber and parameters.

### Rules

- Use the tokens in `src/index.css` only.
- Keep the HUD look: dark navy, cyan accent, monospace labels and corner brackets on key panels.
- Keep one primary action in solid cyan in each area.
- Keep every part in house and local. Show no sync badges, integrations or external services.
- Use plain words. Show status as text, for example "paused" or "LOCAL".
- Mark demo numbers as example data.
- Keep body text contrast at least 4.5:1. Do not use muted text on the selected fill. Do not use cyan dim for text.
- Show a 2 px cyan focus ring on every focusable control.
- Do not show state with color alone. Honor `prefers-reduced-motion`.
- Do not use emojis as icons or pulsing status dots.
- Do not invent telemetry or statistics.
