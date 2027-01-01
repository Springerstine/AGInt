#!/usr/bin/env bash
# Time-based AGInt loop entry: discover leftovers, run objective gates, update STATE.
# Goal-based stopping is separate — this script is the clock. Kill: AGINT_DISABLE_LOOP=1
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ "${AGINT_DISABLE_LOOP:-0}" == "1" || "${AGINT_DISABLE_LOOP:-}" == "true" ]]; then
  echo "AGINT_DISABLE_LOOP set — refusing to run."
  exit 0
fi

export AGINT_LOOP_GATE="${AGINT_LOOP_GATE:-1}"
export AGINT_LOOP_VERIFY="${AGINT_LOOP_VERIFY:-1}"
WALL="${AGINT_MAX_WALL_SEC:-600}"

echo "== AGInt loop =="
echo "root: $ROOT"
echo "wall_sec: $WALL"
echo "skill: skills/agint-loop-discover/SKILL.md"

# Ensure vision/state exist via a tiny node bootstrap
node --experimental-strip-types --disable-warning=ExperimentalWarning - <<'NODE'
import { ensureVision, readState, writeState, formatStateMarkdown, appendErrorLedger } from "./src/loop-state.ts"
import { runLoopGates } from "./src/loop-gate.ts"
import { buildContextPack } from "./src/loop-context.ts"

const root = process.cwd()
ensureVision(root)
const pack = buildContextPack(root)
console.log("--- context pack ---")
console.log(pack.text.split("\n").slice(0, 16).join("\n"))

const state = readState(root)
console.log("--- state head ---")
console.log(`task=${state.lastTask} gate=${state.lastGate} leftovers=${state.leftovers.length}`)

const gate = runLoopGates(root)
console.log("--- gate ---")
console.log(gate.summary)
if (!gate.ok) {
  appendErrorLedger(root, `agint-loop gate fail ${gate.summary}`)
  state.leftovers = [...new Set([`Gate fail: ${gate.summary}`, ...state.leftovers])].slice(0, 20)
  state.nextActions = [
    "Fix npm run lint / handoff:selftest failures, then re-run ./scripts/agint-loop.sh",
    ...state.nextActions,
  ].slice(0, 12)
  state.lastGate = gate.summary
  state.lastGateOk = false
  state.gateFails += 1
  state.updatedAt = new Date().toISOString()
  state.notes = "Scheduled loop stopped on gate failure (objective reject)."
  writeState(root, state)
  console.log(formatStateMarkdown(state).split("\n").slice(0, 24).join("\n"))
  process.exit(1)
}

state.lastGate = gate.summary
state.lastGateOk = true
state.gatePasses += 1
state.updatedAt = new Date().toISOString()
if (!state.nextActions.length) {
  state.nextActions = ["No leftovers — discovery idle. Review VISION.md."]
}
state.notes = "Scheduled loop gate passed."
writeState(root, state)
console.log("STATE updated.")
NODE
