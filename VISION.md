# AGInt vision

Standing destination for long agent loops. Edit freely; STATE.md holds position.

## Destination

1. Local AI stack: decision kernel on CPU `:18081`, Bonsai 2 PTQ1_0 on CUDA `:18080`, classified hub front door (HTTPS when enabled).
2. Home hub UI: branded chat + orchestrator + settings on one origin; browse `https://agint.local` when Hub LAN is on.
3. Device pairing OpSec: owner claim on loopback, invite codes for phones, sessions required for chat/settings; Bonsai/decision kernel stay loopback-only. Hub LAN accepts **private LAN clients only** (no WAN); do not port-forward. Agent outbound internet stays open.
4. `npm run lint`, `npm run build`, and `npm run handoff:selftest` stay green.
5. Smoke scripts (`scripts/smoke-chat.sh`, `scripts/smoke-handoff.sh`) pass after `./deploy`.
6. Mobile UI generation follows `skills/mobile-ui-agent` with exit-code evidence, not screenshot-only “done.”
7. Overnight work is loop-shaped only: recurring, auto-rejectable, budgeted, with a human review inbox for judgment calls.
8. Agent practices are measured, not assumed: routing + reply quality tracked by the eval harness (`npm run eval`, `src/eval/`), and every mechanism (memory, MCP tools, sequential roles, replan) ships default-off behind an `AGINT_*` flag until it wins on the evals. See `docs/EVAL.md`, `docs/MEMORY.md`, `docs/MCP.md`, `docs/ROLES.md`.

## Not the destination

- Payments, public internet exposure / port-forwarding, or vague “do anything” IoT product work — keep those manual.
- Loading decision kernel or a second large local model onto the 4080 Super.
- Replacing the hub with the raw llama.cpp web UI on the LAN.
