# AGInt client spec

Status: design for future work. Nothing here is built.

Related documents: [ADR-0025](ADR-0025-meldilorn-backend.md), [Roadmap](01-roadmap.md), [UI/UX](03-ui-ux.md), [Meldilorn daemon API spec](https://github.com/Springerstine/Meldilorn/blob/main/docs/integration/02-daemon-api-spec.md), [Meldilorn module manifest spec](https://github.com/Springerstine/Meldilorn/blob/main/docs/integration/03-module-manifest-spec.md).

## Client shape

AGInt is a React UI inside a Tauri v2 shell. The React UI keeps the current HUD look. The Tauri shell holds a thin Rust PQ bridge. All backend logic moves to the Meldilorn daemon.

```mermaid
flowchart LR
  React["React UI"] <-->|"Tauri IPC commands and ipc::Channel"| Bridge["Rust PQ bridge"]
  Bridge <-->|"PQ TLS 1.3 on 127.0.0.1"| Daemon["Meldilorn daemon"]
```

## Tauri PQ bridge

The bridge is the only part of AGInt that talks to the daemon.

Rules:

1. Connect only to `127.0.0.1` on the daemon port.
2. Use TLS 1.3 and require `X25519MLKEM768`. Fail if the daemon does not negotiate it.
3. Pin the daemon certificate by its SHA-384 hash (`listen-cert.sha384`).
4. Send the bearer token (`listen-token`) on every request. Never pass the token to React.
5. Never read secrets from `meldi-keystore`. Secrets stay in Meldilorn.
6. Use no plain Unix socket or named pipe (D2).
7. Push stream events to React through `tauri::ipc::Channel`.

Proposed commands. The names are proposals for Phase 0. [UNVERIFIED]

| Command | Purpose | Daemon route |
|---|---|---|
| `daemon_health` | Check that the daemon is up | `GET /health` |
| `modules_list` | Load the rail and channels | `GET /v1/modules` |
| `channels_list` | Load channels of one module | `GET /v1/modules/{id}/channels` |
| `messages_list` | Load a channel history and its branches | `GET /v1/channels/{id}/messages` |
| `chat_stream` | Send, edit, branch or regenerate, and stream the reply | `POST /v1/channels/{id}/messages:stream` |
| `run_cancel` | Stop a reply that is streaming | `POST /v1/runs/{run_id}:cancel` |
| `module_run` | Start a simulation run | `POST /v1/modules/{id}/runs` |
| `run_render_stream` | Receive scene deltas or frames for a pane | `GET /v1/runs/{run_id}/render` |
| `run_control` | Play, pause, step, reset or change parameters | `POST /v1/runs/{run_id}:control` |
| `run_detach_or_stop` | Close a pane and detach or stop the run | `POST /v1/runs/{run_id}:detach` or `:stop` |
| `projects_*` | Projects module actions | `/v1/projects/...` |

Daemon lifecycle: the daemon is a separate process (D1). [UNVERIFIED] How AGInt starts or finds the daemon is not decided. Options are a manual start, an OS service, or a start by AGInt that does not tie the daemon lifetime to the window.

Error display: when the daemon is down, the UI shows a clear message that names the daemon and the next step. Chat input stays disabled until the daemon answers `/health`.

## Pane layout tree

The workspace is a binary tree.

```text
Node = Split { dir: "row" | "col", ratio: number, a: Node, b: Node }
     | Leaf  { tabs: PaneTab[], activeTabId: string }

PaneTab = { tabId: string, kind: "chat" | "board" | "sim", panelId: string,
            channelId?: string, runId?: string, paneType?: string }
```

Rules:

1. The root starts as one leaf with the chat tab.
2. Opening a simulation adds a tab to the current leaf, or splits the leaf and puts the simulation in the new leaf. This follows the Grok Build terminal pane (D4).
3. A split can be a row or a column. The user can drag the divider to change the ratio.
4. A leaf can hold many tabs. The user can reorder tabs.
5. Maximize shows one leaf in the full workspace area. Restore returns the tree.
6. Close removes the tab. When a leaf has no tabs, the tree removes the leaf and its parent split.
7. A simulation tab binds to one `run_id`.
8. The tree never opens a separate OS window.

[UNVERIFIED] The default placement for a new simulation pane (tab or split to the right) is not decided.

## Panel ids

Each panel sets `id` and `data-panel` to the same value.

| Panel id | Role |
|---|---|
| `rail` | Far-left module icons |
| `channels` | Channel list of the selected module |
| `chat` | Chat messages and header |
| `composer` | Input area inside `chat` |
| `board` | Projects list and board views |
| `issue-panel` | Issue detail side panel |
| `cmdk` | Command palette |
| `sim-pane` | In-app simulation pane |

A module manifest refers to panels by these ids. See the [module manifest spec](https://github.com/Springerstine/Meldilorn/blob/main/docs/integration/03-module-manifest-spec.md).

## Retirement plan

| AGInt component | Action | When |
|---|---|---|
| Python classifier (`src/local-classifier.ts`, `src/classifier-status.ts`, port 18081) | Stop using it for chat | Phase 1 |
| Chat path in `src/handoff-server.ts` | Stop using it | Phase 1 |
| Routing packs (`src/decide/*`) | Stop using them | Phase 1 |
| Model picker and VRAM planner (`src/planner.ts`, `src/vram-estimate.ts`, `src/gguf-download.ts`) | Move to Meldilorn | Phase 5 |
| Harness, runs and memory (`src/harness/*`, `src/run/*`, `src/memory/*`) | Move to Meldilorn or retire | Phase 5 |
| Node handoff server (`src/handoff-server.ts`, `src/handoff.ts`) | Remove | Phase 5 |
| Python classifier files | Remove | Phase 5 |
| React UI (`src/components/*`, `src/index.css`) | Keep and evolve | Phases 1 to 4 |
| Tauri shell (`desktop/src-tauri/`) | Keep and add the PQ bridge | Phase 1 |

Keep the AGInt `NOTICE` file wherever related scripts remain.

## Test plan

Each test runs locally. No test uses GitHub Actions.

| Id | Phase | Test | Pass condition |
|---|---|---|---|
| C1 | 1 | Bridge connects to the daemon | `/health` returns OK over PQ TLS 1.3. |
| C2 | 1 | Bridge with a wrong certificate pin | The connection fails. |
| C3 | 1 | Daemon offers no `X25519MLKEM768` | The connection fails. |
| C4 | 1 | Request without the bearer token | The daemon returns 401. |
| C5 | 1 | Send a chat message | Tokens stream into `chat`, and the reply completes. |
| C6 | 1 | Edit, branch and regenerate | A new sibling branch appears. The branch switcher shows it. The old branch stays. |
| C7 | 1 | Stop a streaming reply | The stream ends, and the partial reply stays. |
| C8 | 1 | Chat with the network capture on | Zero calls to port 18081. |
| C9 | 1 | Daemon stopped | The UI shows the daemon-down message. |
| C10 | 2 | Load modules | `rail` shows one icon for each module from `GET /v1/modules`. |
| C11 | 2 | Collapse the channel column | `channels` hides, and the workspace grows. |
| C12 | 3 | Projects offline | Create, edit and move issues with the network off. Data persists after a restart. |
| C13 | 3 | Keyboard and palette | Every main Projects action works from the keyboard. Cmd K or Ctrl K opens `cmdk`. |
| C14 | 4 | Open a simulation | A tab or split pane opens next to chat. No OS window opens. |
| C15 | 4 | Split, maximize and close a pane | Each action changes the layout tree as specified. |
| C16 | 4 | Kill the simulation container | The pane shows an error. Chat keeps working. |
| C17 | 4 | Close the AGInt window during a run | The run keeps going in the daemon. A new window can attach to it. |
| C18 | 4 | Module sends HTML or script | The pane does not render it. |
| C19 | All | Accessibility | Keyboard focus is visible on every control. Status is not shown by color alone. |
