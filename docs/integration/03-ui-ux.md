# UI/UX: AGInt workspace with layout A

Status: design for future work. The owner chose layout A on 2027-01-01 at 11:02 AM ET.

The global UI/UX layer is `ux-laws`, `ui-deslop` and `unslop`. The project rules extend `skills/agint-ui-ux/SKILL.md`. See [combined app rules](../../skills/agint-ui-ux/SKILL.md).

## Layout A

Layout A has two columns on the left.

- `rail`: a fixed icon rail, 72 px wide. It shows one round icon for each module.
- `channels`: a channel column, 240 px wide. It shows the channels of the selected module. It can collapse.

The two columns use 312 px when the channel column is open.

Pros: each module keeps its channel list visible, and the column can collapse to give the chat more width.

Cons: the two columns use 312 px even when a module has few channels.

Layout B used one combined sidebar tree with an icon-only mode. It was rejected.

Modules in the rail, from top to bottom in the mockups: General chat, Math research, Eldila storage, Simulations and Projects.

## Mockups

All mockups use example data. The PNGs are 3200 x 2000 pixels (2x).

| Mockup | Shows |
|---|---|
| [01-main-chat.png](mockups/01-main-chat.png) | Main chat in Math research. Rail, channels, streaming reply, code block, action row, simulation card and composer. |
| [02-projects-board.png](mockups/02-projects-board.png) | Projects board with the cycle header, the List and Board toggle, five columns and a list view inset. |
| [03-issue-panel-cmdk.png](mockups/03-issue-panel-cmdk.png) | Issue detail side panel on the right and the command palette in the center. |
| [04-sim-pane.png](mockups/04-sim-pane.png) | Tab strip and split view, with chat on the left and the simulation pane on the right. |
| [05-layout-A.png](mockups/05-layout-A.png) | Wireframe of layout A, the chosen layout. |
| [06-layout-B.png](mockups/06-layout-B.png) | Wireframe of layout B, the rejected layout. |

![Main chat in Math research](mockups/01-main-chat.png)

![Projects board](mockups/02-projects-board.png)

![Issue panel and command palette](mockups/03-issue-panel-cmdk.png)

![Simulation pane beside chat](mockups/04-sim-pane.png)

![Layout A wireframe](mockups/05-layout-A.png)

![Layout B wireframe](mockups/06-layout-B.png)

## Panel map

| Panel id | Mockups | Content |
|---|---|---|
| `rail` | 01, 02, 03, 04 | Far-left module icons |
| `channels` | 01, 02, 03, 04 | Channel list of the selected module, with a find field and section headers |
| `chat` | 01, 04 | Chat messages and header |
| `composer` | 01, 04 | Input, attach, agent selector and send. A sub-panel of `chat`. |
| `board` | 02, 03 | Projects board with the cycle header |
| `issue-panel` | 03 | Issue detail side panel |
| `cmdk` | 03 | Command palette. A sub-panel. |
| `sim-pane` | 04 | Viewport, controls, timeline and parameters |

## Screens

### Chat (01)

- User messages sit on the right. Agent messages sit on the left.
- A streaming reply shows a cursor and a **Stop** button.
- A code block shows the language label and **Copy**.
- The action row has **Edit**, **Branch** with a switcher (for example 2/3), **Regenerate** and **Copy**.
- A simulation card has **Open simulation pane**.
- The composer shows "Enter to send" and "Shift Enter for a new line".

### Projects board (02)

- The header shows the cycle name, its dates and its progress.
- The **List** and **Board** toggle switches the view.
- The board has the columns Backlog, Todo, In progress, In review and Done.
- Each card shows the issue id, title, priority, labels, estimate and assignee initials.
- The channel column lists views, cycles and labels.

### Issue panel and command palette (03)

- The issue panel shows status, priority, assignee, cycle, labels, description, sub-issues and activity.
- The palette groups results into actions, issues and navigation. It shows the shortcut for each result.

### Simulation pane (04)

- A tab strip holds chat tabs and simulation tabs. A **+** button adds a tab.
- The pane header shows the run name, its state as text (for example "paused"), maximize and close.
- The viewport shows the rendered result.
- Controls: **Play**, **Pause**, **Step** and **Reset**.
- The timeline scrubber shows the current frame.
- The parameters panel lists the run parameters and **Apply and reset**.

## Color tokens

Source: `src/index.css`, `@theme` block.

| Role | Token | Value |
|---|---|---|
| Page background | `--color-ink` | #020810 |
| Elevated background, top bar, channel column | `--color-ink-2` | #0a1628 |
| Panel | `--color-panel` | #0f1d35 |
| Lines and borders | `--color-line` | #1a3a52 |
| Primary accent, cyan | `--color-moss` | #00d4ff |
| Primary dim | `--color-moss-dim` | #0088aa |
| Caution, amber | `--color-copper` | #ff6b00 |
| Body text | `--color-paper` | #e0f4ff |
| Secondary text | `--color-muted` | #6b8a9e |
| Warn | `--color-warn` | #f0c36e |
| Bad | `--color-bad` | #ef8b7a |

Computed or assumed values from Design review:

| Use | Value | Status |
|---|---|---|
| Glass panel fill | #0b172b | Computed: panel at 72% over ink |
| Selected and user bubble fill | #09334b | Computed: cyan at 15% over glass |
| Channel and control text | #b9d3e3 | Assumed |
| Heat-map ramp | #0a1628, #0b4f78, #00a6d6, #f0c36e, #ff6b00 | Assumed ramp |

## Font tokens

| Role | Token | Font |
|---|---|---|
| Brand and titles | `--font-display` | Orbitron |
| Body and chat text | `--font-sans` | IBM Plex Sans |
| Labels, chrome and code | `--font-mono` | Share Tech Mono |

## Contrast

WCAG ratios computed by Design review.

| Text | On ink | On ink-2 | On glass | On panel | On selected |
|---|---|---|---|---|---|
| paper #e0f4ff | 17.76 | 16.02 | 15.84 | 14.87 | 11.69 |
| #b9d3e3 | 12.91 | 11.65 | 11.51 | 10.81 | 8.50 |
| muted #6b8a9e | 5.51 | 4.97 | 4.91 | 4.61 | 3.63 |
| cyan #00d4ff | 11.35 | 10.24 | 10.12 | 9.51 | 7.48 |

Do not use muted text on the selected fill, because 3.63 is below 4.5. Do not use `--color-moss-dim` for text.

## Accessibility

- Body text contrast is at least 4.5:1. Large text is at least 3:1.
- Every focusable control shows a 2 px cyan focus ring.
- Status is text, not color alone.
- Motion honors `prefers-reduced-motion`.
- The app is keyboard-first.

## Open UI items

- The shortcut set, and the Cmd K or Ctrl K label for each platform. [UNVERIFIED]
- The default placement of a new simulation pane. [UNVERIFIED]
- A separate mark for the combined app, if wanted. [UNVERIFIED]
