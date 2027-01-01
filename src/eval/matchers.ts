/**
 * Deterministic trajectory matchers — the agentevals / promptfoo pattern.
 * A trajectory is the ordered list of tool calls a run made; these checks are
 * fast, offline, and cheap, so they gate on every selftest.
 */

export type ToolCallRecord = { name: string; args?: Record<string, unknown> }

/** Did the trajectory call this tool at least once? */
export function trajectoryToolUsed(trajectory: ToolCallRecord[], name: string): boolean {
  return trajectory.some((call) => call.name === name)
}

/** Deep subset match: every key in `expected` is present and equal in `actual`. */
export function argsSubsetMatch(actual: unknown, expected: unknown): boolean {
  if (expected === null || typeof expected !== "object") return actual === expected
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length < expected.length) return false
    return expected.every((item, i) => argsSubsetMatch(actual[i], item))
  }
  if (actual === null || typeof actual !== "object" || Array.isArray(actual)) return false
  const a = actual as Record<string, unknown>
  return Object.entries(expected as Record<string, unknown>).every(([key, value]) =>
    argsSubsetMatch(a[key], value),
  )
}

/** Was there a call to `name` whose arguments contain `expectedArgs` as a subset? */
export function trajectoryToolArgsMatch(
  trajectory: ToolCallRecord[],
  name: string,
  expectedArgs: Record<string, unknown>,
): boolean {
  return trajectory.some(
    (call) => call.name === name && argsSubsetMatch(call.args ?? {}, expectedArgs),
  )
}

/** Do the named tools appear in this relative order (as a subsequence)? */
export function trajectoryToolSequence(
  trajectory: ToolCallRecord[],
  names: string[],
): boolean {
  let cursor = 0
  for (const call of trajectory) {
    if (call.name === names[cursor]) cursor++
    if (cursor === names.length) return true
  }
  return cursor === names.length
}

/** Count trajectory steps, optionally filtered by a tool-name predicate. */
export function trajectoryStepCount(
  trajectory: ToolCallRecord[],
  predicate?: (name: string) => boolean,
): number {
  if (!predicate) return trajectory.length
  return trajectory.filter((call) => predicate(call.name)).length
}

export function selftestMatchers(): string[] {
  const failures: string[] = []
  const traj: ToolCallRecord[] = [
    { name: "create_spreadsheet", args: { filename: "a.xlsx", sheets: [{ rows: [["x"]] }] } },
    { name: "list_files", args: {} },
  ]
  if (!trajectoryToolUsed(traj, "create_spreadsheet")) failures.push("toolUsed hit")
  if (trajectoryToolUsed(traj, "create_pdf")) failures.push("toolUsed miss")
  if (!trajectoryToolArgsMatch(traj, "create_spreadsheet", { filename: "a.xlsx" })) {
    failures.push("argsMatch subset")
  }
  if (trajectoryToolArgsMatch(traj, "create_spreadsheet", { filename: "b.xlsx" })) {
    failures.push("argsMatch should fail on wrong value")
  }
  if (!argsSubsetMatch({ a: 1, b: { c: 2 } }, { b: { c: 2 } })) failures.push("nested subset")
  if (argsSubsetMatch({ a: 1 }, { a: 1, b: 2 })) failures.push("missing key must fail")
  if (!trajectoryToolSequence(traj, ["create_spreadsheet", "list_files"])) {
    failures.push("sequence in order")
  }
  if (trajectoryToolSequence(traj, ["list_files", "create_spreadsheet"])) {
    failures.push("sequence wrong order must fail")
  }
  if (trajectoryStepCount(traj) !== 2) failures.push("step count")
  if (trajectoryStepCount(traj, (n) => n === "list_files") !== 1) failures.push("step count filter")
  return failures
}
