---
name: mobile-ui-agent
description: >
  Build native-feeling mobile UI with AGInt / Bonsai 2 as the generator.
  Use when the user asks for Expo, React Native, iOS, SwiftUI, onboarding,
  paywalls, sheets, tab bars, Reanimated motion, mobile performance, or
  "make it feel native". Distills five iOS agent skill packs (Expo best
  practices, Appllama app design, Emil Kowalski animations, Vercel RN
  performance, SwiftUI Pro) into an AGInt-shaped router. Do not use for
  Bonsai install/serve — that is run-bonsai2.
---

# Mobile UI inside AGInt

AGInt is the orchestrator. decision kernel decides. Bonsai 2 generates. This skill is
for **generation jobs that produce mobile UI** — Expo / React Native screens,
SwiftUI reviews, motion, and mobile performance. It does not replace the
upstream skill packs; it routes AGInt agents to the right bar and steals
structure the same way `run-bonsai2` steals from local-LLM skills.

Source tweet (catalog of the five packs):
[jaimintf / 2101017883870667052](https://x.com/jaimintf/status/2101017883870667052).

## When this skill applies

- User names Expo, React Native, iOS, SwiftUI, EAS, onboarding, paywall, sheet
- User asks to make a screen feel native, polish motion, or fix mobile jank
- Bonsai `--agent` is writing UI code for a phone app (not AGInt's web console)

## When it does not

- Install / serve Bonsai 2 → `run-bonsai2`
- Classify / route / guardrail → `kernel-bonsai-handoff` (decision kernel)
- AGInt web console (`src/App.tsx`, hub surfaces) restyles → `agint-hub-ui`

## Decision tree

```
Mobile / iOS UI work?
├─ Pure SwiftUI (Xcode, no Expo) → SwiftUI Pro bar (see survey)
├─ Expo / React Native / EAS
│  ├─ Vague or multi-step → start at Expo overview (router skill)
│  ├─ Screen / flow / onboarding / paywall → Appllama design bar
│  ├─ Motion / gestures / haptics → Emil animate-expo + Appllama motion laws
│  └─ Lists, scroll jank, FlashList, images → Vercel react-native-skills
└─ Need real top-grossing references → Appllama MCP (optional Pro)
```

## Hard rules (distilled)

1. **Study before you draw.** Prefer real shipping screens over inventing a
   layout. With Appllama MCP: research first, then build. Without it: still
   name the pattern (hero + CTA, form sheet, tab peer) before coding.
2. **Expo Router + TypeScript** is the default RN stack unless the repo
   already differs. Load Expo leaf skills for router / native UI / EAS.
3. **Native controls beat rebuilt ones.** Switch, slider, segmented control,
   date picker, context menus — use platform controls or faithful wrappers.
4. **Semantic colors, light + dark, day one.** Continuous corners
   (`borderCurve: 'continuous'`). SF Symbols / Material Symbols for chrome.
5. **Anti-slop.** No purple-glow CTA defaults, no emoji-as-icons, one accent,
   one grey family, one radius scale. Full state cycles (loading / empty /
   error), not happy-path only.
6. **Motion frequency gate.** 100+/day interactions → platform default or
   nothing. Tabs never slide. Finger-driven motion → springs on the UI
   thread (Reanimated), not JS `setState` per frame. Ship Reduce Motion.
7. **Lists: FlashList.** Images: `expo-image`. Animate transform/opacity.
   Native stack / native tabs over JS navigators when possible.
8. **SwiftUI path:** modern APIs (`foregroundStyle`), accessibility
   (VoiceOver labels, Dynamic Type, Reduce Motion), no surprise UIKit,
   iOS 26 / Swift 6.2 defaults for new apps.
9. **Done means simulator-verified** for flows that move — not a static
   screenshot of the happy path.

## Done when (exit-code + evidence — not “JSX looks fine”)

Mobile UI / Expo work inside this repo or a linked app is finished only when:

| Gate | Command / artifact | Pass |
| --- | --- | --- |
| Lint | `npm run lint` (AGInt) or the app’s lint | exit 0 |
| Typecheck / build | `npm run build` or Expo export / `tsc` | exit 0 |
| Handoff selftest (if AGInt touched) | `npm run handoff:selftest` | exit 0 |
| Evidence | build log path, screenshot, or simulator recording path written to `STATE.md` | file exists |

Do not mark done on a static happy-path screenshot alone when the flow has motion. Respect `AGINT_MAX_AGENT_TURNS` / `AGINT_MAX_WALL_SEC`.

## Install upstream packs (optional, full depth)

This repo ships the distilled router only. For the full leaf skills:

```bash
npx skills@latest add expo/skills --skill '*'
npx skills@latest add appllama/appllama-skills
npx skills@latest add emilkowalski/skills
npx skills@latest add vercel-labs/agent-skills --skill react-native-skills
npx skills@latest add https://github.com/twostraws/SwiftUI-Agent-Skill --skill swiftui-pro
```

Optional Appllama MCP (Pro): `https://mcp.appllama.io/mcp`.

## AGInt wiring

| Piece | Role on a mobile UI job |
| --- | --- |
| **decision kernel** | Still classifies (`code` / `tools` / `thinking_need`). Does not design screens. |
| **Bonsai 2** | Writes the UI. Read this skill before inventing Expo or SwiftUI patterns. |
| **AGInt** | Compiles the reply. Does not merge design taste via a second LLM. |

Keep decision kernel on CPU. Do not load Appllama weights or a second large local model onto the 4080 Super.

## Read next

- [references/ios-skills-survey.md](references/ios-skills-survey.md) — what was stolen from each of the five packs
- Sibling [run-bonsai2](../run-bonsai2/SKILL.md) — generation worker bring-up
- Sibling [kernel-bonsai-handoff](../kernel-bonsai-handoff/SKILL.md) — decision kernel plans; Bonsai generates
