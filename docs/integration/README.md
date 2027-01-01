# AGInt and Meldilorn integration documents

This folder holds the plan for a future integration. Meldilorn becomes the local backend for AGInt. The documents are for future work only. No building starts until the owner gives the command.

The same plan is in the Meldilorn repo: [Springerstine/Meldilorn docs/integration](https://github.com/Springerstine/Meldilorn/blob/main/docs/integration/README.md).

## Documents

| Document | Content |
|---|---|
| [00-product-vision.md](00-product-vision.md) | End goal, users, scope, non-goals and the in-house rule |
| [ADR-0025-meldilorn-backend.md](ADR-0025-meldilorn-backend.md) | Accepted decision record with decisions D1 to D7 |
| [01-roadmap.md](01-roadmap.md) | Phases 0 to 5, slices, acceptance criteria and owners |
| [02-client-spec.md](02-client-spec.md) | Tauri PQ bridge, pane layout tree, panel ids, retirement plan and test plan |
| [03-ui-ux.md](03-ui-ux.md) | Layout A, tokens, panel map and mockups |
| [skills/agint-ui-ux/SKILL.md](../../skills/agint-ui-ux/SKILL.md) | Combined app rules appended to the existing UI/UX skill |
| [mockups/](mockups/) | Six mockup PNGs from Design review |

## Meldilorn documents

| Document | Link |
|---|---|
| Index | [README.md](https://github.com/Springerstine/Meldilorn/blob/main/docs/integration/README.md) |
| ADR-0025 (same text) | [ADR-0025-meldilorn-backend.md](https://github.com/Springerstine/Meldilorn/blob/main/docs/integration/ADR-0025-meldilorn-backend.md) |
| Roadmap (same text) | [01-roadmap.md](https://github.com/Springerstine/Meldilorn/blob/main/docs/integration/01-roadmap.md) |
| Daemon API spec | [02-daemon-api-spec.md](https://github.com/Springerstine/Meldilorn/blob/main/docs/integration/02-daemon-api-spec.md) |
| Module manifest spec | [03-module-manifest-spec.md](https://github.com/Springerstine/Meldilorn/blob/main/docs/integration/03-module-manifest-spec.md) |
| Projects module spec | [04-projects-module-spec.md](https://github.com/Springerstine/Meldilorn/blob/main/docs/integration/04-projects-module-spec.md) |
| Simulation pane spec | [05-simulation-pane-spec.md](https://github.com/Springerstine/Meldilorn/blob/main/docs/integration/05-simulation-pane-spec.md) |

## Decisions

| Id | Date and time (ET) | Decision |
|---|---|---|
| D1 | 2027-01-01, 11:04 AM | Option A. Meldilorn runs as a local daemon. AGInt is a React UI in a Tauri shell with a thin Rust PQ bridge. |
| D2 | 2027-01-01, 11:00 AM | PQ TLS 1.3 on all loopback traffic, including render streams. |
| D3 | 2027-01-01, 11:00 AM | Embedded local SQLite for each module. Dev Data review sets the details. |
| D4 | 2027-01-01, 11:00 AM | Simulation panes behave like the Grok Build terminal pane. |
| D5 | 2027-01-01, 10:54 AM | The public [Springerstine/AGInt](https://github.com/Springerstine/AGInt) is the working repo. |
| D6 | 2027-01-01, 11:00 AM | No building now. |
| D7 | 2027-01-01, 11:02 AM | Layout A. |

## Markers

- [UNVERIFIED] marks a fact or proposal that no one has checked yet.
