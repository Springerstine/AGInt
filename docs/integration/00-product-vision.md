# Product vision: AGInt with Meldilorn

Status: approved direction for future work. No building starts until the owner gives the command.

## End goal

AGInt becomes one local desktop app for chat, research, storage, projects and simulations. Meldilorn is its backend. The app looks like Discord and chats like ChatGPT.

- The far-left rail (`rail`) lists modules: General chat, Math research, Eldila storage, Simulations and Projects.
- The channel column (`channels`) lists the channels of the selected module.
- The center (`chat`) holds ChatGPT-style chat with streaming, edit, branch and regenerate.
- Projects is an in-house project management module in the style of Linear. It has issues, projects, cycles, list and board views, keyboard-first controls and a command palette (`cmdk`).
- A simulation opens as an in-app tab or split pane (`sim-pane`) next to chat, like the terminal pane in Grok Build.

## Users

- The owner runs the app on a local machine. The app works offline.
- Future clients, such as a CLI, can use the same Meldilorn daemon. [UNVERIFIED] No other client is planned yet.

## Scope

- Meldilorn runs as a local background service. AGInt is a React UI in a Tauri shell with a thin Rust PQ bridge (ADR-0025, D1).
- All local traffic uses PQ TLS 1.3 (D2).
- Each module stores its data in a local SQLite database (D3). Dev Data review sets the final details.
- Simulations use in-app panes (D4).
- The layout is layout A: a 72 px icon rail and a 240 px channel column that can collapse (D7).

## In-house rule

Everything is in house. Hosting and databases are local. The app uses no third-party SaaS and does not sync with outside services. The only outside network calls are optional hosted models, and they must pass the PQ gate. When offline-only mode is on, hosted models are blocked before a socket opens.

## Non-goals

- No separate OS windows for simulations.
- No third-party project management service.
- No rewrite of the React UI in Rust.
- No plain local socket or named pipe.
- No building now. This package is documentation for future work (D6).

## Where the documents live

- AGInt documents: [docs/integration/](README.md) in [Springerstine/AGInt](https://github.com/Springerstine/AGInt).
- Meldilorn documents: [docs/integration/](https://github.com/Springerstine/Meldilorn/blob/main/docs/integration/README.md) in [Springerstine/Meldilorn](https://github.com/Springerstine/Meldilorn).
- Decisions: [ADR-0025](ADR-0025-meldilorn-backend.md).
- Plan: [Roadmap](01-roadmap.md).
