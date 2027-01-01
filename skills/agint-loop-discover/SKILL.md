---
name: agint-loop-discover
description: >
  Discover leftover AGInt loop work from STATE.md, error ledger, failing
  smoke/selftest signals, and recent commits. Use when scheduling overnight
  triage, running ./scripts/agint-loop.sh, or asking what the loop should do
  next. Loop-shaped tasks only — not architecture, auth, or vague product work.
---

# AGInt loop discovery

Stop prompting Bonsai for “what next.” Read the disk, then hand off one
loop-shaped job into an isolated worktree.

## Filter (all must hold)

1. Task recurs at least weekly (smoke, lint debt, leftover from STATE.md).
2. Something can reject bad output automatically (`npm run lint`, `build`,
   `handoff:selftest`, smoke scripts).
3. Token / wall budget survives waste (`AGINT_MAX_WALL_SEC`).
4. Agent can run what it wrote on this machine.

Keep manual: architecture rewrites, auth/payments, production deploys, vague
product work. Ambiguous findings go to the human review inbox (STATE leftovers),
never auto-merge.

## Discover sequence

1. Read `VISION.md` (destination) and `STATE.md` (position).
2. Read `logs/loop/error-ledger.md` if present.
3. Prefer leftovers and failed gates over inventing new work.
4. Pick **one** next action. Write it back to STATE.md `Next actions`.
5. Hand off in a worktree: use AGInt helpers in `src/loop-worktree.ts` or
   `git worktree add` under `.agint-worktrees/`.
6. Builder runs; exit-code gate runs; fresh verifier runs; persist outcome.

## Schedule vs goal (do not confuse)

| Primitive | Meaning | AGInt entry |
| --- | --- | --- |
| Goal | Run until lint + selftest green | Keep prompting until gates pass; stop on cap |
| Schedule | Fire on a clock | `./scripts/agint-loop.sh` / Task Scheduler / cron |

Kill switch: `AGINT_DISABLE_LOOP=1`.

## Commands

```bash
# One discovery + gate pass (local, while watching)
./scripts/agint-loop.sh

# Objective gates only
AGINT_LOOP_GATE=1 npm run handoff:selftest
```

## Done when

Discovery itself is done when STATE.md lists a single concrete next action with
a named failing command — not a vague “improve the orchestrator.”
