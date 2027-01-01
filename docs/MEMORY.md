# AGInt memory

Hierarchical, local memory in the Letta / MemGPT shape: small always-in-context core blocks plus an on-demand archival store, so AGInt remembers across chats without a cloud database.

## Layers

- **Core blocks** (`src/memory/core.ts`) — `persona`, `user`, `project`, each capped at 1200 chars and injected through the deterministic context pack (`src/loop-context.ts`). Always in context, kept small to protect the attention budget.
- **Archival memory** (`src/memory/archival.ts`) — append-only `data/memory/archival.jsonl`, recalled on demand (just-in-time retrieval), ranked by a local embedding blended with keyword overlap.
- **Embeddings** (`src/memory/embed.ts`) — prefer a decision kernel/ModernBERT CPU `/embed` endpoint; fall back to a deterministic hashed bag-of-words vector so recall works fully offline. Force the fallback with `AGINT_MEMORY_EMBED=hash`.

## Tools (ride the tool-enabled path)

- `remember` — save a durable note (optionally tagged).
- `recall` — semantic search of long-term notes.
- `update_core_memory` — edit a core block (`persona` / `user` / `project`).
- `list_memory` — show core blocks and recent notes.

Enabled by default; set `AGINT_MEMORY=0` to disable. Tools are append-only (safe for concurrent writes).

## Endpoints

- `POST /handoff/memory/search` — semantic archival search plus conversation search over past runs (`data/runs/`).
- `GET /handoff/memory` — core blocks and recent notes.

All data stays under `data/memory/` on the local disk; nothing leaves the box.
