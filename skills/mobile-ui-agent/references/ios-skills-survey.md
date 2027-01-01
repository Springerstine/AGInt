# iOS agent skills this guide was distilled from

Catalog from [@jaimintf](https://x.com/jaimintf/status/2101017883870667052)
(September 2026): five packs that “feel almost illegal” for iOS agents.
They are correct for mobile UI work. Steal structure and hard rules; install
the upstream packs when you need full leaf depth. Do not paste entire
upstream `SKILL.md` files into AGInt — keep this router thin.

## Layout patterns to keep

Same Cursor layout as the Bonsai skills ([addyosmani cursor-setup](https://github.com/addyosmani/agent-skills/blob/HEAD/docs/cursor-setup.md)):

- One folder per skill: `SKILL.md` with YAML `name` + `description`
- Workflows in `skills/<name>/` and `.cursor/skills/<name>/` (symlink)
- Thin always-on rule; tables and install commands in the skill + `references/`

## 1. Best practices — [expo/skills](https://github.com/expo/skills)

Entry point: `expo-overview` routes vague Expo/EAS asks to leaf skills
(`expo-router`, `expo-native-ui`, `expo-animation`, `eas-*`, …).

Steal:

- Confirm Expo/EAS before loading Expo skills (bare RN without `expo` is different)
- Goal → skill map, then trust the leaf skill
- Prefer `@expo/ui` native components before rebuilding controls
- Shared setup rules live in the overview, not duplicated in every leaf

Discard for AGInt:

- Full EAS billing / Observe leaf content unless the user is shipping stores
- Eval-harness and plugin marketplace install paths (document install once)

## 2. App design — [Appllama/appllama-skills](https://github.com/Appllama/appllama-skills)

Pair: `appllama-usage` (MCP research) + `appllama-app-design-skill` (build bar).

Steal:

- Study real top-grossing screens before drawing
- Expo Router + Reanimated + Gesture Handler + FlashList + `expo-image` baseline
- Native fidelity: semantic colors, continuous corners, SF Symbols, safe areas
- Navigation grammar: push vs replace, modal vs sheet, one-way doors, tabs as peers
- Anti-slop bans (AI-default purple glow, emoji chrome, mixed radii)
- Motion frequency gate + UI-thread springs + Reduce Motion
- Simulator / full-motion verification, not screenshot-only “done”

Discard:

- Requiring Appllama Pro MCP for every job (design bar works without it)
- Reproducing Appllama watermarks or 1:1 competitor pixels

## 3. Animations — [emilkowalski/skills](https://github.com/emilkowalski/skills)

Core mobile leaf: `animate-expo`. Web sibling: `animate`. Also `review-animations`,
`improve-animations`, `apple-design`, `mobile-native`.

Steal:

- Decide *whether* to animate before *how*
- No hover on mobile — press / position / nothing
- Keep motion on the UI runtime (Reanimated worklets), not JS per-frame
- Gesture velocity handoff into springs
- Taste rules (ease-out for enters, etc.) that agents routinely get wrong

Discard:

- Web-only Sonner / library-picker leaves unless the task is web toast UI
- The “initial response only” greeting pattern for AGInt chat (Bonsai should
  answer the user’s ask, not wait for a second prompt)

## 4. Performance — [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills)

Mobile leaf: `react-native-skills` (FlashList, Reanimated, native navigators,
`expo-image`, Pressable, safe areas). Web: `react-best-practices`,
`web-design-guidelines`.

Steal:

- Priority-ordered rule categories (lists first, then animation, navigation)
- FlashList for large lists; memoize items; stabilize callbacks
- Animate transform/opacity; native stack/tabs; Pressable over TouchableOpacity
- Monorepo: keep native deps in the app package

Discard:

- Vercel deploy / claimable / CLI-with-tokens leaves for local AGInt work
- Next.js waterfall rules when the target is Expo (use RN leaf instead)

## 5. SwiftUI — [twostraws/SwiftUI-Agent-Skill](https://github.com/twostraws/SwiftUI-Agent-Skill)

Skill: `swiftui-pro` with reference files for API, views, data, navigation,
design, accessibility, performance, Swift hygiene.

Steal:

- Review against modern APIs (`foregroundStyle` over `foregroundColor`)
- Accessibility as a first-class pass (VoiceOver, Dynamic Type, Reduce Motion)
- Report genuine problems only; before/after fixes; prioritize impact
- New apps: modern deployment target + Swift concurrency; avoid surprise UIKit

Discard:

- Dumping every reference file into AGInt — point agents at upstream install
- Treating SwiftUI Pro as the Expo path (different stack)

## What AGInt adds

- Ties mobile generation to decision kernel classification + Bonsai `--agent` without
  loading design models onto the 4080 Super
- Dual install path: `skills/mobile-ui-agent` (portable) ↔ `.cursor/skills/`
  (Cursor agent)
- Catalog cards in the AGInt console `#skills` section so humans see the same
  five sources the agent skill was distilled from
